package appbuilder.shell

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import java.io.File

/**
 * Serve, só para leitura, os ficheiros da pasta privada da app (AppBridge.fs) a outras apps:
 * AppBridge.openFile e AppBridge.share({ files }). O acesso a cada ficheiro é dado pelo sistema,
 * a cada pedido (FLAG_GRANT_READ_URI_PERMISSION). Um caminho fora da pasta é recusado.
 */
class FilesProvider : ContentProvider() {
    override fun onCreate() = true

    private fun fileFor(uri: Uri): File {
        val root = File(context!!.filesDir, "ab_files").canonicalFile
        val f = File(root, (uri.path ?: "").trimStart('/')).canonicalFile
        require(f.path.startsWith(root.path + File.separator) && f.isFile) { "caminho inválido" }
        return f
    }

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
        if (mode != "r") throw SecurityException("só leitura")
        return ParcelFileDescriptor.open(fileFor(uri), ParcelFileDescriptor.MODE_READ_ONLY)
    }

    override fun query(uri: Uri, projection: Array<out String>?, selection: String?, selectionArgs: Array<out String>?, sortOrder: String?): Cursor {
        val f = fileFor(uri)
        val cols = projection ?: arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
        val row = cols.map { if (it == OpenableColumns.DISPLAY_NAME) f.name else if (it == OpenableColumns.SIZE) f.length() else null }
        return MatrixCursor(cols).also { it.addRow(row.toTypedArray()) }
    }

    override fun getType(uri: Uri): String =
        MimeTypeMap.getSingleton().getMimeTypeFromExtension((uri.lastPathSegment ?: "").substringAfterLast('.', "").lowercase()) ?: "application/octet-stream"

    override fun insert(uri: Uri, values: ContentValues?): Uri? = throw UnsupportedOperationException()
    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?) = throw UnsupportedOperationException()
    override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?) = throw UnsupportedOperationException()
}
