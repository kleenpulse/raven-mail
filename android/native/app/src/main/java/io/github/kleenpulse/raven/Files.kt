package io.github.kleenpulse.raven

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.webkit.MimeTypeMap
import androidx.annotation.RequiresApi
import androidx.core.content.FileProvider
import java.io.File
import java.io.IOException
import java.io.OutputStream

class FilePart(
    val id: String,
    val index: Int,
    val last: Boolean,
    val open: Boolean,
    val name: String,
    val type: String,
    val bytes: ByteArray,
)

object Files {
    const val DOWNLOADS = "downloads"
    const val APP_FOLDER = "app"
    const val OPENED = "opened"
    private const val OPEN_DIR = "open"
    private const val KEEP_MS = 24L * 60 * 60 * 1000

    private class Draft(val uri: Uri, val file: File?, val type: String, val out: OutputStream) {
        var next = 0
    }

    private val drafts = HashMap<String, Draft>()

    @Synchronized
    fun add(context: Context, part: FilePart): String? {
        val draft = drafts[part.id] ?: start(context, part)
        try {
            if (draft.next != part.index) throw IOException("A part of the file is missing.")
            draft.out.write(part.bytes)
            draft.next += 1
            return if (part.last) finish(context, part, draft) else null
        } catch (e: Exception) {
            drop(context, part.id)
            throw e
        }
    }

    @Synchronized
    fun dropAll(context: Context) {
        for (id in drafts.keys.toList()) drop(context, id)
    }

    fun sweep(context: Context) {
        val old = System.currentTimeMillis() - KEEP_MS
        val files = File(context.cacheDir, OPEN_DIR).listFiles() ?: return
        for (file in files) if (file.lastModified() < old) file.deleteRecursively()
    }

    private fun start(context: Context, part: FilePart): Draft {
        val draft = when {
            part.open -> cached(context, part)
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q -> download(context, part)
            else -> appFolder(context, part)
        }
        drafts[part.id] = draft
        return draft
    }

    private fun cached(context: Context, part: FilePart): Draft {
        val folder = File(File(context.cacheDir, OPEN_DIR), part.id)
        folder.mkdirs()
        val file = File(folder, part.name)
        val uri = FileProvider.getUriForFile(context, context.packageName + ".fileprovider", file)
        return Draft(uri, file, part.type, file.outputStream())
    }

    @RequiresApi(Build.VERSION_CODES.Q)
    private fun download(context: Context, part: FilePart): Draft {
        val type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(part.name.substringAfterLast('.', "").lowercase()) ?: part.type
        val values = ContentValues()
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, part.name)
        values.put(MediaStore.MediaColumns.MIME_TYPE, type)
        values.put(MediaStore.MediaColumns.IS_PENDING, 1)
        val resolver = context.contentResolver
        val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: throw IOException("Downloads isn't available.")
        val out = resolver.openOutputStream(uri) ?: throw IOException("Downloads isn't available.")
        return Draft(uri, null, type, out)
    }

    private fun appFolder(context: Context, part: FilePart): Draft {
        val folder = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: throw IOException("The phone's storage isn't available.")
        val dot = part.name.lastIndexOf('.').takeIf { it > 0 } ?: part.name.length
        var file = File(folder, part.name)
        var copy = 1
        while (file.exists()) file = File(folder, part.name.substring(0, dot) + " (" + copy++ + ")" + part.name.substring(dot))
        return Draft(Uri.fromFile(file), file, part.type, file.outputStream())
    }

    private fun finish(context: Context, part: FilePart, draft: Draft): String {
        draft.out.close()
        val where = when {
            part.open -> view(context, draft)
            draft.file != null -> APP_FOLDER
            else -> publish(context, draft)
        }
        drafts.remove(part.id)
        return where
    }

    private fun view(context: Context, draft: Draft): String {
        val intent = Intent(Intent.ACTION_VIEW)
            .setDataAndType(draft.uri, draft.type)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(intent)
        return OPENED
    }

    private fun publish(context: Context, draft: Draft): String {
        val values = ContentValues()
        values.put(MediaStore.MediaColumns.IS_PENDING, 0)
        context.contentResolver.update(draft.uri, values, null, null)
        return DOWNLOADS
    }

    private fun drop(context: Context, id: String) {
        val draft = drafts.remove(id) ?: return
        try {
            draft.out.close()
        } catch (e: IOException) {
            draft.next = -1
        }
        if (draft.file != null) draft.file.delete() else context.contentResolver.delete(draft.uri, null, null)
    }
}
