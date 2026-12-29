package appbuilder.shell

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

class MainActivity : Activity() {

    companion object {
        const val HOST = "appassets.androidplatform.net"
        const val ORIGIN = "https://$HOST"
        const val REQ_WEB = 10
        const val REQ_FILE = 11
        const val REQ_GEO = 12
        const val REQ_NOTIF = 13
        const val REQ_PICK = 14
        const val REQ_SAVE = 15
        const val REQ_BLE = 16

        /** Só corre js se a página for da app (depois de um formulário POST para fora, a janela pode ter outra). */
        fun onlyInApp(js: String) = "if(location.origin==='$ORIGIN'){$js}"
    }

    private lateinit var web: WebView
    private var pendingWeb: PermissionRequest? = null
    private var pendingGeo: Pair<String, GeolocationPermissions.Callback>? = null
    private var fileCb: ValueCallback<Array<Uri>>? = null

    // AppBridge.pickFile: ficheiros escolhidos, servidos à página em /__ab_file/<token> (sem base64)
    private val picked = java.util.concurrent.ConcurrentHashMap<String, Uri>()
    private var pickId: String? = null

    // AppBridge.saveFileAs: o conteúdo espera aqui até o utilizador escolher onde gravar
    private var saveId: String? = null
    private var saveData: ByteArray? = null

    private fun granted(perm: String) = checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED

    // Sem barra de estado nem de navegação (aparecem ao deslizar da borda). Começa com "fullscreen" do app.json
    // e muda em execução com AppBridge.fullscreen().
    private var immersive = false

    private fun applyImmersive() {
        if (!immersive) return
        if (Build.VERSION.SDK_INT >= 28) {
            val lp = window.attributes
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            window.attributes = lp
        }
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false)
            window.insetsController?.let {
                it.hide(WindowInsets.Type.systemBars())
                it.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            }
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or
                View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
                View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        }
    }

    private fun showSystemBars() {
        if (Build.VERSION.SDK_INT >= 28) {
            val lp = window.attributes
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT
            window.attributes = lp
        }
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(true)
            window.insetsController?.show(WindowInsets.Type.systemBars())
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_VISIBLE
        }
    }

    /** window.NativeScreen (usado pelo bridge.js), sempre através da Gate. */
    inner class ScreenBridge {
        @JavascriptInterface
        fun fullscreen(on: Boolean) {
            runOnUiThread {
                immersive = on
                if (on) applyImmersive() else showSystemBars()
            }
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) applyImmersive()   // as barras voltam depois de um diálogo ou de uma mudança de app
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val cfg = AppConfig.load(this)
        // Só nas versões de teste (appbuilder android --test): permite inspecionar a página por adb.
        if (cfg.optBoolean("test_build")) WebView.setWebContentsDebuggingEnabled(true)
        immersive = cfg.optBoolean("fullscreen")

        val loader = WebViewAssetLoader.Builder()
            .setDomain(HOST)
            .addPathHandler("/") { path ->
                if (path.startsWith("__ab_file/")) {
                    pickedResponse(path.removePrefix("__ab_file/"))
                } else {
                    val p = path.ifEmpty { "index.html" }
                    val r = otaResponse(p) ?: WebViewAssetLoader.AssetsPathHandler(this).handle("www/$p")
                    if (r != null && bridgeInHtml != null && (p.endsWith(".html", true) || p.endsWith(".htm", true))) withBridge(r)
                    // o tipo certo permite WebAssembly.instantiateStreaming (a lista do Android não conhece .wasm)
                    else if (r != null && p.endsWith(".wasm", ignoreCase = true) && r.mimeType != "application/wasm")
                        WebResourceResponse("application/wasm", null, r.data)
                    else r
                }
            }
            .build()

        web = WebView(this)
        web.setBackgroundColor(Color.TRANSPARENT)
        setContentView(web)
        applyImmersive()   // só depois do setContentView: antes disso a janela ainda não tem o controlador das barras

        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = false
        }
        val bridge = NativeBridge(applicationContext, { notifyUpdate() }, { drainEvents() }, { id, mimes, multiple -> startPick(id, mimes, multiple) }, { on -> runOnUiThread { if (on) window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) } }, { id, name, mime, bytes -> startSave(id, name, mime, bytes) }, { perms, cb -> askPermissions(perms, cb) })
        val exposed = linkedMapOf<String, Any>("NativeAndroid" to bridge, "NativeScreen" to ScreenBridge())
        try { // só existe nas apps com "sync" (ver SyncScanner.kt)
            exposed["NativeScanner"] = Class.forName("appbuilder.shell.SyncScanner")
                .getConstructor(android.app.Activity::class.java, WebView::class.java).newInstance(this, web)
        } catch (_: ClassNotFoundException) {
        }
        installBridge(exposed)

        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                loader.shouldInterceptRequest(request.url)

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (request.url.scheme == "https" && request.url.host == HOST) return false
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, request.url))
                } catch (_: Exception) {
                }
                return true
            }
        }

        web.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                val needed = ArrayList<String>()
                val allowed = ArrayList<String>()
                for (r in request.resources) {
                    when (r) {
                        PermissionRequest.RESOURCE_VIDEO_CAPTURE ->
                            if (AppConfig.has(this@MainActivity, "camera")) { allowed.add(r); needed.add(Manifest.permission.CAMERA) }
                        PermissionRequest.RESOURCE_AUDIO_CAPTURE ->
                            if (AppConfig.has(this@MainActivity, "microphone")) { allowed.add(r); needed.add(Manifest.permission.RECORD_AUDIO) }
                    }
                }
                if (allowed.isEmpty()) { request.deny(); return }
                val missing = needed.filter { !granted(it) }
                if (missing.isEmpty()) {
                    request.grant(allowed.toTypedArray())
                } else {
                    pendingWeb = request
                    requestPermissions(missing.toTypedArray(), REQ_WEB)
                }
            }

            override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
                if (!AppConfig.has(this@MainActivity, "location")) { callback.invoke(origin, false, false); return }
                if (granted(Manifest.permission.ACCESS_FINE_LOCATION)) {
                    callback.invoke(origin, true, false)
                } else {
                    pendingGeo = Pair(origin, callback)
                    requestPermissions(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION), REQ_GEO)
                }
            }

            override fun onShowFileChooser(view: WebView, cb: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                fileCb?.onReceiveValue(null)
                fileCb = cb
                return try {
                    startActivityForResult(params.createIntent(), REQ_FILE)
                    true
                } catch (_: Exception) {
                    fileCb = null
                    false
                }
            }
        }

        if (Build.VERSION.SDK_INT >= 33 && AppConfig.has(this, "notifications") &&
            !granted(Manifest.permission.POST_NOTIFICATIONS)
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQ_NOTIF)
        }
        Notifier.ensureChannels(this)

        if (cfg.optBoolean("background_service") && cfg.optString("server_ws").isNotEmpty()) {
            startForegroundService(Intent(this, WsService::class.java))
        }

        handleIntent(intent)
        web.loadUrl("$ORIGIN/index.html")
        checkOta()
    }

    // Só nos WebView antigos (sem DOCUMENT_START_SCRIPT): o mesmo script vai dentro do HTML da app.
    private var bridgeInHtml: String? = null

    /** Expõe os objetos nativos só às páginas da app, incluindo as de uma atualização OTA (ver Gate.kt). */
    private fun installBridge(objects: Map<String, Any>) {
        val key = ByteArray(32).also { java.security.SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it) }
        val js = StringBuilder()
        for ((name, target) in objects) {
            val gate = Gate(key, target)
            web.addJavascriptInterface(gate, "__ab$name")
            js.append(gate.script("__ab$name", name))
        }
        val script = onlyInApp(js.toString())
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT))
            WebViewCompat.addDocumentStartJavaScript(web, script, setOf(ORIGIN))
        else bridgeInHtml = script
    }

    /** Uma página de outra origem pode pôr este HTML numa iframe, mas não o consegue ler. */
    private fun withBridge(r: WebResourceResponse): WebResourceResponse {
        val html = r.data.use { it.readBytes() }.toString(Charsets.UTF_8)
        val at = Regex("<script[^>]*ab-runtime/bridge\\.js").find(html)?.range?.first
        val out = if (at == null) html else html.substring(0, at) + "<script>" + bridgeInHtml + "</script>" + html.substring(at)
        return WebResourceResponse("text/html", "utf-8", out.byteInputStream())
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIntent(intent)
        drainEvents()
    }

    private fun pickedResponse(token: String): WebResourceResponse? {
        val u = picked[token] ?: return null
        return try {
            val ins = contentResolver.openInputStream(u) ?: return null
            WebResourceResponse(contentResolver.getType(u) ?: "application/octet-stream", null, ins)
        } catch (_: Exception) {
            null
        }
    }

    private fun pickResult(id: String, files: JSONArray, error: String? = null) {
        val r = JSONObject().put("files", files)
        if (error != null) r.put("error", error)
        Events.push(JSONObject().put("type", "__result").put("id", id).put("result", r))
        drainEvents()
    }

    /** Abre o seletor de ficheiros do sistema (SAF). O resultado chega em onActivityResult. */
    private fun startPick(id: String, mimes: List<String>, multiple: Boolean) {
        runOnUiThread {
            pickId?.let { pickResult(it, JSONArray()) }   // um pedido novo cancela o anterior
            pickId = id
            try {
                val i = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple)
                if (mimes.size == 1) i.type = mimes[0]
                else {
                    i.type = "*/*"
                    if (mimes.isNotEmpty()) i.putExtra(Intent.EXTRA_MIME_TYPES, mimes.toTypedArray())
                }
                startActivityForResult(i, REQ_PICK)
            } catch (e: Exception) {
                pickId = null
                pickResult(id, JSONArray(), e.message ?: "não foi possível abrir o seletor")
            }
        }
    }

    private fun finishPick(data: Intent?, ok: Boolean) {
        val id = pickId ?: return
        pickId = null
        val uris = ArrayList<Uri>()
        if (ok && data != null) {
            val clip = data.clipData
            if (clip != null) {
                for (k in 0 until clip.itemCount) uris.add(clip.getItemAt(k).uri)
            } else {
                data.data?.let { uris.add(it) }
            }
        }
        Thread {
            val files = JSONArray()
            for (u in uris.take(50)) {
                try {
                    var name = "ficheiro"
                    var size = -1L
                    var modified = 0L
                    contentResolver.query(u, null, null, null, null)?.use { c ->
                        if (c.moveToFirst()) {
                            val n = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                            val sz = c.getColumnIndex(OpenableColumns.SIZE)
                            val lm = c.getColumnIndex("last_modified")
                            if (n >= 0) name = c.getString(n) ?: name
                            if (sz >= 0 && !c.isNull(sz)) size = c.getLong(sz)
                            if (lm >= 0 && !c.isNull(lm)) modified = c.getLong(lm)
                        }
                    }
                    if (picked.size > 200) picked.clear()
                    val token = java.util.UUID.randomUUID().toString()
                    picked[token] = u
                    files.put(JSONObject().put("name", name).put("type", contentResolver.getType(u) ?: "")
                        .put("size", size).put("modified", modified).put("url", "/__ab_file/$token"))
                } catch (_: Exception) {
                }
            }
            pickResult(id, files)
        }.start()
    }

    // AppBridge.ble: pede as permissões de Bluetooth e devolve o resultado
    private var blePending: ((Boolean) -> Unit)? = null

    private fun askPermissions(perms: Array<String>, cb: (Boolean) -> Unit) {
        runOnUiThread {
            blePending?.invoke(false)   // um pedido novo recusa o anterior
            blePending = cb
            requestPermissions(perms, REQ_BLE)
        }
    }

    /** «Guardar como» do sistema (SAF). O resultado chega em onActivityResult. */
    private fun startSave(id: String, name: String, mime: String, bytes: ByteArray) {
        runOnUiThread {
            saveId?.let { saveResult(it, JSONObject().put("saved", false)) }   // um pedido novo cancela o anterior
            saveId = id
            saveData = bytes
            try {
                startActivityForResult(Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(mime).putExtra(Intent.EXTRA_TITLE, name), REQ_SAVE)
            } catch (e: Exception) {
                saveId = null
                saveData = null
                saveResult(id, JSONObject().put("error", e.message ?: "não foi possível abrir o «Guardar como»"))
            }
        }
    }

    private fun saveResult(id: String, r: JSONObject) {
        Events.push(JSONObject().put("type", "__result").put("id", id).put("result", r))
        drainEvents()
    }

    private fun finishSave(data: Intent?, ok: Boolean) {
        val id = saveId ?: return
        val bytes = saveData
        saveId = null
        saveData = null
        val uri = data?.data
        if (!ok || uri == null || bytes == null) return saveResult(id, JSONObject().put("saved", false))
        Thread {
            try {
                contentResolver.openOutputStream(uri, "wt")?.use { it.write(bytes) } ?: throw IllegalStateException("não foi possível gravar")
                var name = ""
                contentResolver.query(uri, null, null, null, null)?.use { c ->
                    if (c.moveToFirst()) { val n = c.getColumnIndex(OpenableColumns.DISPLAY_NAME); if (n >= 0) name = c.getString(n) ?: "" }
                }
                saveResult(id, JSONObject().put("saved", true).put("name", name).put("size", bytes.size))
            } catch (e: Exception) {
                saveResult(id, JSONObject().put("error", e.message ?: e.toString()))
            }
        }.start()
    }

    private fun drainEvents() {
        runOnUiThread { web.evaluateJavascript(onlyInApp("window.__abDrain && window.__abDrain()"), null) }
    }

    /** Converte o intent recebido (toque em notificação, link, partilha) em eventos para o JavaScript. */
    private fun handleIntent(i: Intent?) {
        if (i == null) return
        val action = i.action ?: return
        when {
            i.hasExtra("ab_action") -> {
                val raw = i.getStringExtra("ab_data") ?: ""
                val data: Any = if (raw.isEmpty()) JSONObject.NULL else try { org.json.JSONTokener(raw).nextValue() } catch (_: Exception) { raw }
                Events.push(JSONObject().put("type", "notification").put("id", i.getStringExtra("ab_nid") ?: "")
                    .put("action", i.getStringExtra("ab_action") ?: "").put("data", data))
            }
            action == Intent.ACTION_VIEW && i.data != null ->
                Events.push(JSONObject().put("type", "link").put("url", i.data.toString()))
            action == Intent.ACTION_SEND || action == Intent.ACTION_SEND_MULTIPLE -> {
                val text = i.getStringExtra(Intent.EXTRA_TEXT) ?: ""
                val subject = i.getStringExtra(Intent.EXTRA_SUBJECT) ?: ""
                val uris = ArrayList<Uri>()
                @Suppress("DEPRECATION")
                if (action == Intent.ACTION_SEND) {
                    (if (Build.VERSION.SDK_INT >= 33) i.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
                    else i.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))?.let { uris.add(it) }
                } else {
                    (if (Build.VERSION.SDK_INT >= 33) i.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
                    else i.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM))?.let { uris.addAll(it) }
                }
                Thread {
                    val files = JSONArray()
                    for (u in uris.take(10)) {
                        try {
                            var name = "ficheiro"
                            contentResolver.query(u, null, null, null, null)?.use { c ->
                                val idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                                if (c.moveToFirst() && idx >= 0) name = c.getString(idx)
                            }
                            val bytes = contentResolver.openInputStream(u)?.use { it.readBytes() } ?: continue
                            val f = JSONObject().put("name", name).put("type", contentResolver.getType(u) ?: "").put("size", bytes.size)
                            if (bytes.size <= 8 * 1024 * 1024) f.put("data", Base64.encodeToString(bytes, Base64.NO_WRAP))
                            else f.put("tooLarge", true)
                            files.put(f)
                        } catch (_: Exception) {
                        }
                    }
                    Events.push(JSONObject().put("type", "share").put("text", text).put("subject", subject).put("files", files))
                    drainEvents()
                }.start()
            }
        }
        // não repetir o evento se a atividade for recriada
        setIntent(Intent(Intent.ACTION_MAIN))
    }

    private var lastOta = 0L

    /** Procura atualização OTA (no máx. 1x por hora, em segundo plano). */
    private fun checkOta() {
        val now = System.currentTimeMillis()
        if (now - lastOta < 3_600_000) return
        lastOta = now
        Thread { if (Ota.check(applicationContext)) notifyUpdate() }.start()
    }

    private fun notifyUpdate() {
        runOnUiThread {
            web.evaluateJavascript(onlyInApp("window.dispatchEvent(new CustomEvent('appbridge:update'))"), null)
        }
    }

    /** Serve ficheiros do bundle OTA (se houver); null => cai nos assets embutidos. */
    private fun otaResponse(p: String): WebResourceResponse? {
        val root = Ota.active(this) ?: return null
        val f = java.io.File(root, p)
        if (!f.canonicalPath.startsWith(root.canonicalPath + java.io.File.separator) || !f.isFile) return null
        val ext = f.extension.lowercase()
        val mime = when (ext) {
            "js", "mjs" -> "text/javascript"
            "css" -> "text/css"
            "html", "htm" -> "text/html"
            "json", "webmanifest" -> "application/json"
            "svg" -> "image/svg+xml"
            "wasm" -> "application/wasm"
            else -> android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
        }
        return WebResourceResponse(mime, "utf-8", f.inputStream())
    }

    override fun onRequestPermissionsResult(code: Int, perms: Array<out String>, results: IntArray) {
        super.onRequestPermissionsResult(code, perms, results)
        val ok = results.isNotEmpty() && results.all { it == PackageManager.PERMISSION_GRANTED }
        when (code) {
            REQ_WEB -> {
                val r = pendingWeb
                pendingWeb = null
                if (r != null) {
                    if (ok) r.grant(r.resources.filter {
                        it == PermissionRequest.RESOURCE_VIDEO_CAPTURE || it == PermissionRequest.RESOURCE_AUDIO_CAPTURE
                    }.toTypedArray()) else r.deny()
                }
            }
            REQ_BLE -> {
                val cb = blePending
                blePending = null
                cb?.invoke(ok)
            }
            REQ_GEO -> {
                val g = pendingGeo
                pendingGeo = null
                g?.second?.invoke(g.first, results.any { it == PackageManager.PERMISSION_GRANTED }, false)
            }
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == REQ_PICK) {
            finishPick(data, resultCode == RESULT_OK)
            return
        }
        if (requestCode == REQ_SAVE) {
            finishSave(data, resultCode == RESULT_OK)
            return
        }
        if (requestCode == REQ_FILE) {
            fileCb?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data))
            fileCb = null
            return
        }
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (web.canGoBack()) web.goBack() else {
            @Suppress("DEPRECATION")
            super.onBackPressed()
        }
    }

    override fun onResume() { super.onResume(); web.onResume(); checkOta() }
    override fun onPause() { web.onPause(); super.onPause() }
}
