package appbuilder.shell

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.database.Cursor
import android.database.sqlite.SQLiteCursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteProgram
import android.net.Uri
import android.os.VibrationEffect
import android.os.Vibrator
import android.provider.MediaStore
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.webkit.JavascriptInterface
import okhttp3.Call
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Exposto ao JavaScript como window.NativeAndroid (usado pelo bridge.js), sempre através da Gate (ver Gate.kt).
 * drain: pede ao JavaScript que leia os eventos novos (resultados de http, pickFile e download; progresso).
 * pick: abre o seletor de ficheiros do sistema (id, tipos MIME, vários).
 * wake: liga ou desliga o "ecrã sempre ligado" da janela.
 * save: abre o "Guardar como" do sistema (id, nome, tipo MIME, conteúdo).
 * askPerms: pede permissões em tempo de execução (Bluetooth) e devolve se foram dadas.
 */
class NativeBridge(
    private val ctx: Context,
    private val onUpdate: () -> Unit,
    private val drain: () -> Unit,
    private val pick: (String, List<String>, Boolean) -> Unit,
    private val wake: (Boolean) -> Unit,
    private val save: (String, String, String, ByteArray) -> Unit,
    private val askPerms: (Array<String>, (Boolean) -> Unit) -> Unit,
) {

    private val dbs = HashMap<String, SQLiteDatabase>()

    @JavascriptInterface
    fun checkUpdate() {
        Thread { if (Ota.check(ctx)) onUpdate() }.start()
    }

    @JavascriptInterface
    fun notify(title: String, body: String, optionsJson: String) {
        val opts = try { JSONObject(optionsJson) } catch (_: Exception) { null }
        Notifier.show(ctx, title, body, opts)
    }

    @JavascriptInterface
    fun schedule(id: String, title: String, body: String, atMs: Double, repeatMs: Double, optionsJson: String) {
        Scheduler.schedule(ctx, id, title, body, atMs.toLong(), repeatMs.toLong(), optionsJson)
    }

    @JavascriptInterface
    fun cancelSchedule(id: String) {
        Scheduler.cancel(ctx, id)
    }

    @JavascriptInterface
    fun vibrate(ms: Int) {
        val v = ctx.getSystemService(Vibrator::class.java) ?: return
        v.vibrate(VibrationEffect.createOneShot(ms.toLong().coerceAtLeast(1), VibrationEffect.DEFAULT_AMPLITUDE))
    }

    /** Eventos pendentes (partilhas recebidas, links, toques em notificações) como JSON. */
    @JavascriptInterface
    fun takeEvents(): String = Events.take().toString()

    /** Abre a folha de partilha do sistema. data = {title?, text?, url?}. */
    @JavascriptInterface
    fun share(json: String): String {
        return try {
            val o = JSONObject(json)
            val text = listOf(o.optString("text"), o.optString("url")).filter { it.isNotEmpty() }.joinToString("\n")
            val files = o.optJSONArray("files")
            val send: Intent
            if (files != null && files.length() > 0) {
                val uris = ArrayList<Uri>()
                for (i in 0 until files.length()) {
                    val f = fsFile(files.getString(i))
                    require(f.isFile) { "o ficheiro " + files.getString(i) + " não existe" }
                    uris.add(privateUri(f))
                }
                send = if (uris.size == 1) Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, uris[0]).setType(mimeOf(files.getString(0)))
                    else Intent(Intent.ACTION_SEND_MULTIPLE).putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris).setType("*/*")
                if (text.isNotEmpty()) send.putExtra(Intent.EXTRA_TEXT, text)
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            } else {
                send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
            }
            if (o.optString("title").isNotEmpty()) send.putExtra(Intent.EXTRA_SUBJECT, o.optString("title"))
            ctx.startActivity(Intent.createChooser(send, o.optString("title").ifEmpty { null }).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION))
            "{}"
        } catch (e: Exception) {
            JSONObject().put("error", e.message ?: e.toString()).toString()
        }
    }

    private fun mimeOf(name: String): String =
        android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase()) ?: "application/octet-stream"

    /** content:// de um ficheiro da pasta privada (servido por FilesProvider, só leitura). */
    private fun privateUri(f: File): Uri {
        val rel = f.canonicalPath.removePrefix(fsRoot.canonicalPath).trimStart(File.separatorChar)
        return Uri.Builder().scheme("content").authority(ctx.packageName + ".files").path(rel).build()
    }

    /** O ficheiro mais recente com este nome nas Transferências que esta app criou. */
    private fun downloadUri(name: String): Uri? {
        val base = MediaStore.Downloads.EXTERNAL_CONTENT_URI
        ctx.contentResolver.query(base, arrayOf(MediaStore.Downloads._ID), MediaStore.Downloads.DISPLAY_NAME + "=?", arrayOf(name),
            MediaStore.Downloads.DATE_ADDED + " DESC")?.use { c ->
            if (c.moveToFirst()) return android.content.ContentUris.withAppendedId(base, c.getLong(0))
        }
        return null
    }

    private val blockedOpen = Regex("\\.(exe|msi|bat|cmd|com|scr|ps1|vbs|vbe|js|jse|wsf|hta|jar|lnk|reg|dll|sh|run|appimage|desktop|apk)$", RegexOption.IGNORE_CASE)

    /** Cada valor vai com o seu tipo (número, texto, nulo; booleano = 1 ou 0), como no Windows e no Linux (sqlite_on.go). */
    private fun bind(p: SQLiteProgram, params: JSONArray) {
        for (i in 0 until params.length()) {
            when (val v = params.get(i)) {
                JSONObject.NULL -> p.bindNull(i + 1)
                is Int -> p.bindLong(i + 1, v.toLong())
                is Long -> p.bindLong(i + 1, v)
                is Double -> p.bindDouble(i + 1, v)
                is Boolean -> p.bindLong(i + 1, if (v) 1 else 0)
                else -> p.bindString(i + 1, v.toString())
            }
        }
    }

    /** SQLite nativo. Devolve JSON: {rows:[...]} | {changes,lastId} | {error}. */
    @JavascriptInterface
    fun sql(name: String, sql: String, paramsJson: String): String = synchronized(dbs) {
        try {
            require(Regex("[A-Za-z0-9_-]{1,40}").matches(name)) { "nome de base de dados inválido" }
            val db = dbs.getOrPut(name) {
                val f = ctx.getDatabasePath("ab_$name.db")
                f.parentFile?.mkdirs()
                SQLiteDatabase.openOrCreateDatabase(f, null)
            }
            val params = JSONArray(paramsJson.ifEmpty { "[]" })
            val head = sql.trimStart().take(8).uppercase()
            if (head.startsWith("SELECT") || head.startsWith("PRAGMA") || head.startsWith("WITH")) {
                // rawQuery só aceita textos ("preco*qtd > ?" com "9" não dá linhas): os valores entram pela CursorFactory
                val typed = SQLiteDatabase.CursorFactory { _, driver, table, query -> bind(query, params); SQLiteCursor(driver, table, query) }
                db.rawQueryWithFactory(typed, sql, null, "").use { JSONObject().put("rows", rows(it)).toString() }
            } else {
                val st = db.compileStatement(sql)
                bind(st, params)
                st.use {
                    when {
                        head.startsWith("INSERT") || head.startsWith("REPLACE") ->
                            JSONObject().put("lastId", it.executeInsert()).put("changes", 1).toString()
                        head.startsWith("UPDATE") || head.startsWith("DELETE") ->
                            JSONObject().put("changes", it.executeUpdateDelete()).toString()
                        else -> { it.execute(); JSONObject().put("changes", 0).toString() }
                    }
                }
            }
        } catch (e: Exception) {
            JSONObject().put("error", e.message ?: e.toString()).toString()
        }
    }

    private fun rows(c: Cursor): JSONArray {
        val out = JSONArray()
        while (c.moveToNext()) {
            val o = JSONObject()
            for (i in 0 until c.columnCount) {
                val k = c.getColumnName(i)
                when (c.getType(i)) {
                    Cursor.FIELD_TYPE_NULL -> o.put(k, JSONObject.NULL)
                    Cursor.FIELD_TYPE_INTEGER -> o.put(k, c.getLong(i))
                    Cursor.FIELD_TYPE_FLOAT -> o.put(k, c.getDouble(i))
                    Cursor.FIELD_TYPE_BLOB -> o.put(k, Base64.encodeToString(c.getBlob(i), Base64.NO_WRAP))
                    else -> o.put(k, c.getString(i))
                }
            }
            out.put(o)
        }
        return out
    }

    /** Guarda em Transferências (MediaStore). Devolve o caminho relativo, ou "" se falhar (o bridge.js transforma-o em erro). */
    @JavascriptInterface
    fun saveFile(name: String, base64: String): String {
        return try {
            val safe = name.substringAfterLast('/').substringAfterLast('\\').ifBlank { "file" }
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, safe)
                put(MediaStore.Downloads.MIME_TYPE, "application/octet-stream")
                put(MediaStore.Downloads.IS_PENDING, 1)
            }
            val r = ctx.contentResolver
            val data = Base64.decode(base64, Base64.DEFAULT)
            val uri = r.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: return ""
            try {
                (r.openOutputStream(uri) ?: throw IllegalStateException("não foi possível gravar")).use { it.write(data) }
                values.clear()
                values.put(MediaStore.Downloads.IS_PENDING, 0)
                r.update(uri, values, null, null)
            } catch (e: Exception) { try { r.delete(uri, null, null) } catch (_: Exception) {}; throw e } // sem restos a meio
            "Download/$safe"
        } catch (e: Exception) {
            ""
        }
    }

    @JavascriptInterface
    fun openExternal(url: String) {
        if (!url.startsWith("http://") && !url.startsWith("https://")) return
        ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    @JavascriptInterface
    fun info(): String = JSONObject().put("sdk", android.os.Build.VERSION.SDK_INT).toString()

    // ───────────────────────── fetch nativo (OkHttp, sem CORS) ─────────────────────────

    private val okClient = OkHttpClient()
    private val inflight = HashMap<String, Call>()
    private val cancelled = HashSet<String>()

    private fun postResult(id: String, result: JSONObject) {
        Events.push(JSONObject().put("type", "__result").put("id", id).put("result", result))
        drain()
    }

    /** Pedido HTTP em segundo plano. O resultado volta como evento "__result" (ver bridge.js). */
    @JavascriptInterface
    fun http(id: String, json: String) {
        Thread {
            val result = try { doHttp(id, JSONObject(json)) } catch (e: Exception) {
                JSONObject().put("error", e.message ?: e.toString())
            }
            val skip = synchronized(inflight) { inflight.remove(id); cancelled.remove(id) }
            if (!skip) postResult(id, result)
        }.start()
    }

    @JavascriptInterface
    fun cancel(id: String) {
        synchronized(inflight) {
            val c = inflight[id] ?: return
            cancelled.add(id)
            c.cancel()
        }
    }

    private fun doHttp(id: String, o: JSONObject): JSONObject {
        val url = o.getString("url")
        require(url.startsWith("https://") || url.startsWith("http://")) { "só http(s)" }
        val method = o.optString("method", "GET").uppercase()
        val timeout = o.optLong("timeout", 30_000).coerceIn(1, 300_000)
        val redirect = o.optString("redirect", "follow")
        val follow = redirect == "follow"

        val b = Request.Builder().url(url)
        var contentType: String? = null
        val hs = o.optJSONArray("headers") ?: JSONArray()
        for (i in 0 until hs.length()) {
            val h = hs.getJSONArray(i)
            val k = h.getString(0)
            val v = h.getString(1)
            if (k.equals("content-type", ignoreCase = true)) contentType = v
            b.addHeader(k, v)
        }
        val bytes = Base64.decode(o.optString("body", ""), Base64.DEFAULT)
        val needsBody = method == "POST" || method == "PUT" || method == "PATCH"
        val body = if (method == "GET" || method == "HEAD") null
            else if (bytes.isNotEmpty() || needsBody) bytes.toRequestBody(contentType?.toMediaTypeOrNull())
            else null
        b.method(method, body)

        val client = okClient.newBuilder()
            .connectTimeout(timeout, TimeUnit.MILLISECONDS)
            .readTimeout(timeout, TimeUnit.MILLISECONDS)
            .writeTimeout(timeout, TimeUnit.MILLISECONDS)
            .followRedirects(follow)
            .followSslRedirects(follow)
            .build()
        val call = client.newCall(b.build())
        synchronized(inflight) { inflight[id] = call }
        call.execute().use { r ->
            if (redirect == "error" && r.isRedirect) throw IllegalStateException("redirecionamento recusado")
            val max = 20 * 1024 * 1024
            val rb = r.body
            val data = if (rb == null) ByteArray(0) else {
                if (rb.contentLength() > max) throw IllegalStateException("resposta maior que 20 MB")
                val out = java.io.ByteArrayOutputStream()
                val buf = ByteArray(16 * 1024)
                rb.byteStream().use { ins ->
                    while (true) {
                        val n = ins.read(buf)
                        if (n < 0) break
                        out.write(buf, 0, n)
                        if (out.size() > max) throw IllegalStateException("resposta maior que 20 MB")
                    }
                }
                out.toByteArray()
            }
            val headers = JSONArray()
            for (i in 0 until r.headers.size) headers.put(JSONArray().put(r.headers.name(i)).put(r.headers.value(i)))
            return JSONObject()
                .put("status", r.code).put("statusText", r.message)
                .put("url", r.request.url.toString())
                .put("headers", headers)
                .put("body", Base64.encodeToString(data, Base64.NO_WRAP))
        }
    }

    // ───────────────────────── transferência de ficheiros grandes ─────────────────────────

    private fun postProgress(id: String, loaded: Long, total: Long) {
        Events.push(JSONObject().put("type", "__progress").put("id", id).put("loaded", loaded).put("total", total))
        drain()
    }

    /** Descarrega para a pasta privada da app (path) ou para as Transferências (toDownloads). Resultado por "__result". */
    @JavascriptInterface
    fun download(id: String, json: String) {
        Thread {
            val result = try { doDownload(id, JSONObject(json)) } catch (e: Exception) {
                JSONObject().put("error", e.message ?: e.toString())
            }
            val skip = synchronized(inflight) { inflight.remove(id); cancelled.remove(id) }
            if (!skip) postResult(id, result)
        }.start()
    }

    private fun doDownload(id: String, o: JSONObject): JSONObject {
        val url = o.getString("url")
        require(url.startsWith("https://") || url.startsWith("http://")) { "só http(s)" }
        val toDownloads = o.optBoolean("toDownloads")
        val path = o.getString("path")
        val timeout = o.optLong("timeout", 30_000).coerceIn(1, 300_000)

        // valida o destino antes de gastar rede
        val dest: File? = if (toDownloads) null else fsFile(path).also {
            require(it != fsRoot && !it.isDirectory) { "caminho inválido" }
        }
        val safe = path.substringAfterLast('/').substringAfterLast('\\').ifBlank { "file" }

        val b = Request.Builder().url(url)
        val hs = o.optJSONArray("headers") ?: JSONArray()
        for (i in 0 until hs.length()) { val h = hs.getJSONArray(i); b.addHeader(h.getString(0), h.getString(1)) }
        val client = okClient.newBuilder()
            .connectTimeout(timeout, TimeUnit.MILLISECONDS)
            .readTimeout(timeout, TimeUnit.MILLISECONDS)
            .writeTimeout(timeout, TimeUnit.MILLISECONDS)
            .build()
        val call = client.newCall(b.build())
        synchronized(inflight) { inflight[id] = call }
        call.execute().use { r ->
            if (r.code >= 400) throw IllegalStateException("HTTP " + r.code)
            val rb = r.body ?: throw IllegalStateException("resposta vazia")
            val total = rb.contentLength().coerceAtLeast(0)
            var loaded = 0L
            var last = 0L
            val buf = ByteArray(64 * 1024)
            fun copy(out: java.io.OutputStream) {
                rb.byteStream().use { ins ->
                    while (true) {
                        val n = ins.read(buf)
                        if (n < 0) break
                        out.write(buf, 0, n)
                        loaded += n
                        val now = System.currentTimeMillis()
                        if (now - last >= 150) { last = now; postProgress(id, loaded, total) }
                    }
                }
                postProgress(id, loaded, if (total > 0) total else loaded)
            }
            if (dest != null) {
                dest.parentFile?.mkdirs()
                val tmp = File(dest.parentFile, dest.name + ".ab-tmp")
                try {
                    tmp.outputStream().use { copy(it) }
                    if (!tmp.renameTo(dest)) { dest.delete(); require(tmp.renameTo(dest)) { "não foi possível gravar" } }
                } catch (e: Exception) { tmp.delete(); throw e }
                return JSONObject().put("path", path).put("size", loaded).put("status", r.code)
            }
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, safe)
                put(MediaStore.Downloads.MIME_TYPE, "application/octet-stream")
                put(MediaStore.Downloads.IS_PENDING, 1)
            }
            val res = ctx.contentResolver
            val uri = res.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: throw IllegalStateException("não foi possível criar o ficheiro")
            try {
                (res.openOutputStream(uri) ?: throw IllegalStateException("não foi possível gravar")).use { copy(it) }
                values.clear()
                values.put(MediaStore.Downloads.IS_PENDING, 0)
                res.update(uri, values, null, null)
            } catch (e: Exception) { try { res.delete(uri, null, null) } catch (_: Exception) {}; throw e }
            var shown = safe
            res.query(uri, arrayOf(MediaStore.Downloads.DISPLAY_NAME), null, null, null)?.use { c -> if (c.moveToFirst()) shown = c.getString(0) ?: safe }
            return JSONObject().put("path", "Download/$shown").put("size", loaded).put("status", r.code)
        }
    }

    // ───────────────────────── sistema: área de transferência, ecrã ligado, aparelho ─────────────────────────

    /** op: clipboardRead | clipboardWrite (arg = texto) | wake (arg = "1"/"0") | device. Devolve JSON. */
    @JavascriptInterface
    fun sys(op: String, arg: String): String = try {
        when (op) {
            "clipboardRead" -> {
                val cm = ctx.getSystemService(android.content.ClipboardManager::class.java)
                val clip = cm.primaryClip
                val text = if (clip != null && clip.itemCount > 0) clip.getItemAt(0).coerceToText(ctx).toString() else ""
                JSONObject().put("text", text)
            }
            "clipboardWrite" -> {
                val cm = ctx.getSystemService(android.content.ClipboardManager::class.java)
                cm.setPrimaryClip(android.content.ClipData.newPlainText("", arg))
                JSONObject().put("ok", true)
            }
            "netinfo" -> JSONObject().put("ips", JSONArray(net.localIps()))
            "wake" -> { wake(arg == "1"); JSONObject().put("ok", true) }
            "open" -> {
                val o = JSONObject(arg)
                val path = o.getString("path")
                require(!blockedOpen.containsMatchIn(path)) { "este tipo de ficheiro não pode ser aberto por aqui" }
                val uri: Uri
                val mime: String
                if (o.optBoolean("downloads")) {
                    val name = path.substringAfterLast('/').substringAfterLast('\\')
                    uri = downloadUri(name) ?: throw IllegalStateException("o ficheiro não existe nas Transferências")
                    mime = mimeOf(name)
                } else {
                    val f = fsFile(path)
                    require(f.isFile) { "o ficheiro não existe" }
                    uri = privateUri(f)
                    mime = mimeOf(f.name)
                }
                try {
                    ctx.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, mime)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION))
                } catch (_: android.content.ActivityNotFoundException) {
                    throw IllegalStateException("nenhuma app abre este tipo de ficheiro")
                }
                JSONObject().put("ok", true)
            }
            "device" -> {
                val o = JSONObject()
                    .put("os", "Android").put("osVersion", android.os.Build.VERSION.RELEASE)
                    .put("model", (android.os.Build.MANUFACTURER + " " + android.os.Build.MODEL).trim())
                val i = ctx.registerReceiver(null, android.content.IntentFilter(Intent.ACTION_BATTERY_CHANGED))
                val level = i?.getIntExtra(android.os.BatteryManager.EXTRA_LEVEL, -1) ?: -1
                val scale = i?.getIntExtra(android.os.BatteryManager.EXTRA_SCALE, -1) ?: -1
                if (i != null && level >= 0 && scale > 0) {
                    val st = i.getIntExtra(android.os.BatteryManager.EXTRA_STATUS, -1)
                    o.put("battery", JSONObject().put("level", level.toDouble() / scale)
                        .put("charging", st == android.os.BatteryManager.BATTERY_STATUS_CHARGING || st == android.os.BatteryManager.BATTERY_STATUS_FULL))
                }
                o
            }
            else -> throw IllegalArgumentException("operação desconhecida")
        }.toString()
    } catch (e: Exception) {
        JSONObject().put("error", e.message ?: e.toString()).toString()
    }

    // ───────────────────────── «Guardar como» ─────────────────────────

    /** Abre o seletor «Guardar como» do sistema. Resultado por "__result": {saved, name, size}. */
    @JavascriptInterface
    fun saveAs(id: String, json: String) {
        try {
            val o = JSONObject(json)
            val name = o.getString("name").ifBlank { "ficheiro" }
            val mime = o.optString("mime").ifEmpty { mimeOf(name) }
            save(id, name, mime, Base64.decode(o.optString("data"), Base64.DEFAULT))
        } catch (e: Exception) {
            postResult(id, JSONObject().put("error", e.message ?: e.toString()))
        }
    }

    // ───────────────────────── WebSocket nativo (OkHttp) ─────────────────────────

    private val sockets = HashMap<String, okhttp3.WebSocket>()

    // ───────────────────────── Bluetooth Low Energy ─────────────────────────

    private val bleHub = BleHub(
        ctx, askPerms,
        { id, o -> postResult(id, o) },
        { id, o -> Events.push(o.put("type", "__ble").put("id", id)); drain() },
    )

    @JavascriptInterface
    fun ble(id: String, json: String) = bleHub.call(id, json)

    // ───────────────────────── rede: TCP, UDP e servidor HTTP ─────────────────────────

    private val net = NetHub { id, o ->
        Events.push(o.put("type", "__net").put("id", id))
        drain()
    }

    @JavascriptInterface
    fun netOpen(id: String, json: String) = net.open(id, json)

    @JavascriptInterface
    fun netSend(id: String, json: String): String = net.send(id, json)

    @JavascriptInterface
    fun netClose(id: String, json: String) = net.close(id)

    private fun wsEvent(id: String, o: JSONObject) {
        Events.push(o.put("type", "__ws").put("id", id))
        drain()
    }

    private fun wsFail(id: String, message: String) {
        synchronized(sockets) { sockets.remove(id) }
        wsEvent(id, JSONObject().put("kind", "error").put("message", message))
        wsEvent(id, JSONObject().put("kind", "close").put("code", 1006).put("reason", "").put("clean", false))
    }

    @JavascriptInterface
    fun wsOpen(id: String, json: String) {
        try {
            val o = JSONObject(json)
            val url = o.getString("url")
            val http = when {
                url.startsWith("wss://") -> "https://" + url.substring(6)
                url.startsWith("ws://") -> "http://" + url.substring(5)
                else -> throw IllegalArgumentException("só ws:// e wss://")
            }
            val b = Request.Builder().url(http)
            val hs = o.optJSONArray("headers") ?: JSONArray()
            for (i in 0 until hs.length()) { val h = hs.getJSONArray(i); b.addHeader(h.getString(0), h.getString(1)) }
            val protos = o.optJSONArray("protocols") ?: JSONArray()
            if (protos.length() > 0) b.header("Sec-WebSocket-Protocol", (0 until protos.length()).joinToString(", ") { protos.getString(it) })
            val client = okClient.newBuilder().readTimeout(0, TimeUnit.MILLISECONDS).pingInterval(30, TimeUnit.SECONDS).build()
            val ws = client.newWebSocket(b.build(), object : okhttp3.WebSocketListener() {
                override fun onOpen(webSocket: okhttp3.WebSocket, response: okhttp3.Response) {
                    wsEvent(id, JSONObject().put("kind", "open").put("protocol", response.header("Sec-WebSocket-Protocol") ?: ""))
                }
                override fun onMessage(webSocket: okhttp3.WebSocket, text: String) {
                    wsEvent(id, JSONObject().put("kind", "message").put("data", text))
                }
                override fun onMessage(webSocket: okhttp3.WebSocket, bytes: okio.ByteString) {
                    wsEvent(id, JSONObject().put("kind", "message").put("binary", true).put("data", Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)))
                }
                override fun onClosing(webSocket: okhttp3.WebSocket, code: Int, reason: String) {
                    webSocket.close(1000, null)
                }
                override fun onClosed(webSocket: okhttp3.WebSocket, code: Int, reason: String) {
                    synchronized(sockets) { sockets.remove(id) }
                    wsEvent(id, JSONObject().put("kind", "close").put("code", code).put("reason", reason).put("clean", true))
                }
                override fun onFailure(webSocket: okhttp3.WebSocket, t: Throwable, response: okhttp3.Response?) {
                    wsFail(id, t.message ?: t.toString())
                }
            })
            synchronized(sockets) { sockets[id] = ws }
        } catch (e: Exception) {
            wsFail(id, e.message ?: e.toString())
        }
    }

    @JavascriptInterface
    fun wsSend(id: String, json: String) {
        val ws = synchronized(sockets) { sockets[id] } ?: return
        try {
            val o = JSONObject(json)
            if (o.optBoolean("binary")) ws.send(okio.ByteString.of(*Base64.decode(o.getString("data"), Base64.DEFAULT)))
            else ws.send(o.getString("data"))
        } catch (e: Exception) {
            wsEvent(id, JSONObject().put("kind", "error").put("message", e.message ?: e.toString()))
        }
    }

    @JavascriptInterface
    fun wsClose(id: String, json: String) {
        val ws = synchronized(sockets) { sockets[id] } ?: return
        val o = try { JSONObject(json) } catch (_: Exception) { JSONObject() }
        val code = o.optInt("code", 1000)
        try { ws.close(if (code == 1000 || code in 3000..4999) code else 1000, o.optString("reason").take(100)) }
        catch (_: Exception) { ws.close(1000, null) }
    }

    // ───────────────────────── seletor de ficheiros ─────────────────────────

    @JavascriptInterface
    fun pickFile(id: String, json: String) {
        val o = try { JSONObject(json) } catch (_: Exception) { JSONObject() }
        val accept = o.optJSONArray("accept") ?: JSONArray()
        val mimes = ArrayList<String>()
        val mt = android.webkit.MimeTypeMap.getSingleton()
        for (i in 0 until accept.length()) {
            val a = accept.optString(i).trim().lowercase()
            if (a.contains("/")) mimes.add(a)
            else if (a.startsWith(".")) mt.getMimeTypeFromExtension(a.substring(1))?.let { mimes.add(it) }
        }
        pick(id, mimes.distinct(), o.optBoolean("multiple"))
    }

    // ───────────────────────── ficheiros privados da app ─────────────────────────

    private val fsRoot: File get() = File(ctx.filesDir, "ab_files").also { it.mkdirs() }
    private val fsMax = 20 * 1024 * 1024

    private fun fsFile(path: String): File {
        val parts = path.split('/', '\\').filter { it.isNotEmpty() }
        // mesmas regras no Windows, Linux e Android, para a app andar entre sistemas sem surpresas
        val reserved = Regex("(?i)^(con|prn|aux|nul|(com|lpt)[1-9])$")
        require(parts.none {
            it == "." || it == ".." || it.any { c -> c < ' ' || c in ":*?\"<>|" } ||
                it.endsWith(".") || it.endsWith(" ") || reserved.matches(it.substringBeforeLast('.'))
        }) { "caminho inválido" }
        val root = fsRoot
        val f = if (parts.isEmpty()) root else File(root, parts.joinToString("/"))
        val c = f.canonicalPath
        require(c == root.canonicalPath || c.startsWith(root.canonicalPath + File.separator)) { "caminho inválido" }
        return f
    }

    /** op: write (arg = base64) | read | list | stat | remove. Devolve JSON. */
    @JavascriptInterface
    fun fs(op: String, path: String, arg: String): String = try {
        val f = fsFile(path)
        when (op) {
            "write" -> {
                val data = Base64.decode(arg, Base64.DEFAULT)
                require(data.size <= 50 * 1024 * 1024) { "ficheiro maior que 50 MB" }
                require(f != fsRoot && !f.isDirectory) { "caminho inválido" }
                f.parentFile?.mkdirs()
                val tmp = File(f.parentFile, f.name + ".ab-tmp")
                tmp.writeBytes(data)
                if (!tmp.renameTo(f)) { f.delete(); require(tmp.renameTo(f)) { "não foi possível gravar" } }
                JSONObject().put("size", data.size)
            }
            "read" -> when {
                !f.isFile -> JSONObject().put("exists", false)
                f.length() > fsMax -> throw IllegalStateException("ficheiro maior que 20 MB")
                else -> JSONObject().put("exists", true).put("data", Base64.encodeToString(f.readBytes(), Base64.NO_WRAP))
            }
            "list" -> {
                val arr = JSONArray()
                f.listFiles()?.filter { !it.name.endsWith(".ab-tmp") }?.sortedBy { it.name }?.forEach {
                    arr.put(JSONObject().put("name", it.name).put("dir", it.isDirectory)
                        .put("size", if (it.isFile) it.length() else 0).put("modified", it.lastModified()))
                }
                JSONObject().put("entries", arr)
            }
            "stat" -> if (!f.exists()) JSONObject().put("exists", false)
                else JSONObject().put("exists", true).put("dir", f.isDirectory)
                    .put("size", if (f.isFile) f.length() else 0).put("modified", f.lastModified())
            "remove" -> {
                require(f != fsRoot) { "caminho inválido" }
                JSONObject().put("removed", f.exists() && f.deleteRecursively())
            }
            else -> throw IllegalArgumentException("operação desconhecida")
        }.toString()
    } catch (e: Exception) {
        JSONObject().put("error", e.message ?: e.toString()).toString()
    }

    // ───────────────────────── cofre (Android Keystore) ─────────────────────────

    private val secureAlias = "ab_secure_key"
    private val securePrefs get() = ctx.getSharedPreferences("ab_secure", Context.MODE_PRIVATE)

    private fun secureKey(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(secureAlias, null) as? SecretKey)?.let { return it }
        val kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        kg.init(
            KeyGenParameterSpec.Builder(secureAlias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        return kg.generateKey()
    }

    /** op: set (arg = valor) | get | remove | keys. Cifra com AES-256-GCM; o nome da chave vai como dados autenticados. */
    @JavascriptInterface
    fun secure(op: String, key: String, arg: String): String = synchronized(this) {
        try {
            when (op) {
                "keys" -> JSONObject().put("keys", JSONArray(securePrefs.all.keys.sorted()))
                else -> {
                    require(key.isNotEmpty() && key.length <= 200) { "nome inválido (1 a 200 caracteres)" }
                    when (op) {
                        "set" -> {
                            val v = arg.toByteArray(Charsets.UTF_8)
                            require(v.size <= 1024 * 1024) { "valor maior que 1 MB" }
                            val c = Cipher.getInstance("AES/GCM/NoPadding")
                            c.init(Cipher.ENCRYPT_MODE, secureKey())
                            c.updateAAD(key.toByteArray(Charsets.UTF_8))
                            val blob = c.iv + c.doFinal(v)
                            securePrefs.edit().putString(key, Base64.encodeToString(blob, Base64.NO_WRAP)).apply()
                            JSONObject().put("ok", true)
                        }
                        "get" -> {
                            val raw = securePrefs.getString(key, null)
                            if (raw == null) JSONObject().put("exists", false) else {
                                val blob = Base64.decode(raw, Base64.NO_WRAP)
                                val c = Cipher.getInstance("AES/GCM/NoPadding")
                                c.init(Cipher.DECRYPT_MODE, secureKey(), GCMParameterSpec(128, blob, 0, 12))
                                c.updateAAD(key.toByteArray(Charsets.UTF_8))
                                val v = String(c.doFinal(blob, 12, blob.size - 12), Charsets.UTF_8)
                                JSONObject().put("exists", true).put("value", v)
                            }
                        }
                        "remove" -> { securePrefs.edit().remove(key).apply(); JSONObject().put("ok", true) }
                        else -> throw IllegalArgumentException("operação desconhecida")
                    }
                }
            }.toString()
        } catch (e: Exception) {
            JSONObject().put("error", "cofre: " + (e.message ?: e.toString())).toString()
        }
    }
}
