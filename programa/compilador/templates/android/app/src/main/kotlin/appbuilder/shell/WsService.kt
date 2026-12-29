package appbuilder.shell

import android.app.Notification
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * Foreground Service que mantém um WebSocket aberto ao servidor (app.json -> server_ws)
 * e transforma cada mensagem numa notificação nativa, com a interface fechada.
 * Aceita {"title","body"} ou o formato do ntfy ({"event":"message","title","message"}).
 */
class WsService : Service() {

    private val client = OkHttpClient.Builder()
        .pingInterval(30, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .build()
    private var ws: WebSocket? = null
    private var stopped = false
    private var retry = 0
    private val handler = Handler(Looper.getMainLooper())

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        Notifier.ensureChannels(this)
        val name = AppConfig.load(this).optString("name", "App")
        val n = Notification.Builder(this, Notifier.CHANNEL_SERVICE)
            .setSmallIcon(R.drawable.ic_notify)
            .setContentTitle(name)
            .setContentText("A escutar notificações")
            .setOngoing(true)
            .build()
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(1, n)
        }
        if (ws == null) connect()
        return START_STICKY
    }

    private fun connect() {
        if (stopped) return
        val url = AppConfig.load(this).optString("server_ws")
        if (url.isEmpty()) { stopSelf(); return }
        val req = Request.Builder().url(url).build()
        var self: WebSocket? = null
        self = client.newWebSocket(req, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) { retry = 0 }
            override fun onMessage(webSocket: WebSocket, text: String) { handleMessage(text) }
            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) { reconnect(webSocket) }
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) { reconnect(webSocket) }
        })
        ws = self
    }

    private fun reconnect(from: WebSocket) {
        if (stopped || ws !== from) return
        ws = null
        val delay = minOf(60_000L, 1000L shl minOf(retry, 6))
        retry++
        handler.postDelayed({ connect() }, delay)
    }

    private fun handleMessage(text: String) {
        val cfgName = AppConfig.load(this).optString("name", "App")
        var title = cfgName
        var body = text
        try {
            val o = JSONObject(text)
            if (o.optString("event", "message") != "message") return
            title = o.optString("title", cfgName)
            body = o.optString("message", o.optString("body", text))
        } catch (_: Exception) {
        }
        Notifier.show(this, title, body)
    }

    override fun onDestroy() {
        stopped = true
        handler.removeCallbacksAndMessages(null)
        ws?.close(1000, null)
        super.onDestroy()
    }
}

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED) return
        Scheduler.rearmAll(context)
        val cfg = AppConfig.load(context)
        if (cfg.optBoolean("background_service") && cfg.optString("server_ws").isNotEmpty()) {
            context.startForegroundService(Intent(context, WsService::class.java))
        }
    }
}
