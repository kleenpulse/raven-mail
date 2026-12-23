package io.github.kleenpulse.raven

import android.app.Application
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.webkit.CookieManager
import androidx.work.WorkInfo
import androidx.work.WorkManager
import androidx.work.testing.WorkManagerTestInitHelper
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf

@RunWith(RobolectricTestRunner::class)
class MailCheckTest {
    private val ada = "AAAAAAAAAAAAAAAAAAAAAA"
    private val bea = "BBBBBBBBBBBBBBBBBBBBBB"
    private val app: Application get() = RuntimeEnvironment.getApplication()
    private val manager get() = app.getSystemService(NotificationManager::class.java)
    private val raven = FakeRaven()

    @Before
    fun setUp() {
        WorkManagerTestInitHelper.initializeTestWorkManager(app)
        Store.setServer(app, raven.url)
        CookieManager.getInstance().setCookie(raven.url, "em_acct_$ada=sealed")
    }

    @After
    fun tearDown() {
        raven.close()
        AppState.visible = false
    }

    private fun watch(vararg accounts: String, enabled: Boolean = true, hideOnLock: Boolean = false) {
        Store.setWatch(app, Watch(enabled, 15, listOf("important", "needs_reply"), accounts.toList(), hideOnLock))
        MailCheck.sync(app)
    }

    private fun states() = WorkManager.getInstance(app).getWorkInfosForUniqueWork("raven-mail-check").get().map { it.state }

    private fun news(account: String, uid: String) = """{"ok":true,"data":{"watermark":"$uid","notice":{
        "title":"Ada","body":"Lunch?","tag":"raven:$account:$uid","path":"/mail?folder=INBOX&uid=$uid&acct=$account",
        "account":"$account","uids":["$uid"]}}}"""

    @Test
    fun newMailBecomesOneNoticeAndTheNextCheckStartsAfterIt() {
        raven.answer = { FakeRaven.Answer(200, news(ada, "41"), "Set-Cookie: em_acct_$ada=fresh; Path=/") }
        watch(ada)
        MailCheck.run(app)
        MailCheck.run(app)
        val (first, second) = raven.asks
        assertEquals("/api/mail/arrivals?named=0&kinds=important,needs_reply", first.path)
        assertEquals("em_acct_$ada=sealed", first.headers["cookie"])
        assertEquals(ada, first.headers["x-raven-account"])
        assertEquals("/api/mail/arrivals?since=41&named=0&kinds=important,needs_reply", second.path)
        assertEquals("em_acct_$ada=fresh", second.headers["cookie"])
        assertEquals(1, shadowOf(manager).size())
        assertEquals("Ada", manager.activeNotifications.single().notification.extras.getString("android.title"))
    }

    private fun posted(): Notification = manager.activeNotifications.single().notification

    @Test
    fun theLockScreenNeverGetsTheSenderOrTheSubjectWhenThePhoneHidesThem() {
        raven.answer = { FakeRaven.Answer(200, news(ada, "41")) }
        watch(ada)
        MailCheck.run(app)
        assertEquals(Notification.VISIBILITY_PRIVATE, posted().visibility)
        val extras = posted().publicVersion.extras
        assertEquals("New mail", extras.getString("android.title"))
        assertNull(extras.getCharSequence("android.text"))
    }

    @Test
    fun theSwitchKeepsAClosedAppsNoticeOffTheLockScreen() {
        raven.answer = { FakeRaven.Answer(200, news(ada, "41")) }
        watch(ada, hideOnLock = true)
        MailCheck.run(app)
        assertEquals(Notification.VISIBILITY_SECRET, posted().visibility)
        assertEquals("Ada", posted().extras.getString("android.title"))
    }

    @Test
    fun theScheduledJobRunsTheCheck() {
        raven.answer = { FakeRaven.Answer(200, news(ada, "41")) }
        watch(ada)
        assertEquals(listOf(WorkInfo.State.ENQUEUED), states())
        val job = WorkManager.getInstance(app).getWorkInfosForUniqueWork("raven-mail-check").get().single()
        WorkManagerTestInitHelper.getTestDriver(app)!!.setAllConstraintsMet(job.id)
        assertEquals(1, raven.asks.size)
        assertEquals(1, shadowOf(manager).size())
    }

    @Test
    fun aSignedOutMailboxIsForgottenAndTheJobEndsWithTheLastOne() {
        raven.answer = { if (it.headers["x-raven-account"] == ada) FakeRaven.SIGNED_OUT else FakeRaven.Answer(200, news(bea, "7")) }
        watch(ada, bea)
        MailCheck.run(app)
        assertEquals(listOf(bea), Store.watch(app)?.accounts)
        assertTrue(raven.asks.all { it.path.contains("named=1") })
        assertEquals("7", Store.mark(app, bea))
        raven.answer = { FakeRaven.SIGNED_OUT }
        MailCheck.run(app)
        assertEquals(emptyList<String>(), Store.watch(app)?.accounts)
        assertEquals(listOf(WorkInfo.State.CANCELLED), states())
    }

    @Test
    fun aBrokenServerChangesNothing() {
        watch(ada)
        Store.setMark(app, ada, "40")
        for (bad in listOf(FakeRaven.Answer(503, "down"), FakeRaven.Answer(200, "<html>"), FakeRaven.Answer(200, news(bea, "41")), FakeRaven.Answer(302, "", "Location: ${raven.url}/login"))) {
            raven.answer = { bad }
            MailCheck.run(app)
        }
        assertEquals(4, raven.asks.size)
        assertEquals(0, shadowOf(manager).size())
        assertEquals(listOf(ada), Store.watch(app)?.accounts)
    }

    @Test
    fun nothingIsAskedWhileRavenIsOnScreenOrNoticesAreOff() {
        watch(ada)
        AppState.visible = true
        MailCheck.run(app)
        AppState.visible = false
        manager.createNotificationChannel(NotificationChannel(Notices.CHANNEL, "New mail", NotificationManager.IMPORTANCE_NONE))
        assertFalse(Notices.allowed(app))
        MailCheck.run(app)
        assertEquals(0, raven.asks.size)
    }

    @Test
    fun theJobExistsOnlyWhileThereIsSomethingToWatch() {
        watch(ada)
        assertEquals(listOf(WorkInfo.State.ENQUEUED), states())
        watch(ada, enabled = false)
        assertEquals(listOf(WorkInfo.State.CANCELLED), states())
        watch()
        assertFalse(WorkInfo.State.ENQUEUED in states())
    }

    @Test
    fun aNoticeGoesWhenItsMailIsRead() {
        val notice = Notice("Ada", "Lunch?", "raven:$ada:41", "/mail?folder=INBOX&uid=41&acct=$ada", ada, listOf("41", "40"))
        assertTrue(Notices.post(app, notice))
        assertTrue(Notices.post(app, notice))
        assertEquals(1, shadowOf(manager).size())
        Notices.read(app, bea, listOf("41", "40"))
        Notices.read(app, ada, listOf("41"))
        assertEquals(1, shadowOf(manager).size())
        Notices.read(app, ada, listOf("40"))
        assertEquals(0, shadowOf(manager).size())
    }

    @Test
    fun anotherServerStartsFromNothing() {
        watch(ada)
        Store.setMark(app, ada, "40")
        Store.setServer(app, "https://mail.example.org")
        assertNull(Store.watch(app))
        assertNull(Store.mark(app, ada))
    }
}
