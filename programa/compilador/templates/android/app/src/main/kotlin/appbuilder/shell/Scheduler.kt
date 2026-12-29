package appbuilder.shell

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import org.json.JSONObject

/** Notificações agendadas (AlarmManager). Persistidas e re-armadas após reboot. */
object Scheduler {
    private fun prefs(c: Context) = c.getSharedPreferences("sched", Context.MODE_PRIVATE)

    private fun pi(c: Context, id: String) = PendingIntent.getBroadcast(
        c, id.hashCode(),
        Intent(c, AlarmReceiver::class.java).setAction("appbuilder.sched").putExtra("id", id),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    )

    private fun arm(c: Context, id: String, at: Long) {
        val am = c.getSystemService(AlarmManager::class.java)
        val exact = Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()
        if (exact) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi(c, id))
        else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi(c, id))
    }

    fun schedule(c: Context, id: String, title: String, body: String, at: Long, repeatMs: Long, options: String = "") {
        val o = JSONObject().put("title", title).put("body", body).put("at", at).put("repeat", repeatMs).put("options", options)
        prefs(c).edit().putString(id, o.toString()).apply()
        arm(c, id, at)
    }

    fun cancel(c: Context, id: String) {
        prefs(c).edit().remove(id).apply()
        c.getSystemService(AlarmManager::class.java).cancel(pi(c, id))
    }

    fun rearmAll(c: Context) {
        val now = System.currentTimeMillis()
        for ((id, v) in prefs(c).all) {
            val o = JSONObject(v as String)
            var at = o.getLong("at")
            val rep = o.getLong("repeat")
            if (at < now) {
                if (rep <= 0) { prefs(c).edit().remove(id).apply(); continue }
                at += ((now - at) / rep + 1) * rep
                o.put("at", at)
                prefs(c).edit().putString(id, o.toString()).apply()
            }
            arm(c, id, at)
        }
    }

    fun fire(c: Context, id: String) {
        val v = prefs(c).getString(id, null) ?: return
        val o = JSONObject(v)
        val opts = try { JSONObject(o.optString("options", "")) } catch (_: Exception) { null }
        Notifier.show(c, o.getString("title"), o.getString("body"), opts)
        val rep = o.getLong("repeat")
        if (rep > 0) {
            var at = o.getLong("at")
            val now = System.currentTimeMillis()
            while (at <= now) at += rep
            schedule(c, id, o.getString("title"), o.getString("body"), at, rep, o.optString("options", ""))
        } else {
            prefs(c).edit().remove(id).apply()
        }
    }
}

class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        intent.getStringExtra("id")?.let { Scheduler.fire(context, it) }
    }
}
