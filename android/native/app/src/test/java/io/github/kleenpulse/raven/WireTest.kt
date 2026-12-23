package io.github.kleenpulse.raven

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WireTest {
    private val account = "AAAAAAAAAAAAAAAAAAAAAA"

    private fun notice(): JSONObject = JSONObject()
        .put("title", "Ada")
        .put("body", "Lunch on Friday?\nme@example.com")
        .put("tag", "raven:$account:41")
        .put("path", "/mail?folder=INBOX&uid=41&acct=$account")
        .put("account", account)
        .put("uids", JSONArray(listOf("41")))

    @Test
    fun aWellFormedNoticeIsTaken() {
        val parsed = Wire.notice(notice())
        assertNotNull(parsed)
        assertEquals("Ada", parsed!!.title)
        assertEquals(listOf("41"), parsed.uids)
    }

    @Test
    fun aNoticeMustMatchItsMailboxAndStayInTheApp() {
        assertNull(Wire.notice(notice().put("tag", "raven:$account:42")))
        assertNull(Wire.notice(notice().put("account", "short")))
        assertNull(Wire.notice(notice().put("path", "https://evil.example/")))
        assertNull(Wire.notice(notice().put("path", "/login")))
        assertNull(Wire.notice(notice().put("uids", JSONArray())))
        assertNull(Wire.notice(notice().put("uids", JSONArray(listOf("0")))))
        assertNull(Wire.notice(notice().put("uids", JSONArray(listOf("4294967296")))))
        assertNull(Wire.notice(notice().put("title", 4)))
        assertNull(Wire.notice(null))
    }

    @Test
    fun longWordsAreCut() {
        val parsed = Wire.notice(notice().put("title", "x".repeat(900)).put("body", "y".repeat(900)))!!
        assertEquals(Wire.MAX_TITLE, parsed.title.length)
        assertEquals(Wire.MAX_BODY, parsed.body.length)
    }

    @Test
    fun theWatchListSurvivesARoundTrip() {
        val json = JSONObject()
            .put("enabled", true)
            .put("minutes", 5)
            .put("kinds", JSONArray(listOf("important", "updates")))
            .put("accounts", JSONArray(listOf(account)))
        val watch = Wire.watch(json)!!
        assertEquals(Wire.MIN_MINUTES, watch.minutes)
        assertEquals(listOf(account), watch.accounts)
        assertFalse(watch.hideOnLock)
        assertEquals(watch, Wire.watch(Wire.watchJson(watch)))
        val hidden = Wire.watch(json.put("hideOnLock", true))!!
        assertTrue(hidden.hideOnLock)
        assertEquals(hidden, Wire.watch(Wire.watchJson(hidden)))
    }

    @Test
    fun aBadWatchListIsRefused() {
        val base = { JSONObject().put("enabled", true).put("kinds", JSONArray()).put("accounts", JSONArray()) }
        assertNotNull(Wire.watch(base()))
        assertNull(Wire.watch(base().put("kinds", JSONArray(listOf("Bad Kind")))))
        assertNull(Wire.watch(base().put("accounts", JSONArray(listOf("nope")))))
        assertNull(Wire.watch(base().put("accounts", JSONArray(List(Wire.MAX_MAILBOXES + 1) { account }))))
        assertNull(Wire.watch(JSONObject()))
    }

    @Test
    fun theServersAnswerIsReadStrictly() {
        val ok = JSONObject().put("ok", true).put("data", JSONObject().put("watermark", "41").put("notice", notice()))
        val arrivals = Wire.arrivals(ok.toString())!!
        assertEquals("41", arrivals.watermark)
        assertEquals("raven:$account:41", arrivals.notice!!.tag)

        val quiet = JSONObject().put("ok", true).put("data", JSONObject().put("watermark", JSONObject.NULL).put("notice", JSONObject.NULL))
        assertEquals(Arrivals(null, null), Wire.arrivals(quiet.toString()))

        assertNull(Wire.arrivals("<html>"))
        assertNull(Wire.arrivals(JSONObject().put("ok", false).toString()))
        assertNull(Wire.arrivals(JSONObject().put("ok", true).put("data", JSONObject().put("watermark", "abc")).toString()))
        assertNull(Wire.arrivals(ok.put("data", JSONObject().put("watermark", "41").put("notice", notice().put("path", "//evil"))).toString()))
    }

    @Test
    fun aRavenServerIsKnownByItsSignedOutAnswer() {
        assertTrue(Wire.isRaven("{\"ok\":false,\"error\":\"Not signed in.\",\"code\":\"unauthorized\"}"))
        for (other in listOf("", "<html>", "{}", "{\"ok\":true}", "{\"ok\":false}", "{\"error\":\"unauthorized\"}")) assertFalse(other, Wire.isRaven(other))
    }

    @Test
    fun aFileNameCannotLeaveItsFolderOrGrowTooLong() {
        assertEquals("report.pdf", Wire.fileName("report.pdf"))
        assertEquals("_.._etc_passwd", Wire.fileName("/../etc/passwd"))
        assertEquals("a_b_c.txt", Wire.fileName(" a:b\nc.txt "))
        assertEquals("bashrc", Wire.fileName("..bashrc"))
        assertEquals("file", Wire.fileName(null))
        assertEquals("file", Wire.fileName(" .. "))
        val long = Wire.fileName("😀".repeat(200) + ".pdf")
        assertTrue(long.endsWith("😀.pdf"))
        assertTrue(long.toByteArray(Charsets.UTF_8).size <= Wire.MAX_NAME_BYTES)
        assertEquals("résumé.docx", Wire.fileName("résumé.docx"))
    }

    @Test
    fun aPartOfAFileIsCheckedBeforeItIsWritten() {
        val id = "0b9b6a52-7c1e-4d0e-9a51-1f1f6a0a7d11"
        val json = {
            JSONObject().put("id", id).put("index", 0).put("last", true).put("open", true)
                .put("name", "notes.txt").put("type", "Text/Plain; charset=utf-8").put("data", "aGk=")
        }
        val part = Wire.part(json())!!
        assertEquals("text/plain", part.type)
        assertEquals("notes.txt", part.name)
        assertTrue(part.last && part.open)
        assertArrayEquals("hi".toByteArray(), part.bytes)
        assertEquals(0, Wire.part(json().put("data", ""))!!.bytes.size)
        assertEquals(Wire.ANY_TYPE, Wire.part(json().put("type", "nonsense"))!!.type)
        assertNull(Wire.part(json().put("id", "../../x")))
        assertNull(Wire.part(json().put("index", -1)))
        assertNull(Wire.part(json().put("data", "not base64!")))
        assertNull(Wire.part(json().put("data", 4)))
        assertNull(Wire.part(json().put("data", "A".repeat(Wire.MAX_PART + 4))))
        assertNull(Wire.part(null))
    }

    @Test
    fun theCheckAsksForWhatThePhoneWatches() {
        assertEquals("https://x.example/api/mail/arrivals?named=0&kinds=", Wire.checkUrl("https://x.example", null, false, emptyList()))
        assertEquals(
            "https://x.example/api/mail/arrivals?since=41&named=1&kinds=important,updates",
            Wire.checkUrl("https://x.example", "41", true, listOf("important", "updates")),
        )
    }
}
