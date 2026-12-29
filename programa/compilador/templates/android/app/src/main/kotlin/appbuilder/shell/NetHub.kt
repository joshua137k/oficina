package appbuilder.shell

import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory

/**
 * AppBridge.net: clientes e servidores TCP, UDP e HTTP.
 * Tudo passa por 3 chamadas (open, send, close). Os eventos voltam ao JavaScript por `emit(id, evento)`.
 * Eventos: ready, data, connection, message, request, error, close.
 */
class NetHub(private val emit: (String, JSONObject) -> Unit) {
    private class Entry(val kind: String) {
        @Volatile var socket: Socket? = null
        @Volatile var server: ServerSocket? = null
        @Volatile var udp: DatagramSocket? = null
        val closed = AtomicBoolean(false)
        val writer: ExecutorService = Executors.newSingleThreadExecutor()
    }

    private class Pending(val socket: Socket, val head: Boolean)

    private val entries = HashMap<String, Entry>()
    private val pending = HashMap<String, Pending>()
    private val seq = AtomicInteger()
    private val pool: ExecutorService = Executors.newCachedThreadPool()
    private val timer: ScheduledExecutorService = Executors.newSingleThreadScheduledExecutor()

    private val maxEntries = 64
    private val maxBody = 16 * 1024 * 1024
    private val maxBacklog = 8L * 1024 * 1024

    // ───────────────────────── chamadas do JavaScript ─────────────────────────

    fun open(id: String, json: String) {
        var e: Entry? = null
        try {
            val o = JSONObject(json)
            val kind = o.getString("kind")
            val entry = Entry(kind)
            e = entry
            synchronized(entries) {
                if (entries.size >= maxEntries) throw IllegalStateException("demasiados sockets abertos (máx. $maxEntries)")
                entries[id] = entry
            }
            when (kind) {
                "tcp" -> pool.execute { tcpClient(id, entry, o) }
                "tcpListen" -> tcpListen(id, entry, o)
                "udp" -> udpOpen(id, entry, o)
                "http" -> httpListen(id, entry, o)
                else -> throw IllegalArgumentException("tipo de socket desconhecido")
            }
        } catch (ex: Exception) {
            if (e != null) fail(id, e, ex) else emitError(id, ex)
        }
    }

    fun send(id: String, json: String): String {
        val p = synchronized(pending) { pending.remove(id) }
        if (p != null) {
            pool.execute { respond(p, json) }
            return ""
        }
        val e = synchronized(entries) { entries[id] } ?: return JSONObject().put("error", "o socket está fechado").toString()
        return try {
            val o = JSONObject(json)
            val bytes = Base64.decode(o.optString("data"), Base64.DEFAULT)
            when (e.kind) {
                "tcp" -> {
                    val s = e.socket ?: throw IllegalStateException("ainda a ligar")
                    e.writer.execute {
                        try { s.getOutputStream().apply { write(bytes); flush() } } catch (ex: Exception) { fail(id, e, ex) }
                    }
                }
                "udp" -> {
                    val ds = e.udp ?: throw IllegalStateException("socket fechado")
                    val host = o.getString("host")
                    val port = o.getInt("port")
                    e.writer.execute {
                        try { ds.send(DatagramPacket(bytes, bytes.size, InetAddress.getByName(host), port)) } catch (ex: Exception) { emitError(id, ex) }
                    }
                }
                else -> throw IllegalStateException("este socket não envia dados")
            }
            ""
        } catch (ex: Exception) {
            JSONObject().put("error", ex.message ?: ex.toString()).toString()
        }
    }

    fun close(id: String) {
        val e = synchronized(entries) { entries[id] } ?: return
        finish(id, e, null)
    }

    fun localIps(): List<String> {
        val out = ArrayList<String>()
        try {
            for (ni in java.util.Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp || ni.isLoopback) continue
                for (a in java.util.Collections.list(ni.inetAddresses)) if (a is Inet4Address && !a.isLoopbackAddress) out.add(a.hostAddress ?: continue)
            }
        } catch (_: Exception) {
        }
        return out
    }

    // ───────────────────────── fim de vida ─────────────────────────

    private fun emitError(id: String, ex: Exception) {
        emit(id, JSONObject().put("kind", "error").put("message", ex.message ?: ex.toString()))
    }

    private fun fail(id: String, e: Entry, ex: Exception) {
        if (e.closed.get()) return
        emitError(id, ex)
        finish(id, e, ex.message)
    }

    private fun finish(id: String, e: Entry, message: String?) {
        if (!e.closed.compareAndSet(false, true)) return
        synchronized(entries) { entries.remove(id) }
        try { e.socket?.close() } catch (_: Exception) {}
        try { e.server?.close() } catch (_: Exception) {}
        try { e.udp?.close() } catch (_: Exception) {}
        e.writer.shutdown()
        val o = JSONObject().put("kind", "close")
        if (message != null) o.put("message", message)
        emit(id, o)
    }

    private fun bindAddr(lan: Boolean): InetAddress = if (lan) InetAddress.getByName("0.0.0.0") else InetAddress.getByName("127.0.0.1")

    private fun ready(id: String, local: InetAddress?, localPort: Int, remote: InetAddress?, remotePort: Int) {
        emit(id, JSONObject().put("kind", "ready").put("localAddress", local?.hostAddress ?: "").put("localPort", localPort)
            .put("remoteAddress", remote?.hostAddress ?: "").put("remotePort", remotePort))
    }

    // ───────────────────────── TCP ─────────────────────────

    private fun tcpClient(id: String, e: Entry, o: JSONObject) {
        try {
            val host = o.getString("host")
            val port = o.getInt("port")
            var sock = Socket()
            e.socket = sock
            sock.connect(InetSocketAddress(host, port), o.optInt("timeout", 15000))
            if (o.optBoolean("tls")) {
                val ssl = (SSLSocketFactory.getDefault() as SSLSocketFactory).createSocket(sock, host, port, true) as SSLSocket
                e.socket = ssl
                ssl.startHandshake()
                if (!HttpsURLConnection.getDefaultHostnameVerifier().verify(host, ssl.session)) throw IOException("o certificado não é de $host")
                sock = ssl
            }
            if (e.closed.get()) { sock.close(); return }
            sock.tcpNoDelay = true
            ready(id, sock.localAddress, sock.localPort, sock.inetAddress, sock.port)
            readLoop(id, e, sock)
        } catch (ex: Exception) {
            if (!e.closed.get()) fail(id, e, ex)
        }
    }

    private fun readLoop(id: String, e: Entry, s: Socket) {
        val buf = ByteArray(32768)
        try {
            val inp = s.getInputStream()
            while (true) {
                // o JavaScript está atrasado: sem ler, é o próprio TCP que trava o outro lado
                while (Events.netBacklog > maxBacklog && !e.closed.get()) Thread.sleep(10)
                val n = inp.read(buf)
                if (n < 0) break
                emit(id, JSONObject().put("kind", "data").put("data", Base64.encodeToString(buf, 0, n, Base64.NO_WRAP)))
            }
            finish(id, e, null)
        } catch (ex: Exception) {
            if (!e.closed.get()) fail(id, e, ex)
        }
    }

    private fun tcpListen(id: String, e: Entry, o: JSONObject) {
        val ss = ServerSocket()
        ss.reuseAddress = true
        ss.bind(InetSocketAddress(bindAddr(o.optBoolean("lan")), o.getInt("port")))
        e.server = ss
        ready(id, ss.inetAddress, ss.localPort, null, 0)
        pool.execute {
            while (!e.closed.get()) {
                val c = try { ss.accept() } catch (_: IOException) { break }
                val cid = "c" + seq.incrementAndGet() + "_" + System.nanoTime().toString(36)
                val ce = Entry("tcp")
                ce.socket = c
                val full = synchronized(entries) { if (entries.size >= maxEntries) true else { entries[cid] = ce; false } }
                if (full) { try { c.close() } catch (_: Exception) {}; continue }
                c.tcpNoDelay = true
                emit(id, JSONObject().put("kind", "connection").put("conn", cid)
                    .put("remoteAddress", c.inetAddress?.hostAddress ?: "").put("remotePort", c.port))
                pool.execute { readLoop(cid, ce, c) }
            }
            finish(id, e, null)
        }
    }

    // ───────────────────────── UDP ─────────────────────────

    private fun udpOpen(id: String, e: Entry, o: JSONObject) {
        val ds = DatagramSocket(null)
        ds.reuseAddress = true
        ds.broadcast = o.optBoolean("broadcast")
        ds.bind(InetSocketAddress(bindAddr(o.optBoolean("lan", true)), o.optInt("port", 0)))
        e.udp = ds
        ready(id, ds.localAddress, ds.localPort, null, 0)
        pool.execute {
            val buf = ByteArray(65535)
            try {
                while (!e.closed.get()) {
                    val p = DatagramPacket(buf, buf.size)
                    ds.receive(p)
                    emit(id, JSONObject().put("kind", "message").put("address", p.address?.hostAddress ?: "").put("port", p.port)
                        .put("data", Base64.encodeToString(p.data, p.offset, p.length, Base64.NO_WRAP)))
                }
            } catch (ex: Exception) {
                if (!e.closed.get()) fail(id, e, ex)
            }
        }
    }

    // ───────────────────────── HTTP ─────────────────────────

    private fun httpListen(id: String, e: Entry, o: JSONObject) {
        val ss = ServerSocket()
        ss.reuseAddress = true
        ss.bind(InetSocketAddress(bindAddr(o.optBoolean("lan")), o.getInt("port")))
        e.server = ss
        ready(id, ss.inetAddress, ss.localPort, null, 0)
        pool.execute {
            while (!e.closed.get()) {
                val c = try { ss.accept() } catch (_: IOException) { break }
                pool.execute { serveHttp(id, e, c) }
            }
            finish(id, e, null)
        }
    }

    private fun plain(c: Socket, status: Int, text: String) {
        try {
            val b = text.toByteArray(Charsets.UTF_8)
            c.getOutputStream().apply {
                write(("HTTP/1.1 $status ${reason(status)}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: ${b.size}\r\nConnection: close\r\n\r\n").toByteArray())
                write(b); flush()
            }
        } catch (_: Exception) {
        }
        try { c.close() } catch (_: Exception) {}
    }

    private fun readHead(inp: InputStream): String? {
        val out = ByteArrayOutputStream()
        var state = 0
        while (out.size() < 65536) {
            val b = inp.read()
            if (b < 0) return null
            out.write(b)
            state = when {
                b == 13 && (state == 0 || state == 2) -> state + 1
                b == 10 && (state == 1 || state == 3) -> state + 1
                else -> 0
            }
            if (state == 4) return String(out.toByteArray(), Charsets.ISO_8859_1)
        }
        return null
    }

    private fun readLine(inp: InputStream): String? {
        val out = ByteArrayOutputStream()
        while (out.size() < 4096) {
            val b = inp.read()
            if (b < 0) return null
            if (b == 10) return String(out.toByteArray(), Charsets.ISO_8859_1).trimEnd('\r')
            out.write(b)
        }
        return null
    }

    /** Corpo em pedaços (Transfer-Encoding: chunked). null se estiver mal formado. */
    private fun readChunked(inp: InputStream): ByteArray? {
        val out = ByteArrayOutputStream()
        while (true) {
            val line = readLine(inp) ?: return null
            val size = line.substringBefore(';').trim().toIntOrNull(16) ?: return null
            if (size < 0) return null
            if (size == 0) {
                while (true) { val t = readLine(inp) ?: return null; if (t.isEmpty()) break }
                return out.toByteArray()
            }
            if (out.size().toLong() + size > maxBody) throw IllegalStateException("grande")
            val buf = ByteArray(size)
            var got = 0
            while (got < size) {
                val n = inp.read(buf, got, size - got)
                if (n < 0) return null
                got += n
            }
            out.write(buf)
            if (readLine(inp) == null) return null
        }
    }

    private fun serveHttp(id: String, e: Entry, c: Socket) {
        try {
            c.soTimeout = 15000
            val inp = BufferedInputStream(c.getInputStream())
            val head = readHead(inp) ?: return plain(c, 400, "pedido inválido")
            val lines = head.split("\r\n")
            val rl = lines[0].split(" ")
            if (rl.size < 3) return plain(c, 400, "pedido inválido")
            val headers = JSONArray()
            var len = 0L
            var chunked = false
            var expect = false
            for (l in lines.drop(1)) {
                val i = l.indexOf(':')
                if (i <= 0) continue
                val k = l.substring(0, i).trim()
                val v = l.substring(i + 1).trim()
                headers.put(JSONArray().put(k).put(v))
                when (k.lowercase()) {
                    "content-length" -> len = v.toLongOrNull() ?: -1
                    "transfer-encoding" -> if (v.lowercase().contains("chunked")) chunked = true
                    "expect" -> if (v.lowercase().contains("100-continue")) expect = true
                }
            }
            if (!chunked && (len < 0 || len > maxBody)) return plain(c, 413, "corpo demasiado grande (máx. 16 MB)")
            if (expect && (chunked || len > 0)) c.getOutputStream().apply { write("HTTP/1.1 100 Continue\r\n\r\n".toByteArray()); flush() }
            val body: ByteArray
            if (chunked) {
                body = try { readChunked(inp) } catch (_: IllegalStateException) { return plain(c, 413, "corpo demasiado grande (máx. 16 MB)") }
                    ?: return plain(c, 400, "corpo inválido")
            } else {
                body = ByteArray(len.toInt())
                var got = 0
                while (got < body.size) {
                    val n = inp.read(body, got, body.size - got)
                    if (n < 0) return plain(c, 400, "corpo incompleto")
                    got += n
                }
            }
            c.soTimeout = 0
            val rid = "r" + seq.incrementAndGet() + "_" + System.nanoTime().toString(36)
            synchronized(pending) { pending[rid] = Pending(c, rl[0].equals("HEAD", true)) }
            timer.schedule(Runnable {
                val p = synchronized(pending) { pending.remove(rid) }
                if (p != null) plain(p.socket, 504, "a app não respondeu a tempo")
            }, 30, TimeUnit.SECONDS)
            emit(id, JSONObject().put("kind", "request").put("req", rid).put("method", rl[0]).put("path", rl[1]).put("headers", headers)
                .put("remoteAddress", c.inetAddress?.hostAddress ?: "").put("data", Base64.encodeToString(body, Base64.NO_WRAP)))
        } catch (_: Exception) {
            try { c.close() } catch (_: Exception) {}
        }
    }

    private fun respond(p: Pending, json: String) {
        val c = p.socket
        try {
            val o = JSONObject(json)
            val status = o.optInt("status", 200)
            if (status !in 100..599) return plain(c, 500, "estado HTTP inválido")
            val body = Base64.decode(o.optString("data"), Base64.DEFAULT)
            val sb = StringBuilder("HTTP/1.1 $status ${reason(status)}\r\n")
            val hs = o.optJSONArray("headers") ?: JSONArray()
            for (i in 0 until hs.length()) {
                val h = hs.getJSONArray(i)
                val k = h.getString(0)
                val v = h.getString(1)
                if (k.contains('\r') || k.contains('\n') || v.contains('\r') || v.contains('\n')) continue
                if (k.lowercase() in setOf("content-length", "connection", "transfer-encoding")) continue
                sb.append(k).append(": ").append(v).append("\r\n")
            }
            sb.append("Content-Length: ").append(body.size).append("\r\nConnection: close\r\n\r\n")
            c.getOutputStream().apply {
                write(sb.toString().toByteArray(Charsets.UTF_8))
                if (!p.head) write(body)
                flush()
            }
        } catch (_: Exception) {
        }
        try { c.close() } catch (_: Exception) {}
    }

    private fun reason(s: Int) = when (s) {
        200 -> "OK"; 201 -> "Created"; 202 -> "Accepted"; 204 -> "No Content"; 301 -> "Moved Permanently"; 302 -> "Found"; 304 -> "Not Modified"
        400 -> "Bad Request"; 401 -> "Unauthorized"; 403 -> "Forbidden"; 404 -> "Not Found"; 405 -> "Method Not Allowed"; 409 -> "Conflict"
        411 -> "Length Required"; 413 -> "Payload Too Large"; 500 -> "Internal Server Error"; 501 -> "Not Implemented"
        502 -> "Bad Gateway"; 503 -> "Service Unavailable"; 504 -> "Gateway Timeout"
        else -> "Status"
    }
}
