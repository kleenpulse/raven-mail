package io.github.kleenpulse.raven

import android.app.Application
import android.content.ContentProvider
import android.content.ContentUris
import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.ParcelFileDescriptor
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import java.io.File
import java.io.IOException

class FakeDownloads : ContentProvider() {
    val rows = mutableMapOf<Long, ContentValues>()

    fun file(id: Long) = File(context!!.filesDir, "download-$id")

    override fun onCreate() = true

    override fun insert(uri: Uri, values: ContentValues?): Uri {
        val id = rows.size + 1L
        rows[id] = ContentValues(values)
        return ContentUris.withAppendedId(uri, id)
    }

    override fun update(uri: Uri, values: ContentValues?, selection: String?, args: Array<out String>?): Int {
        rows.getValue(ContentUris.parseId(uri)).putAll(values)
        return 1
    }

    override fun delete(uri: Uri, selection: String?, args: Array<out String>?): Int {
        rows.remove(ContentUris.parseId(uri))
        return 1
    }

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor =
        ParcelFileDescriptor.open(file(ContentUris.parseId(uri)), ParcelFileDescriptor.parseMode(mode))

    override fun query(uri: Uri, columns: Array<out String>?, selection: String?, args: Array<out String>?, order: String?) = null

    override fun getType(uri: Uri) = null
}

@RunWith(RobolectricTestRunner::class)
class FilesTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()
    private lateinit var downloads: FakeDownloads

    @Before
    fun setUp() {
        downloads = Robolectric.setupContentProvider(FakeDownloads::class.java, "media")
    }

    private fun part(index: Int, text: String, last: Boolean = false, open: Boolean = false) =
        FilePart("0b7f2c1e-0000-4000-8000-000000000000", index, last, open, "plan.pdf", "application/pdf", text.toByteArray())

    @Test
    fun aSavedFileIsWrittenInOrderAndShownWhenItIsWhole() {
        assertNull(Files.add(app, part(0, "Hello ")))
        assertEquals(1, downloads.rows.getValue(1).getAsInteger("is_pending"))
        assertEquals(Files.DOWNLOADS, Files.add(app, part(1, "there", last = true)))
        assertEquals(0, downloads.rows.getValue(1).getAsInteger("is_pending"))
        assertEquals("plan.pdf", downloads.rows.getValue(1).getAsString("_display_name"))
        assertEquals("application/pdf", downloads.rows.getValue(1).getAsString("mime_type"))
        assertEquals("Hello there", downloads.file(1).readText())
    }

    @Test
    fun aMissingPartLeavesNothingBehind() {
        Files.add(app, part(0, "Hello "))
        assertThrows(IOException::class.java) { Files.add(app, part(2, "there", last = true)) }
        assertTrue(downloads.rows.isEmpty())
        assertNull(Files.add(app, part(0, "Again ")))
        Files.dropAll(app)
        assertTrue(downloads.rows.isEmpty())
    }

    @Test
    fun anotherAppCanReadTheFileItIsHanded() {
        assumeTrue("FileProvider only knows paths with /", File.separatorChar == '/')
        Files.add(app, part(0, "Hello ", open = true))
        assertEquals(Files.OPENED, Files.add(app, part(1, "there", last = true, open = true)))
        val sent = shadowOf(app).nextStartedActivity
        assertEquals(Intent.ACTION_VIEW, sent.action)
        assertEquals("application/pdf", sent.type)
        assertEquals(app.packageName + ".fileprovider", sent.data?.authority)
        assertNotEquals(0, sent.flags and Intent.FLAG_GRANT_READ_URI_PERMISSION)
        assertArrayEquals("Hello there".toByteArray(), app.contentResolver.openInputStream(sent.data!!)!!.use { it.readBytes() })
        assertTrue(downloads.rows.isEmpty())
    }

    @Test
    fun oldCopiesAreSweptAndNewOnesStay() {
        val folder = File(app.cacheDir, "open")
        val old = File(folder, "old").apply { mkdirs() }
        val fresh = File(folder, "fresh").apply { mkdirs() }
        File(old, "a.pdf").writeText("a")
        old.setLastModified(System.currentTimeMillis() - 25L * 60 * 60 * 1000)
        Files.sweep(app)
        assertFalse(old.exists())
        assertTrue(fresh.exists())
    }
}
