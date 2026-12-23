package io.github.kleenpulse.raven

import android.app.Application
import android.app.DownloadManager
import android.app.Notification
import android.app.NotificationManager
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInfo
import android.net.Uri
import android.os.BadParcelableException
import android.view.View
import android.view.ViewGroup
import android.webkit.NoNetwork
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.widget.Button
import android.widget.EditText
import androidx.appcompat.app.AlertDialog
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.work.WorkManager
import androidx.work.testing.WorkManagerTestInitHelper
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONArray
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ActivityController
import org.robolectric.shadows.ShadowDialog
import org.robolectric.shadows.ShadowLooper
import org.robolectric.shadows.ShadowWebView
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

@CapacitorPlugin(name = "Stranger")
class Stranger : Plugin() {
    companion object {
        @Volatile
        var called = 0
    }

    @PluginMethod
    fun touch(call: PluginCall) {
        called += 1
    }
}

class UnreadableShare : Intent(Intent.ACTION_SEND) {
    override fun getStringArrayExtra(name: String?): Array<String>? = throw BadParcelableException("com.example.Strange")
}

@RunWith(RobolectricTestRunner::class)
class ShellTest {
    private val home = "https://raven-mail.vercel.app"
    private val account = "AAAAAAAAAAAAAAAAAAAAAA"
    private val app: Application get() = RuntimeEnvironment.getApplication()
    private val raven = FakeRaven()
    private var controller: ActivityController<MainActivity>? = null

    @Before
    fun setUp() {
        WorkManagerTestInitHelper.initializeTestWorkManager(app)
        webView("140.0.7339.51")
        Stranger.called = 0
    }

    @After
    fun tearDown() {
        controller?.close()
        raven.close()
        AppState.visible = false
    }

    private fun webView(version: String) {
        val info = PackageInfo()
        info.packageName = "com.google.android.webview"
        info.versionName = version
        ShadowWebView.setCurrentWebViewPackage(info)
    }

    private fun start(intent: Intent = Intent(Intent.ACTION_MAIN), welcomed: Boolean = true, guest: Class<out Plugin>? = null): MainActivity {
        if (welcomed) Store.setWelcomed(app)
        controller?.close()
        val next = Robolectric.buildActivity(MainActivity::class.java, intent.setClass(app, MainActivity::class.java))
        controller = next
        if (guest != null) next.get().registerPlugin(guest)
        return next.setup().get()
    }

    private fun link(url: String) = Intent(Intent.ACTION_VIEW, Uri.parse(url))

    private val MainActivity.page: WebView get() = getBridge().webView
    private val MainActivity.loaded: String get() = shadowOf(page).lastLoadedUrl.orEmpty()
    private val MainActivity.client get() = shadowOf(page).webViewClient
    private fun MainActivity.button(id: Int): Button = findViewById(id)
    private fun MainActivity.shows(id: Int): Boolean = findViewById<View>(id).visibility == View.VISIBLE
    private val MainActivity.covered: Boolean get() = shows(R.id.cover_root)

    private fun MainActivity.commit(url: String = home + Links.START_PATH) {
        client.onPageCommitVisible(page, url)
        ShadowLooper.idleMainLooper(400, TimeUnit.MILLISECONDS)
    }

    private fun MainActivity.call(plugin: String, method: String, options: JSObject = JSObject()) {
        val message = JSObject().put("callbackId", "9").put("pluginId", plugin).put("methodName", method).put("options", options)
        getBridge().getCallInterceptor("message")!!.intercept(message)
    }

    private fun MainActivity.answered(text: String) = until("the page hears $text") {
        shadowOf(page).lastEvaluatedJavascript.orEmpty().contains(text)
    }

    private fun until(what: String, done: () -> Boolean) {
        repeat(500) {
            ShadowLooper.idleMainLooper()
            if (done()) return
            Thread.sleep(10)
        }
        fail("Waited 5 s until $what")
    }

    private fun request(url: String, main: Boolean = true) = object : WebResourceRequest {
        override fun getUrl(): Uri = Uri.parse(url)
        override fun isForMainFrame() = main
        override fun isRedirect() = false
        override fun hasGesture() = false
        override fun getMethod() = "GET"
        override fun getRequestHeaders() = emptyMap<String, String>()
    }

    private fun answer(status: Int) = WebResourceResponse("text/html", "utf-8", status, "Answer", emptyMap(), null)

    @Test
    fun theFirstStartContactsNoServer() {
        val activity = start(welcomed = false)
        assertTrue(activity.covered)
        assertEquals("Continue", activity.button(R.id.cover_primary).text.toString())
        assertFalse(activity.loaded.contains("raven-mail"))
        assertTrue(WorkManager.getInstance(app).getWorkInfosForUniqueWork("raven-mail-check").get().isEmpty())
    }

    @Test
    fun continueStartsThePublicServerWithTheSameIntent() {
        val activity = start(link("raven://open/mail?folder=INBOX&uid=41"), welcomed = false)
        activity.button(R.id.cover_primary).performClick()
        assertTrue(Store.welcomed(app))
        assertTrue(activity.isFinishing)
        assertEquals("raven://open/mail?folder=INBOX&uid=41", shadowOf(activity).nextStartedActivity.dataString)
    }

    @Test
    fun continueDoesNotPassOnAShareFromTheRecentsList() {
        val share = Intent(Intent.ACTION_SEND)
            .setType("image/jpeg")
            .putExtra(Intent.EXTRA_STREAM, Uri.parse("content://com.example.photos/1"))
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY)
        val activity = start(share, welcomed = false)
        activity.button(R.id.cover_primary).performClick()
        val next = shadowOf(activity).nextStartedActivity
        assertEquals(Intent.ACTION_MAIN, next.action)
        assertFalse(next.hasExtra(Intent.EXTRA_STREAM))
    }

    @Test
    fun thePageOpensTheServerDialogButCannotPickTheServer() {
        val activity = start()
        activity.commit()
        activity.call(RavenShellPlugin.NAME, "changeServer", JSObject().put("url", "https://evil.example"))
        until("the dialog opens") { ShadowDialog.getLatestDialog() != null }
        activity.call(RavenShellPlugin.NAME, "changeServer")
        activity.call(RavenShellPlugin.NAME, "info")
        activity.answered("\"bridge\":2")
        assertEquals(1, ShadowDialog.getShownDialogs().size)
        assertEquals("", field((ShadowDialog.getLatestDialog() as AlertDialog).window!!.decorView)!!.text.toString())
        assertEquals(home, Store.server(app))
        assertFalse(activity.isFinishing)
    }

    @Test
    fun theLockScreenSwitchAlsoCountsForNoticesAlreadyShown() {
        val activity = start()
        assertTrue(Notices.post(app, Notice("Ada", "Lunch?", "raven:$account:41", "/mail?folder=INBOX&uid=41&acct=$account", account, listOf("41"))))
        val manager = app.getSystemService(NotificationManager::class.java)
        fun shown() = manager.activeNotifications.single()
        assertEquals(Notification.VISIBILITY_PRIVATE, shown().notification.visibility)
        fun watch(hide: Boolean) = activity.call(
            RavenShellPlugin.NAME,
            "watch",
            JSObject().put("enabled", true).put("kinds", JSONArray()).put("accounts", JSONArray(listOf(account))).put("hideOnLock", hide),
        )
        watch(true)
        until("the notice is hidden") { shown().notification.visibility == Notification.VISIBILITY_SECRET }
        assertEquals("raven:$account:41", shown().tag)
        assertEquals("Ada", shown().notification.extras.getString("android.title"))
        assertTrue(Store.watch(app)!!.hideOnLock)
        watch(false)
        until("the notice is back") { shown().notification.visibility == Notification.VISIBILITY_PRIVATE }
    }

    @Test
    fun noticesOfTheOldServerGoWithIt() {
        Store.setServer(app, "https://mail.example.org")
        val activity = start(Intent(MainActivity.SERVER))
        assertTrue(Notices.post(app, Notice("Ada", "Lunch?", "raven:$account:41", "/mail?folder=INBOX&uid=41&acct=$account", account, listOf("41"))))
        val shade = shadowOf(app.getSystemService(NotificationManager::class.java))
        assertEquals(1, shade.size())
        ShadowLooper.idleMainLooper()
        (ShadowDialog.getLatestDialog() as AlertDialog).getButton(AlertDialog.BUTTON_NEUTRAL).performClick()
        until("the app starts again") { activity.isFinishing }
        assertEquals(home, Store.server(app))
        assertEquals(0, shade.size())
    }

    @Test
    fun aNewServerStartsWithoutTheLinkOfTheOldOne() {
        val tap = Intent(Notices.OPEN).putExtra(Notices.PATH, "/mail?folder=INBOX&uid=41&acct=$account")
        val activity = start(tap)
        activity.client.onReceivedError(activity.page, request("$home/overview"), NoNetwork())
        activity.button(R.id.cover_secondary).performClick()
        ShadowLooper.idleMainLooper()
        (ShadowDialog.getLatestDialog() as AlertDialog).getButton(AlertDialog.BUTTON_NEUTRAL).performClick()
        until("the app starts again") { activity.isFinishing }
        val next = shadowOf(activity).nextStartedActivity
        assertEquals(Intent.ACTION_MAIN, next.action)
        assertFalse(next.hasExtra(Notices.PATH))
    }

    @Test
    fun aShareThatCannotBeReadOpensRavenAsUsual() {
        val activity = start()
        activity.commit()
        controller!!.newIntent(UnreadableShare())
        assertFalse(activity.isFinishing)
        assertEquals("$home/overview", activity.loaded)
        assertFalse(activity.covered)
    }

    @Test
    fun theCoverStaysUntilThePageIsThere() {
        val activity = start()
        assertEquals("$home/overview", activity.loaded)
        assertTrue(activity.covered)
        assertTrue(activity.shows(R.id.cover_progress))
        activity.commit()
        assertFalse(activity.covered)
    }

    @Test
    fun aDeadServerShowsRetryAndNotTheBrowsersErrorPage() {
        val activity = start()
        activity.client.onReceivedError(activity.page, request("$home/overview"), NoNetwork())
        activity.commit()
        assertTrue(activity.covered)
        assertEquals("Try again", activity.button(R.id.cover_primary).text.toString())
        assertEquals("Change server", activity.button(R.id.cover_secondary).text.toString())
        activity.page.loadUrl("about:blank")
        activity.button(R.id.cover_primary).performClick()
        assertEquals("$home/overview", activity.loaded)
        assertTrue(activity.shows(R.id.cover_progress))
        activity.commit()
        assertFalse(activity.covered)
    }

    @Test
    fun aBrokenServerCoversThePageButAMissingPageDoesNot() {
        val activity = start()
        activity.commit()
        activity.client.onReceivedHttpError(activity.page, request("$home/x"), answer(404))
        activity.client.onReceivedHttpError(activity.page, request("$home/a.png", main = false), answer(503))
        assertFalse(activity.covered)
        activity.client.onReceivedHttpError(activity.page, request("$home/mail"), answer(503))
        activity.commit("$home/mail")
        assertTrue(activity.covered)
        activity.button(R.id.cover_primary).performClick()
        assertEquals("$home/mail", activity.loaded)
    }

    @Test
    fun aSilentServerDoesNotSpinForever() {
        val activity = start()
        ShadowLooper.idleMainLooper(19, TimeUnit.SECONDS)
        assertTrue(activity.shows(R.id.cover_progress))
        ShadowLooper.idleMainLooper(2, TimeUnit.SECONDS)
        assertFalse(activity.shows(R.id.cover_progress))
        assertEquals("Try again", activity.button(R.id.cover_primary).text.toString())
        activity.commit()
        assertFalse(activity.covered)
    }

    @Test
    fun anOldWebViewAsksForAnUpdate() {
        webView("110.0.5481.65")
        val activity = start()
        assertEquals("Update WebView", activity.button(R.id.cover_primary).text.toString())
        activity.button(R.id.cover_primary).performClick()
        assertEquals("market://details?id=com.google.android.webview", shadowOf(activity).nextStartedActivity.dataString)
    }

    @Test
    fun aTappedNoticeStartsOnItsMessageButNotFromTheRecentsList() {
        val path = "/mail?folder=INBOX&uid=41&acct=$account"
        val tap = Intent(Notices.OPEN).putExtra(Notices.PATH, path)
        assertEquals(home + path, start(Intent(tap)).loaded)
        assertEquals("$home/overview", start(Intent(tap).addFlags(Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY)).loaded)
        assertEquals("$home/overview", start(Intent(Notices.OPEN).putExtra(Notices.PATH, "//evil.example/")).loaded)
    }

    @Test
    fun aNoticeTappedWhileRavenIsOpenGoesThroughThePage() {
        val path = "/mail?folder=INBOX&uid=41&acct=$account"
        val activity = start()
        activity.commit()
        activity.call(RavenShellPlugin.NAME, "addListener", JSObject().put("eventName", RavenShellPlugin.OPEN_EVENT))
        val plugin = activity.getBridge().getPlugin(RavenShellPlugin.NAME).instance as RavenShellPlugin
        until("the page listens") { plugin.canOpen() }
        controller!!.newIntent(Intent(Notices.OPEN).putExtra(Notices.PATH, path))
        activity.answered("uid=41")
        assertEquals("$home/overview", activity.loaded)
    }

    @Test
    fun aMailLinkWaitsForThePageAndNeverBecomesAnAddress() {
        val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:"))
            .putExtra(Intent.EXTRA_EMAIL, arrayOf("ada@example.com"))
            .putExtra(Intent.EXTRA_SUBJECT, "Lunch?")
        val activity = start(intent)
        assertEquals("$home/overview", activity.loaded)
        activity.commit()
        activity.call(RavenShellPlugin.NAME, "addListener", JSObject().put("eventName", RavenShellPlugin.OPEN_EVENT))
        activity.answered("to=ada%40example.com&subject=Lunch%3F")
    }

    @Test
    fun sharedPhotosWaitForThePageToAskForThem() {
        val photos = Robolectric.setupContentProvider(FakePhotos::class.java, "com.example.photos")
        val one = photos.add("1", FakePhotos.Photo("Fjord.jpg", "image/jpeg", "sea".toByteArray()))
        val two = photos.add("2", FakePhotos.Photo("clip.mp4", "video/mp4", ByteArray(1), size = Shared.MAX_BYTES + 1))
        val intent = Intent(Intent.ACTION_SEND_MULTIPLE)
            .setType("*/*")
            .putExtra(Intent.EXTRA_SUBJECT, "Trip")
            .putParcelableArrayListExtra(Intent.EXTRA_STREAM, arrayListOf(one, two))
        val activity = start(intent)
        assertEquals("$home/overview", activity.loaded)
        activity.commit()
        activity.call(RavenShellPlugin.NAME, "addListener", JSObject().put("eventName", RavenShellPlugin.OPEN_EVENT))
        activity.answered("mailto:?subject=Trip")
        val ids = Regex("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}").findAll(shadowOf(activity.page).lastEvaluatedJavascript).map { it.value }.toList()
        assertEquals(2, ids.size)
        assertEquals(0, photos.opened)
        activity.call(RavenShellPlugin.NAME, "shared", JSObject().put("id", ids[0]).put("index", 0))
        activity.answered("\"name\":\"Fjord.jpg\",\"type\":\"image\\/jpeg\",\"last\":true,\"data\":\"c2Vh\"")
        activity.call(RavenShellPlugin.NAME, "shared", JSObject().put("id", ids[1]).put("index", 0))
        activity.answered("too_big")
        assertTrue(shadowOf(activity.page).lastEvaluatedJavascript.contains("clip.mp4"))
        activity.call(RavenShellPlugin.NAME, "shared", JSObject().put("id", ids[0]).put("index", 0))
        activity.answered("couldn't read that file")
    }

    @Test
    fun thePageReachesTheShellAndNoOtherPlugin() {
        val activity = start(guest = Stranger::class.java)
        val bridge = activity.getBridge()
        activity.call("Stranger", "touch")
        activity.call(RavenShellPlugin.NAME, "info")
        activity.answered("\"bridge\":2")
        assertEquals(0, Stranger.called)
        bridge.callPluginMethod("Stranger", "touch", PluginCall(null, "Stranger", PluginCall.CALLBACK_ID_DANGLING, "touch", JSObject()))
        until("the control call lands") { Stranger.called == 1 }
    }

    @Test
    fun linksInThePageStayOrLeaveAsTheyShould() {
        val activity = start()
        fun taken(url: String) = activity.client.shouldOverrideUrlLoading(activity.page, request(url))
        assertFalse(taken("$home/settings"))
        assertTrue(taken("https://example.com/a?b=1"))
        assertEquals("https://example.com/a?b=1", shadowOf(app).nextStartedActivity.dataString)
        assertTrue(taken("intent://scan/#Intent;scheme=zxing;end"))
        assertTrue(taken("file:///sdcard/a.html"))
        assertEquals(null, shadowOf(app).nextStartedActivity)
    }

    @Test
    fun aLinkInsideAMailOpensOutsideWhenThePageAsks() {
        val activity = start()
        for (link in listOf("http://example.com/a|b", "$home/legal", "tel:+4712345678")) {
            activity.call(RavenShellPlugin.NAME, "openOutside", JSObject().put("url", link))
            until("$link opens") { shadowOf(app).peekNextStartedActivity() != null }
            assertEquals(link, shadowOf(app).nextStartedActivity.dataString)
        }
        activity.call(RavenShellPlugin.NAME, "openOutside", JSObject().put("url", "file:///sdcard/a.html"))
        activity.answered("can't open that link")
        assertEquals(null, shadowOf(app).nextStartedActivity)
    }

    private fun field(view: View): EditText? {
        if (view is EditText) return view
        if (view !is ViewGroup) return null
        return (0 until view.childCount).firstNotNullOfOrNull { field(view.getChildAt(it)) }
    }

    @Test
    fun anotherServerIsTakenOnlyWhenItAnswersLikeRaven() {
        app.applicationInfo.flags = app.applicationInfo.flags or ApplicationInfo.FLAG_DEBUGGABLE
        val activity = start(Intent(MainActivity.SERVER))
        ShadowLooper.idleMainLooper()
        val dialog = ShadowDialog.getLatestDialog() as AlertDialog
        val save = dialog.getButton(AlertDialog.BUTTON_POSITIVE)
        val field = field(dialog.window!!.decorView)!!

        raven.answer = { FakeRaven.Answer(200, "<html>hello</html>") }
        field.setText(raven.url)
        save.performClick()
        until("the server is refused") { save.isEnabled && field.error != null }
        assertEquals(home, Store.server(app))

        raven.answer = { FakeRaven.SIGNED_OUT }
        save.performClick()
        until("the server is taken") { activity.isFinishing }
        assertEquals(raven.url, Store.server(app))
        assertEquals(Intent.ACTION_MAIN, shadowOf(activity).nextStartedActivity.action)
    }

    @Test
    fun cancelAlsoStopsACheckThatIsStillRunning() {
        app.applicationInfo.flags = app.applicationInfo.flags or ApplicationInfo.FLAG_DEBUGGABLE
        val activity = start(Intent(MainActivity.SERVER))
        ShadowLooper.idleMainLooper()
        val dialog = ShadowDialog.getLatestDialog() as AlertDialog
        val save = dialog.getButton(AlertDialog.BUTTON_POSITIVE)
        val late = CountDownLatch(1)
        raven.answer = {
            late.await(5, TimeUnit.SECONDS)
            FakeRaven.SIGNED_OUT
        }
        field(dialog.window!!.decorView)!!.setText(raven.url)
        save.performClick()
        until("the server is asked") { raven.asks.size == 1 }
        dialog.getButton(AlertDialog.BUTTON_NEGATIVE).performClick()
        until("the dialog closes") { !dialog.isShowing }
        late.countDown()
        until("the late answer is in") { save.isEnabled }
        assertEquals(home, Store.server(app))
        assertFalse(activity.isFinishing)
    }

    @Test
    fun thePageKnowsTheEdgesFromTheStartAndOldWebViewsStayInsideThem() {
        val bars = WindowInsetsCompat.Type.systemBars()
        val insets = WindowInsetsCompat.Builder().setInsets(bars, Insets.of(0, 80, 0, 60)).build()
        fun paddings(version: String): Pair<Int, Int> {
            webView(version)
            val decor = start().window.decorView
            ViewCompat.dispatchApplyWindowInsets(decor, insets)
            return decor.paddingTop to decor.paddingBottom
        }
        assertEquals(0 to 0, paddings("140.0.7339.51"))
        assertEquals(80 to 60, paddings("139.0.7258.143"))
    }

    @Test
    fun aDownloadComesOnlyFromTheServerItself() {
        val activity = start()
        val listener = shadowOf(activity.page).downloadListener
        val downloads = shadowOf(app.getSystemService(DownloadManager::class.java))
        listener.onDownloadStart("https://evil.example/a.pdf", "", null, "application/pdf", 4)
        listener.onDownloadStart("blob:$home/1", "", null, "application/pdf", 4)
        assertEquals(0, downloads.requestCount)
        val disposition = "attachment; filename=\"r_sum_.pdf\"; filename*=UTF-8''r%C3%A9sum%C3%A9.pdf"
        listener.onDownloadStart("$home/api/mail/attachment?uid=41&part=2", "", disposition, "application/pdf", 4)
        assertEquals(1, downloads.requestCount)
        assertEquals("résumé.pdf", shadowOf(downloads.getRequest(0)).title.toString())
    }
}
