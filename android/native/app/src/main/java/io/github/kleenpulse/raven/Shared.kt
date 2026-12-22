package io.github.kleenpulse.raven

import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import androidx.core.content.IntentCompat
import java.io.FileNotFoundException
import java.io.IOException
import java.io.InputStream
import java.util.Collections
import java.util.UUID

class SharedPart(val name: String, val type: String, val last: Boolean, val bytes: ByteArray)

class TooBigException(val name: String) : IOException("That file is too big to add.")

class Shared(private val context: Context) {
    companion object {
        const val MAX_FILES = 20
        const val MAX_BYTES = 64L * 1024 * 1024
        const val PART_BYTES = 768 * 1024

        fun uris(context: Context, intent: Intent): List<Uri> {
            val sent: List<Any?> = if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
                IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java).orEmpty()
            } else {
                listOf(IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java))
            }
            val own = context.packageName + ".fileprovider"
            return sent.filterIsInstance<Uri>()
                .filter { it.scheme == ContentResolver.SCHEME_CONTENT && it.authority?.substringAfterLast('@') != own }
                .distinct()
                .take(MAX_FILES)
        }
    }

    private class Held(val uri: Uri) {
        var name = ""
        var type = Wire.ANY_TYPE
        var size = 0L
        var input: InputStream? = null
        var next = 0
        var sent = 0L
    }

    private val held = Collections.synchronizedMap(LinkedHashMap<String, Held>())

    fun hold(uris: List<Uri>): List<String> = uris.map { uri ->
        val id = UUID.randomUUID().toString()
        held[id] = Held(uri)
        id
    }

    fun read(id: String, index: Int): SharedPart {
        val file = held[id] ?: throw FileNotFoundException("That file is gone.")
        synchronized(file) {
            try {
                if (index != file.next) throw IOException("A part of the file is missing.")
                val bytes = fill(file.input ?: open(file))
                file.next += 1
                file.sent += bytes.size
                if (file.sent > MAX_BYTES) throw TooBigException(file.name)
                val last = bytes.size < PART_BYTES
                if (last) drop(id)
                return SharedPart(file.name, file.type, last, bytes)
            } catch (e: Exception) {
                drop(id)
                throw e
            }
        }
    }

    fun dropAll() {
        for (id in synchronized(held) { held.keys.toList() }) drop(id)
    }

    private fun drop(id: String) {
        val file = held.remove(id) ?: return
        try {
            file.input?.close()
        } catch (e: IOException) {
            file.input = null
        }
    }

    private fun open(file: Held): InputStream {
        describe(file)
        if (file.size > MAX_BYTES) throw TooBigException(file.name)
        val input = context.contentResolver.openInputStream(file.uri) ?: throw FileNotFoundException("That file is gone.")
        file.input = input
        return input
    }

    private fun label(file: Held): String? {
        val columns = arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
        val rows = try {
            context.contentResolver.query(file.uri, columns, null, null, null)
        } catch (e: RuntimeException) {
            null
        }
        return rows?.use { row ->
            if (!row.moveToFirst()) return@use null
            val nameAt = row.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            val sizeAt = row.getColumnIndex(OpenableColumns.SIZE)
            if (sizeAt >= 0) file.size = row.getLong(sizeAt)
            if (nameAt >= 0) row.getString(nameAt) else null
        }
    }

    private fun describe(file: Held) {
        val types = MimeTypeMap.getSingleton()
        val clean = Wire.fileName(label(file) ?: file.uri.lastPathSegment)
        val ending = clean.substringAfterLast('.', "").lowercase()
        file.type = Wire.fileType(context.contentResolver.getType(file.uri) ?: types.getMimeTypeFromExtension(ending))
        val missing = if (ending.isEmpty()) types.getExtensionFromMimeType(file.type) else null
        file.name = if (missing == null) clean else "$clean.$missing"
    }

    private fun fill(input: InputStream): ByteArray {
        val buffer = ByteArray(PART_BYTES)
        var size = 0
        while (size < buffer.size) {
            val read = input.read(buffer, size, buffer.size - size)
            if (read < 0) break
            size += read
        }
        return buffer.copyOf(size)
    }
}
