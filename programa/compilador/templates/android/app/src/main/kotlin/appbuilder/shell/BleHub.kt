package appbuilder.shell

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.ParcelUuid
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

/**
 * AppBridge.ble: Bluetooth Low Energy, só o papel «central» (procurar, ligar, ler, escrever, subscrever).
 * Uma única chamada nativa, ble(id, json) com {op: ...}. O resultado volta por `result(id, json)`;
 * os eventos (aparelho encontrado, notificação, desligado) por `emit(idDoObjeto, json)`.
 * Cada aparelho ligado tem uma fila: o Android só aceita uma operação GATT de cada vez.
 */
@SuppressLint("MissingPermission")
class BleHub(
    private val ctx: Context,
    private val askPerms: (Array<String>, (Boolean) -> Unit) -> Unit,
    private val result: (String, JSONObject) -> Unit,
    private val emit: (String, JSONObject) -> Unit,
) {
    private val timer: ScheduledExecutorService = Executors.newSingleThreadScheduledExecutor()
    private val devs = HashMap<String, Dev>()
    private var scan: ScanSession? = null
    private val maxDevices = 8
    private val cccd: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")

    private fun err(m: String) = JSONObject().put("error", m)
    private fun b64(b: ByteArray?) = Base64.encodeToString(b ?: ByteArray(0), Base64.NO_WRAP)

    // ───────────────────────── entrada ─────────────────────────

    fun call(id: String, json: String) {
        try {
            val o = JSONObject(json)
            when (val op = o.getString("op")) {
                "state" -> result(id, state())
                "scan" -> { check(); withPerms(id, true) { startScan(id, o) } }
                "scanStop" -> { stopScan(o.optString("sid")); result(id, JSONObject().put("ok", true)) }
                "connect" -> { check(); withPerms(id, false) { connect(id, o) } }
                else -> deviceOp(id, op, o)
            }
        } catch (e: Exception) {
            result(id, err(e.message ?: e.toString()))
        }
    }

    private fun adapter(): BluetoothAdapter? = (ctx.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter

    private fun supported() = ctx.packageManager.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE) && adapter() != null

    private fun state(): JSONObject {
        val declared = AppConfig.has(ctx, "bluetooth")
        val ad = adapter()
        return JSONObject().put("supported", supported()).put("enabled", ad?.isEnabled == true).put("declared", declared)
    }

    /** Falha com uma mensagem útil se a app não pode usar Bluetooth. */
    private fun check() {
        if (!AppConfig.has(ctx, "bluetooth")) throw IllegalStateException("esta app não declara o Bluetooth: põe \"bluetooth\" em permissions no app.json e compila de novo")
        if (!supported()) throw IllegalStateException("este aparelho não tem Bluetooth Low Energy")
        if (adapter()?.isEnabled != true) throw IllegalStateException("o Bluetooth está desligado: liga-o nas definições do aparelho")
    }

    private fun withPerms(id: String, forScan: Boolean, action: () -> Unit) {
        val need = if (Build.VERSION.SDK_INT >= 31) {
            if (forScan) arrayOf(Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT) else arrayOf(Manifest.permission.BLUETOOTH_CONNECT)
        } else if (forScan) arrayOf(Manifest.permission.ACCESS_FINE_LOCATION) else emptyArray()
        val missing = need.filter { ctx.checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }.toTypedArray()
        if (missing.isEmpty()) { action(); return }
        askPerms(missing) { ok ->
            if (!ok) result(id, err("o utilizador recusou a permissão de Bluetooth"))
            else try { action() } catch (e: Exception) { result(id, err(e.message ?: e.toString())) }
        }
    }

    // ───────────────────────── procurar ─────────────────────────

    private class ScanSession(val sid: String, val callId: String, val cb: ScanCallback) {
        val found = LinkedHashMap<String, JSONObject>()
        var timeout: ScheduledFuture<*>? = null
    }

    private fun describe(r: ScanResult): JSONObject {
        val rec = r.scanRecord
        val name = rec?.deviceName ?: try { r.device.name } catch (_: Exception) { null }
        val j = JSONObject().put("id", r.device.address).put("name", name ?: "").put("rssi", r.rssi)
            .put("connectable", if (Build.VERSION.SDK_INT >= 26) r.isConnectable else true)
        val uuids = JSONArray()
        rec?.serviceUuids?.forEach { uuids.put(it.uuid.toString()) }
        j.put("services", uuids)
        val md = JSONObject()
        val sa = rec?.manufacturerSpecificData
        if (sa != null) for (i in 0 until sa.size()) md.put(sa.keyAt(i).toString(), b64(sa.valueAt(i)))
        j.put("manufacturerData", md)
        if (rec != null && rec.txPowerLevel != Int.MIN_VALUE) j.put("txPower", rec.txPowerLevel)
        return j
    }

    private fun startScan(callId: String, o: JSONObject) {
        val scanner = adapter()?.bluetoothLeScanner ?: throw IllegalStateException("o scanner Bluetooth não está disponível")
        stopScan(null)   // só uma procura de cada vez
        val sid = o.getString("sid")
        val duration = o.optLong("duration", 5000).coerceIn(500, 60000)
        val nameFilter = o.optString("name").lowercase()
        val filters = ArrayList<ScanFilter>()
        o.optJSONArray("services")?.let { a ->
            for (i in 0 until a.length()) filters.add(ScanFilter.Builder().setServiceUuid(ParcelUuid(UUID.fromString(a.getString(i)))).build())
        }
        lateinit var session: ScanSession
        val cb = object : ScanCallback() {
            override fun onScanResult(callbackType: Int, r: ScanResult) {
                val j = describe(r)
                if (nameFilter.isNotEmpty() && !j.optString("name").lowercase().contains(nameFilter)) return
                synchronized(session) { session.found[r.device.address] = j }
                emit(sid, JSONObject().put("kind", "device").put("device", j))
            }

            override fun onScanFailed(errorCode: Int) {
                finishScan(session, err("a procura falhou (código $errorCode)"))
            }
        }
        session = ScanSession(sid, callId, cb)
        scan = session
        val settings = ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build()
        scanner.startScan(if (filters.isEmpty()) null else filters, settings, cb)
        session.timeout = timer.schedule(Runnable { finishScan(session, null) }, duration, TimeUnit.MILLISECONDS)
    }

    private fun stopScan(sid: String?) {
        val s = scan ?: return
        if (sid != null && s.sid != sid) return
        finishScan(s, null)
    }

    private fun finishScan(s: ScanSession, error: JSONObject?) {
        synchronized(this) {
            if (scan !== s) return
            scan = null
        }
        s.timeout?.cancel(false)
        try { adapter()?.bluetoothLeScanner?.stopScan(s.cb) } catch (_: Exception) {}
        if (error != null) { result(s.callId, error); return }
        val list = synchronized(s) { s.found.values.sortedByDescending { it.optInt("rssi", -999) } }
        result(s.callId, JSONObject().put("devices", JSONArray(list)))
    }

    // ───────────────────────── aparelho ligado ─────────────────────────

    private class Op(val callId: String, val kind: String, val start: (BluetoothGatt) -> Boolean)

    private inner class Dev(val did: String, val device: BluetoothDevice) {
        var gatt: BluetoothGatt? = null
        val queue = ArrayDeque<Op>()
        var cur: Op? = null
        var curTimer: ScheduledFuture<*>? = null
        var connectId: String? = null
        var connectTimer: ScheduledFuture<*>? = null
        var mtu = 23
        var ready = false
        var closed = false
        var discovering = false

        val cb = object : BluetoothGattCallback() {
            override fun onConnectionStateChange(g: BluetoothGatt, status: Int, newState: Int) {
                if (newState == BluetoothProfile.STATE_CONNECTED && status == BluetoothGatt.GATT_SUCCESS) {
                    // um MTU maior deixa enviar mais bytes de uma vez; se o aparelho não responder, segue em 3 s
                    if (!g.requestMtu(247)) discover(g)
                    else timer.schedule(Runnable { discover(g) }, 3, TimeUnit.SECONDS)
                } else if (newState == BluetoothProfile.STATE_DISCONNECTED || status != BluetoothGatt.GATT_SUCCESS) {
                    teardown(this@Dev, if (status == 0) "o aparelho desligou-se" else "a ligação falhou (código $status)")
                }
            }

            override fun onMtuChanged(g: BluetoothGatt, m: Int, status: Int) {
                if (status == BluetoothGatt.GATT_SUCCESS) mtu = m
                discover(g)
            }

            override fun onServicesDiscovered(g: BluetoothGatt, status: Int) {
                val id = connectId ?: return
                connectId = null
                connectTimer?.cancel(false)
                if (status != BluetoothGatt.GATT_SUCCESS) {
                    result(id, err("não foi possível descobrir os serviços (código $status)"))
                    teardown(this@Dev, null)
                    return
                }
                ready = true
                result(id, JSONObject().put("id", device.address).put("name", try { device.name ?: "" } catch (_: Exception) { "" }).put("mtu", mtu))
            }

            @Deprecated("Deprecated in Java")
            override fun onCharacteristicRead(g: BluetoothGatt, ch: BluetoothGattCharacteristic, status: Int) {
                done("read", if (status == BluetoothGatt.GATT_SUCCESS) JSONObject().put("data", b64(ch.value)) else err("a leitura falhou (código $status)"))
            }

            @Deprecated("Deprecated in Java")
            override fun onCharacteristicWrite(g: BluetoothGatt, ch: BluetoothGattCharacteristic, status: Int) {
                done("write", if (status == BluetoothGatt.GATT_SUCCESS) JSONObject().put("ok", true) else err("a escrita falhou (código $status)"))
            }

            override fun onDescriptorWrite(g: BluetoothGatt, d: BluetoothGattDescriptor, status: Int) {
                done("sub", if (status == BluetoothGatt.GATT_SUCCESS) JSONObject().put("ok", true) else err("não foi possível mudar a subscrição (código $status)"))
            }

            override fun onReadRemoteRssi(g: BluetoothGatt, rssi: Int, status: Int) {
                done("rssi", if (status == BluetoothGatt.GATT_SUCCESS) JSONObject().put("rssi", rssi) else err("não foi possível ler o RSSI (código $status)"))
            }

            @Deprecated("Deprecated in Java")
            override fun onCharacteristicChanged(g: BluetoothGatt, ch: BluetoothGattCharacteristic) {
                emit(did, JSONObject().put("kind", "notify").put("service", ch.service.uuid.toString()).put("char", ch.uuid.toString()).put("data", b64(ch.value)))
            }
        }

        private fun done(kind: String, res: JSONObject) {
            val op = cur
            if (op != null && op.kind == kind) completeOp(this, op, res)
        }
    }

    private fun discover(g: BluetoothGatt) {
        val d = synchronized(devs) { devs.values.firstOrNull { it.gatt === g } } ?: return
        synchronized(d) {
            if (d.discovering || d.closed) return
            d.discovering = true
        }
        if (!g.discoverServices()) {
            val id = d.connectId
            d.connectId = null
            if (id != null) result(id, err("não foi possível descobrir os serviços"))
            teardown(d, null)
        }
    }

    private fun connect(callId: String, o: JSONObject) {
        val did = o.getString("did")
        val address = o.getString("address").uppercase()
        if (!BluetoothAdapter.checkBluetoothAddress(address)) throw IllegalArgumentException("endereço Bluetooth inválido")
        synchronized(devs) { if (devs.size >= maxDevices) throw IllegalStateException("demasiados aparelhos ligados (máx. $maxDevices)") }
        stopScan(null)   // procurar e ligar ao mesmo tempo falha em muitos telemóveis
        val device = adapter()!!.getRemoteDevice(address)
        val d = Dev(did, device)
        d.connectId = callId
        synchronized(devs) { devs[did] = d }
        d.connectTimer = timer.schedule(Runnable {
            val id = d.connectId
            if (id != null) {
                d.connectId = null
                result(id, err("tempo esgotado a ligar ao aparelho"))
                teardown(d, null)
            }
        }, o.optLong("timeout", 15000).coerceIn(2000, 60000), TimeUnit.MILLISECONDS)
        d.gatt = device.connectGatt(ctx, false, d.cb, BluetoothDevice.TRANSPORT_LE)
    }

    private fun teardown(d: Dev, message: String?) {
        val wasReady: Boolean
        val pendingOps = ArrayList<Op>()
        synchronized(d) {
            if (d.closed) return
            d.closed = true
            wasReady = d.ready
            d.cur?.let { pendingOps.add(it) }
            pendingOps.addAll(d.queue)
            d.queue.clear()
            d.cur = null
        }
        d.curTimer?.cancel(false)
        d.connectTimer?.cancel(false)
        synchronized(devs) { devs.remove(d.did) }
        try { d.gatt?.close() } catch (_: Exception) {}
        val cid = d.connectId
        d.connectId = null
        if (cid != null) result(cid, err(message ?: "a ligação falhou"))
        for (op in pendingOps) result(op.callId, err(message ?: "o aparelho está desligado"))
        if (wasReady) emit(d.did, JSONObject().put("kind", "disconnected").put("message", message ?: ""))
    }

    // ───────────────────────── fila de operações ─────────────────────────

    private fun enqueue(d: Dev, callId: String, kind: String, start: (BluetoothGatt) -> Boolean) {
        synchronized(d) {
            if (d.closed) { result(callId, err("o aparelho está desligado")); return }
            d.queue.addLast(Op(callId, kind, start))
        }
        pump(d)
    }

    private fun pump(d: Dev) {
        val op: Op
        synchronized(d) {
            if (d.cur != null || d.closed) return
            op = d.queue.removeFirstOrNull() ?: return
            d.cur = op
            d.curTimer = timer.schedule(Runnable { completeOp(d, op, err("o aparelho não respondeu a tempo")) }, 10, TimeUnit.SECONDS)
        }
        try {
            if (!op.start(d.gatt!!)) completeOp(d, op, err("o sistema recusou a operação"))
        } catch (e: Exception) {
            completeOp(d, op, err(e.message ?: e.toString()))
        }
    }

    private fun completeOp(d: Dev, op: Op, res: JSONObject) {
        synchronized(d) {
            if (d.cur !== op) return
            d.cur = null
            d.curTimer?.cancel(false)
        }
        result(op.callId, res)
        pump(d)
    }

    // ───────────────────────── operações sobre um aparelho ─────────────────────────

    private fun props(p: Int): JSONArray {
        val a = JSONArray()
        if (p and BluetoothGattCharacteristic.PROPERTY_BROADCAST != 0) a.put("broadcast")
        if (p and BluetoothGattCharacteristic.PROPERTY_READ != 0) a.put("read")
        if (p and BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE != 0) a.put("writeNoResponse")
        if (p and BluetoothGattCharacteristic.PROPERTY_WRITE != 0) a.put("write")
        if (p and BluetoothGattCharacteristic.PROPERTY_NOTIFY != 0) a.put("notify")
        if (p and BluetoothGattCharacteristic.PROPERTY_INDICATE != 0) a.put("indicate")
        if (p and BluetoothGattCharacteristic.PROPERTY_SIGNED_WRITE != 0) a.put("signedWrite")
        return a
    }

    private fun findChar(g: BluetoothGatt, o: JSONObject): BluetoothGattCharacteristic {
        val s = g.getService(UUID.fromString(o.getString("service"))) ?: throw IllegalArgumentException("serviço não encontrado")
        return s.getCharacteristic(UUID.fromString(o.getString("char"))) ?: throw IllegalArgumentException("característica não encontrada")
    }

    private fun deviceOp(callId: String, op: String, o: JSONObject) {
        val d = synchronized(devs) { devs[o.getString("did")] } ?: throw IllegalStateException("o aparelho não está ligado")
        val g = d.gatt ?: throw IllegalStateException("o aparelho não está ligado")
        when (op) {
            "services" -> {
                val arr = JSONArray()
                for (s in g.services) {
                    val cs = JSONArray()
                    for (c in s.characteristics) cs.put(JSONObject().put("uuid", c.uuid.toString()).put("properties", props(c.properties)))
                    arr.put(JSONObject().put("uuid", s.uuid.toString()).put("primary", s.type == android.bluetooth.BluetoothGattService.SERVICE_TYPE_PRIMARY).put("characteristics", cs))
                }
                result(callId, JSONObject().put("services", arr))
            }
            "read" -> {
                val c = findChar(g, o)
                if (c.properties and BluetoothGattCharacteristic.PROPERTY_READ == 0) throw IllegalArgumentException("esta característica não pode ser lida")
                enqueue(d, callId, "read") { it.readCharacteristic(c) }
            }
            "write" -> {
                val c = findChar(g, o)
                val bytes = Base64.decode(o.optString("data"), Base64.DEFAULT)
                val response = o.optBoolean("response", true)
                val needed = if (response) BluetoothGattCharacteristic.PROPERTY_WRITE else BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE
                if (c.properties and needed == 0) throw IllegalArgumentException(if (response) "esta característica não aceita escrita com resposta (usa {response:false})" else "esta característica não aceita escrita sem resposta")
                if (bytes.size > d.mtu - 3) throw IllegalArgumentException("os dados (${bytes.size} bytes) não cabem num pacote: máx. ${d.mtu - 3} bytes (MTU ${d.mtu})")
                enqueue(d, callId, "write") {
                    c.writeType = if (response) BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT else BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE
                    c.value = bytes
                    it.writeCharacteristic(c)
                }
            }
            "subscribe", "unsubscribe" -> {
                val c = findChar(g, o)
                val on = op == "subscribe"
                val p = c.properties
                if (on && p and (BluetoothGattCharacteristic.PROPERTY_NOTIFY or BluetoothGattCharacteristic.PROPERTY_INDICATE) == 0)
                    throw IllegalArgumentException("esta característica não envia notificações")
                enqueue(d, callId, "sub") {
                    if (!it.setCharacteristicNotification(c, on)) return@enqueue false
                    val desc = c.getDescriptor(cccd)
                    if (desc == null) {
                        // sem descritor 2902 não há nada a escrever: a subscrição local basta
                        val me = d.cur
                        timer.execute { if (me != null) completeOp(d, me, JSONObject().put("ok", true)) }
                        return@enqueue true
                    }
                    desc.value = when {
                        !on -> BluetoothGattDescriptor.DISABLE_NOTIFICATION_VALUE
                        p and BluetoothGattCharacteristic.PROPERTY_NOTIFY != 0 -> BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
                        else -> BluetoothGattDescriptor.ENABLE_INDICATION_VALUE
                    }
                    it.writeDescriptor(desc)
                }
            }
            "rssi" -> enqueue(d, callId, "rssi") { it.readRemoteRssi() }
            "disconnect" -> {
                result(callId, JSONObject().put("ok", true))
                // o resultado final chega por onConnectionStateChange; se nunca chegar, fecha-se à força
                g.disconnect()
                timer.schedule(Runnable { teardown(d, null) }, 3, TimeUnit.SECONDS)
            }
            else -> throw IllegalArgumentException("operação Bluetooth desconhecida: $op")
        }
    }
}
