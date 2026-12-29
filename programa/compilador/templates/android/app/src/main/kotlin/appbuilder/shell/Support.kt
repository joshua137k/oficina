package appbuilder.shell

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.drawable.Icon
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

object AppConfig {
    fun load(c: Context): JSONObject =
        JSONObject(c.assets.open("app.json").bufferedReader().use { it.readText() })

    fun has(c: Context, perm: String): Boolean {
        val arr = load(c).optJSONArray("permissions") ?: return false
        for (i in 0 until arr.length()) if (arr.optString(i) == perm) return true
        return false
    }
}

/**
 * Fila de eventos nativos para o JavaScript. Passam por aqui duas coisas:
 *  - o que vem de fora (partilhas, links, toques em notificações): guardam-se os 50 mais recentes;
 *  - as respostas e mensagens que a app pediu (tipos "__result", "__ws", "__net", "__ble"): nunca se deitam fora,
 *    porque quem espera por uma resposta perdida fica à espera para sempre.
 * O progresso de uma transferência ("__progress") só interessa no último valor: o novo substitui o que lá está.
 */
object Events {
    private const val MAX_EXTERNAL = 50
    private val q = ArrayList<JSONObject>()

    /** Caracteres de dados de rede à espera do JavaScript. O NetHub deixa de ler o TCP enquanto for grande. */
    @Volatile
    var netBacklog = 0L
        private set

    private fun type(e: JSONObject) = e.optString("type")

    @Synchronized
    fun push(e: JSONObject) {
        if (type(e) == "__progress") {
            val i = q.indexOfLast { type(it) == "__progress" && it.optString("id") == e.optString("id") }
            if (i >= 0) { q[i] = e; return }
        }
        q.add(e)
        if (type(e) == "__net") netBacklog += e.optString("data").length
        if (!type(e).startsWith("__") && q.count { !type(it).startsWith("__") } > MAX_EXTERNAL)
            q.removeAt(q.indexOfFirst { !type(it).startsWith("__") })
    }

    @Synchronized
    fun take(): JSONArray {
        val a = JSONArray(q)
        q.clear()
        netBacklog = 0
        return a
    }
}

object Notifier {
    const val CHANNEL = "default"
    const val CHANNEL_SERVICE = "service"
    private const val IMAGE_MAX = 5L * 1024 * 1024

    fun ensureChannels(c: Context) {
        val nm = c.getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(
                NotificationChannel(CHANNEL, "Notificações", NotificationManager.IMPORTANCE_HIGH)
            )
        }
        if (nm.getNotificationChannel(CHANNEL_SERVICE) == null) {
            nm.createNotificationChannel(
                NotificationChannel(CHANNEL_SERVICE, "Ligação em segundo plano", NotificationManager.IMPORTANCE_MIN)
            )
        }
    }

    /** "img/a.png" (ficheiro da app), "fs:pasta/a.png" (AppBridge.fs) ou "data:image/png;base64,...". */
    private fun bytesOf(c: Context, ref: String): ByteArray? = try {
        fun inside(root: File, path: String): File? {
            val f = File(root, path).canonicalFile
            return if (f.path.startsWith(root.canonicalPath + File.separator) && f.length() <= IMAGE_MAX) f else null
        }
        when {
            ref.startsWith("data:") -> Base64.decode(ref.substringAfter(','), Base64.DEFAULT)
            ref.startsWith("fs:") -> inside(File(c.filesDir, "ab_files"), ref.removePrefix("fs:"))?.readBytes()
            ref.split('/').any { it == ".." } -> null
            else -> {
                val path = ref.removePrefix("/")
                val ota = Ota.active(c)?.let { inside(it, path) }
                if (ota != null && ota.isFile) ota.readBytes() else c.assets.open("www/$path").use { it.readBytes() }
            }
        }
    } catch (_: Exception) {
        null
    }

    /** Imagem de uma opção, reduzida a [max] píxeis (as notificações têm um limite de tamanho). */
    private fun bitmap(c: Context, ref: String?, max: Int): Bitmap? {
        if (ref.isNullOrEmpty()) return null
        val data = bytesOf(c, ref) ?: return null
        val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(data, 0, data.size, size)
        var sample = 1
        while (maxOf(size.outWidth, size.outHeight) / sample > max) sample *= 2
        return BitmapFactory.decodeByteArray(data, 0, data.size, BitmapFactory.Options().apply { inSampleSize = sample })
    }

    /**
     * Canal (categoria nas definições do Android, onde o utilizador muda som e vibração). Sem "priority",
     * "silent" nem "channel" é o canal de sempre. A importância de um canal não muda depois de criado.
     */
    private fun channelFor(c: Context, opts: JSONObject?): String {
        val priority = if (opts?.optBoolean("silent") == true) "low" else opts?.optString("priority", "")?.ifEmpty { "high" } ?: "high"
        val name = opts?.optString("channel", "") ?: ""
        val (importance, fallback) = when (priority) {
            "low" -> NotificationManager.IMPORTANCE_LOW to "Notificações silenciosas"
            "default" -> NotificationManager.IMPORTANCE_DEFAULT to "Notificações normais"
            else -> NotificationManager.IMPORTANCE_HIGH to ""
        }
        if (name.isEmpty() && fallback.isEmpty()) return CHANNEL
        val id = "c_${priority}_${name.hashCode()}"
        c.getSystemService(NotificationManager::class.java)
            .createNotificationChannel(NotificationChannel(id, name.ifEmpty { fallback }, importance))
        return id
    }

    /**
     * opts (todos opcionais): id, tag, data (qualquer JSON), actions: [{id, title}] (máx. 3), icon, image,
     * smallIcon (só conta a transparência), color "#RRGGBB", subtitle, priority "high"|"default"|"low", silent,
     * channel, ongoing, progress (0..1, {value, max} ou "indeterminate").
     * Tocar na notificação (ou numa ação) abre a app e gera o evento "notification" no JavaScript.
     */
    fun show(c: Context, title: String, body: String, opts: JSONObject? = null) {
        ensureChannels(c)
        val nid = opts?.optString("id", "") ?: ""
        val tag = opts?.optString("tag", "")?.ifEmpty { null }
        val data = if (opts != null && opts.has("data")) opts.get("data").toString() else ""
        val notifId = if (nid.isNotEmpty()) nid.hashCode() else (System.currentTimeMillis() % Int.MAX_VALUE).toInt()

        fun pending(action: String): PendingIntent {
            val i = Intent(c, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                .setAction("appbuilder.notif.$notifId.$action")
                .putExtra("ab_nid", nid)
                .putExtra("ab_action", action)
                .putExtra("ab_data", data)
            return PendingIntent.getActivity(
                c, "$notifId/$action".hashCode(), i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
        }

        val ongoing = opts?.optBoolean("ongoing") == true
        val b = Notification.Builder(c, channelFor(c, opts))
            .setSmallIcon(R.drawable.ic_notify)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(Notification.BigTextStyle().bigText(body))
            .setContentIntent(pending(""))
            .setAutoCancel(!ongoing)
            .setOngoing(ongoing)
        bitmap(c, opts?.optString("smallIcon", ""), 96)?.let { b.setSmallIcon(Icon.createWithBitmap(it)) }
        bitmap(c, opts?.optString("icon", ""), 256)?.let { b.setLargeIcon(it) }
        bitmap(c, opts?.optString("image", ""), 1024)?.let {
            b.setStyle(Notification.BigPictureStyle().bigPicture(it).setSummaryText(body))
        }
        opts?.optString("color", "")?.ifEmpty { null }?.let {
            try { b.setColor(Color.parseColor(it)) } catch (_: IllegalArgumentException) {}
        }
        opts?.optString("subtitle", "")?.ifEmpty { null }?.let { b.setSubText(it) }
        val progress = opts?.opt("progress")
        when (progress) {
            "indeterminate" -> b.setProgress(0, 0, true)
            is Number -> b.setProgress(1000, (progress.toDouble().coerceIn(0.0, 1.0) * 1000).toInt(), false)
            is JSONObject -> b.setProgress(progress.optInt("max", 100), progress.optInt("value"), false)
        }
        if (progress != null) b.setOnlyAlertOnce(true) // atualizar a barra não volta a tocar
        val actions = opts?.optJSONArray("actions")
        if (actions != null) {
            for (k in 0 until minOf(actions.length(), 3)) {
                val a = actions.optJSONObject(k) ?: continue
                val aid = a.optString("id")
                if (aid.isEmpty()) continue
                b.addAction(
                    Notification.Action.Builder(
                        Icon.createWithResource(c, R.drawable.ic_notify), a.optString("title", aid), pending(aid)
                    ).build()
                )
            }
        }
        c.getSystemService(NotificationManager::class.java).notify(tag, notifId, b.build())
    }
}
