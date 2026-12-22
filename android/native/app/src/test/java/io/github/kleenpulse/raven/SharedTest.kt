package io.github.kleenpulse.raven

import android.app.Application
import android.content.ContentProvider
import android.content.ContentValues
import android.content.Intent
import android.database.MatrixCursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException

class FakePhotos : ContentProvider() {
    class Photo(val name: String?, val type: String?, val bytes: ByteArray, val size: Long = bytes.size.toLong(), val described: Boolean = true)

    val photos = mutableMapOf<String, Photo>()
    var opened = 0

    fun add(id: String, photo: Photo): Uri {
        photos[id] = photo
        return Uri.parse("content://com.example.photos/$id")
    }

    private fun find(uri: Uri) = photos[uri.lastPathSegment] ?: throw FileNotFoundException("No such photo.")

    override fun onCreate() = true

    override fun query(uri: Uri, columns: Array<out String>?, selection: String?, args: Array<out String>?, order: String?): MatrixCursor {
        val photo = find(uri)
        if (!photo.described) throw UnsupportedOperationException()
        return MatrixCursor(arrayOf(OpenableColumns.SIZE, OpenableColumns.DISPLAY_NAME)).apply { addRow(arrayOf<Any?>(photo.size, photo.name)) }
    }

    override fun getType(uri: Uri) = find(uri).type

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
        opened += 1
        val file = File(context!!.cacheDir, "photo-" + uri.lastPathSegment)
        file.writeBytes(find(uri).bytes)
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
    }

    override fun insert(uri: Uri, values: ContentValues?) = null

    override fun update(uri: Uri, values: ContentValues?, selection: String?, args: Array<out String>?) = 0

    override fun delete(uri: Uri, selection: String?, args: Array<out String>?) = 0
}

@RunWith(RobolectricTestRunner::class)
class SharedTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()
    private lateinit var photos: FakePhotos
    private lateinit var shared: Shared

    @Before
    fun setUp() {
        photos = Robolectric.setupContentProvider(FakePhotos::class.java, "com.example.photos")
        shared = Shared(app)
    }

    private fun hold(id: String, photo: FakePhotos.Photo) = shared.hold(listOf(photos.add(id, photo))).single()

    @Test
    fun aSharedPhotoComesInPartsWithItsNameAndType() {
        val bytes = ByteArray(Shared.PART_BYTES + 5) { (it % 251).toByte() }
        val id = hold("1", FakePhotos.Photo("Fjord.jpg", "image/jpeg", bytes))
        val first = shared.read(id, 0)
        assertEquals("Fjord.jpg", first.name)
        assertEquals("image/jpeg", first.type)
        assertFalse(first.last)
        val second = shared.read(id, 1)
        assertTrue(second.last)
        assertArrayEquals(bytes, first.bytes + second.bytes)
        assertThrows(FileNotFoundException::class.java) { shared.read(id, 2) }
        assertEquals(1, photos.opened)
    }

    @Test
    fun aFileThatEndsWithAPartStillEnds() {
        val id = hold("1", FakePhotos.Photo("a.jpg", "image/jpeg", ByteArray(Shared.PART_BYTES)))
        assertFalse(shared.read(id, 0).last)
        val end = shared.read(id, 1)
        assertTrue(end.last)
        assertEquals(0, end.bytes.size)
    }

    @Test
    fun aFileThatIsTooBigIsRefusedBeforeItIsRead() {
        val id = hold("1", FakePhotos.Photo("clip.mp4", "video/mp4", ByteArray(3), size = Shared.MAX_BYTES + 1))
        val refused = assertThrows(TooBigException::class.java) { shared.read(id, 0) }
        assertEquals("clip.mp4", refused.name)
        assertEquals(0, photos.opened)
        assertThrows(FileNotFoundException::class.java) { shared.read(id, 0) }
    }

    @Test
    fun aNameIsMadeSafeAndGetsAnEnding() {
        assertEquals("a_b.jpg", shared.read(hold("1", FakePhotos.Photo("a/b", "image/jpeg", ByteArray(1))), 0).name)
        val plain = shared.read(hold("2", FakePhotos.Photo("notes.jpg", null, ByteArray(1))), 0)
        assertEquals("notes.jpg" to "image/jpeg", plain.name to plain.type)
        val silent = shared.read(hold("77", FakePhotos.Photo(null, "image/jpeg", ByteArray(1), described = false)), 0)
        assertEquals("77.jpg", silent.name)
    }

    @Test
    fun partsMustComeInOrderAndNothingIsLeftOpen() {
        val id = hold("1", FakePhotos.Photo("a.jpg", "image/jpeg", ByteArray(Shared.PART_BYTES + 1)))
        shared.read(id, 0)
        assertThrows(IOException::class.java) { shared.read(id, 2) }
        assertThrows(FileNotFoundException::class.java) { shared.read(id, 1) }
        val other = hold("2", FakePhotos.Photo("b.jpg", "image/jpeg", ByteArray(1)))
        shared.dropAll()
        assertThrows(FileNotFoundException::class.java) { shared.read(other, 0) }
    }

    @Test
    fun anotherAppCannotMakeRavenShareItsOwnFiles() {
        val photo = Uri.parse("content://com.example.photos/1")
        val own = app.packageName + ".fileprovider"
        val sent = arrayListOf(
            Uri.parse("file:///data/data/${app.packageName}/app_webview/Default/Cookies"),
            Uri.parse("content://$own/open/plan.pdf"),
            Uri.parse("content://0@$own/open/plan.pdf"),
            photo,
            photo,
        )
        assertEquals(listOf(photo), Shared.uris(app, Intent(Intent.ACTION_SEND_MULTIPLE).putParcelableArrayListExtra(Intent.EXTRA_STREAM, sent)))
        assertEquals(listOf(photo), Shared.uris(app, Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, photo)))
        assertEquals(emptyList<Uri>(), Shared.uris(app, Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, sent[1])))
        assertEquals(emptyList<Uri>(), Shared.uris(app, Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_TEXT, "Hi")))
        val many = ArrayList((1..30).map { Uri.parse("content://com.example.photos/$it") })
        assertEquals(Shared.MAX_FILES, Shared.uris(app, Intent(Intent.ACTION_SEND_MULTIPLE).putParcelableArrayListExtra(Intent.EXTRA_STREAM, many)).size)
    }
}
