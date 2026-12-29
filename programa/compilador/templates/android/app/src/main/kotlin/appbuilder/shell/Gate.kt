package appbuilder.shell

import android.webkit.JavascriptInterface
import org.json.JSONArray
import org.json.JSONObject
import java.lang.reflect.InvocationTargetException
import java.security.MessageDigest

/**
 * Porta da ponte nativa. O Android põe os objetos de addJavascriptInterface em TODAS as iframes, também nas de fora.
 * Por isso só esta classe é exposta, e cada chamada traz uma chave nova em cada arranque. A chave só entra nas
 * páginas da origem da app (MainActivity.installBridge); uma iframe de outra origem não a consegue ler.
 * Os métodos que se podem chamar são os que têm @JavascriptInterface em [target].
 */
class Gate(private val key: String, private val target: Any) {

    private val methods = target.javaClass.methods
        .filter { it.isAnnotationPresent(JavascriptInterface::class.java) }.associateBy { it.name }

    @JavascriptInterface
    fun call(k: String, name: String, args: Array<String>): String? {
        if (!MessageDigest.isEqual(k.toByteArray(), key.toByteArray()))
            throw SecurityException("AppBridge: só a página da própria app pode usar a ponte nativa")
        val m = methods[name] ?: throw NoSuchMethodException(name)
        val types = m.parameterTypes
        require(args.size == types.size) { "$name: número de argumentos errado" }
        val values = Array<Any?>(args.size) { i ->
            when (types[i]) {
                java.lang.Double.TYPE -> args[i].toDouble()
                java.lang.Integer.TYPE -> args[i].toDouble().toInt()
                java.lang.Boolean.TYPE -> args[i].toBoolean()
                else -> args[i]
            }
        }
        return try { m.invoke(target, *values) as? String } catch (e: InvocationTargetException) { throw e.targetException }
    }

    /** JavaScript que cria window.[jsName], com os mesmos métodos de sempre, por cima de window.[rawName]. */
    fun script(rawName: String, jsName: String): String =
        "(function(K,M){var o={};M.forEach(function(n){o[n]=function(){" +
            "var r=window.$rawName.call(K,n,Array.prototype.map.call(arguments,String));return r===null?undefined:r}});" +
            "window.$jsName=o})(${JSONObject.quote(key)},${JSONArray(methods.keys.sorted())});"
}
