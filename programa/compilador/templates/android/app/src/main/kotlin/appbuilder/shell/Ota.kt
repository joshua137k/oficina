package appbuilder.shell

import android.content.Context
import android.util.Base64
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.KeyFactory
import java.security.MessageDigest
import java.security.Signature
import java.security.spec.X509EncodedKeySpec
import java.util.zip.ZipInputStream

/**
 * Atualizações OTA do bundle web (www). O manifest vem assinado (RSA/SHA-256) com a chave
 * cuja parte pública está embutida em app.json; o zip tem de bater com o hash assinado.
 */
object Ota {
    private val lock = Any()

    private fun root(c: Context) = File(c.filesDir, "ota")
    private fun state(c: Context): JSONObject? = try {
        JSONObject(File(root(c), "current.json").readText())
    } catch (_: Exception) { null }

    /** Pasta www do bundle OTA válido para esta versão da shell, ou null. */
    fun active(c: Context): File? {
        val cfg = AppConfig.load(c)
        if (!cfg.optBoolean("ota")) return null
        val s = state(c) ?: return null
        if (s.optString("shell_bundle") != cfg.optString("bundle_id")) return null
        val www = File(root(c), "www")
        return if (File(www, "index.html").exists()) www else null
    }

    private fun httpsOk(u: String): Boolean =
        u.startsWith("https://")

    private fun fetch(u: String, max: Int): ByteArray {
        require(httpsOk(u)) { "só https: $u" }
        val conn = URL(u).openConnection() as HttpURLConnection
        conn.connectTimeout = 15_000
        conn.readTimeout = 60_000
        conn.useCaches = false
        try {
            if (conn.responseCode != 200) throw IllegalStateException("$u: ${conn.responseCode}")
            val out = java.io.ByteArrayOutputStream()
            conn.inputStream.use { ins ->
                val buf = ByteArray(16 * 1024)
                while (true) {
                    val n = ins.read(buf)
                    if (n < 0) break
                    out.write(buf, 0, n)
                    if (out.size() > max) throw IllegalStateException("resposta demasiado grande")
                }
            }
            return out.toByteArray()
        } finally {
            conn.disconnect()
        }
    }

    private fun resolve(base: String, name: String) = URL(URL(base), name).toString()

    private fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }

    /** Procura e instala atualização. true = bundle novo pronto (aplica ao recarregar). */
    fun check(c: Context): Boolean = synchronized(lock) { doCheck(c) }

    private fun doCheck(c: Context): Boolean {
        val cfg = AppConfig.load(c)
        val base = cfg.optString("update_url")
        if (!cfg.optBoolean("ota") || base.isEmpty()) return false
        try {
            val m = JSONObject(String(fetch(resolve(base, "manifest.json"), 64 * 1024)))
            if (m.getString("id") != cfg.getString("id")) return false

            val msg = "${m.getString("id")}\n${m.getString("bundle")}\n${m.getString("version")}\n" +
                "${m.getInt("min_shell_api")}\n${m.getLong("ts")}"
            val key = KeyFactory.getInstance("RSA").generatePublic(
                X509EncodedKeySpec(Base64.decode(cfg.getString("update_pubkey"), Base64.DEFAULT))
            )
            val sig = Signature.getInstance("SHA256withRSA")
            sig.initVerify(key)
            sig.update(msg.toByteArray())
            if (!sig.verify(Base64.decode(m.getString("sig"), Base64.DEFAULT))) return false

            if (m.getInt("min_shell_api") > cfg.optInt("shell_api", 1)) return false

            var activeBundle = cfg.optString("bundle_id")
            var activeTs = cfg.optLong("bundle_ts")
            if (active(c) != null) {
                val s = state(c)!!
                activeBundle = s.getString("bundle")
                activeTs = s.getLong("ts")
            }
            if (m.getString("bundle") == activeBundle || m.getLong("ts") <= activeTs) return false

            val data = fetch(resolve(base, m.getString("url")), 200 * 1024 * 1024)
            val digest = hex(MessageDigest.getInstance("SHA-256").digest(data))
            if (digest != m.getString("bundle")) return false

            val r = root(c)
            val tmp = File(r, "tmp-${System.nanoTime()}")
            tmp.mkdirs()
            try {
                val tmpPath = tmp.canonicalPath + File.separator
                ZipInputStream(data.inputStream()).use { zin ->
                    while (true) {
                        val e = zin.nextEntry ?: break
                        if (e.isDirectory) continue
                        val dst = File(tmp, e.name)
                        if (!dst.canonicalPath.startsWith(tmpPath)) return false
                        dst.parentFile?.mkdirs()
                        dst.outputStream().use { zin.copyTo(it) }
                    }
                }
                if (!File(tmp, "index.html").exists()) return false
                val www = File(r, "www")
                val old = File(r, "www.old")
                old.deleteRecursively()
                if (www.exists()) www.renameTo(old)
                if (!tmp.renameTo(www)) {
                    old.renameTo(www)
                    return false
                }
                File(r, "current.json").writeText(
                    JSONObject().put("bundle", m.getString("bundle")).put("ts", m.getLong("ts"))
                        .put("shell_bundle", cfg.optString("bundle_id")).toString()
                )
                old.deleteRecursively()
                return true
            } finally {
                tmp.deleteRecursively()
            }
        } catch (_: Exception) {
            return false
        }
    }
}
