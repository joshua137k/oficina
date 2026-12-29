package appbuilder.shell

import android.app.Activity
import android.webkit.JavascriptInterface
import android.webkit.WebView
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import org.json.JSONObject

/**
 * window.NativeScanner: lê um código QR com o leitor do Google Play Services (não pede permissão de câmara).
 * Chega ao JavaScript através da Gate, como o NativeAndroid.
 * Só entra na app com "sync" em permissions; o MainActivity carrega-o por nome.
 */
class SyncScanner(private val activity: Activity, private val web: WebView) {
    @JavascriptInterface
    fun scan(id: String) {
        activity.runOnUiThread {
            val options = GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build()
            GmsBarcodeScanning.getClient(activity, options).startScan()
                .addOnSuccessListener { done(id, it.rawValue ?: "", "") }
                .addOnCanceledListener { done(id, "", "") }
                .addOnFailureListener { done(id, "", it.message ?: "o leitor de códigos não está disponível") }
        }
    }

    private fun done(id: String, value: String, error: String) {
        web.evaluateJavascript(MainActivity.onlyInApp("window.__abScan&&window.__abScan(${JSONObject.quote(id)},${JSONObject.quote(value)},${JSONObject.quote(error)})"), null)
    }
}
