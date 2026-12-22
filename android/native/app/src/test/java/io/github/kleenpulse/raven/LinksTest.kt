package io.github.kleenpulse.raven

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LinksTest {
    private val server = "https://raven-mail.vercel.app"

    @Test
    fun encodesLikeEncodeUriComponent() {
        assertEquals("a%20b%26c%3Dd%2F%3F%23", Links.encodeComponent("a b&c=d/?#"))
        assertEquals("-_.!~*'()", Links.encodeComponent("-_.!~*'()"))
        assertEquals("%C3%A9%F0%9F%98%80", Links.encodeComponent("é😀"))
    }

    private fun page(path: String): Target = Target.Page(path)

    @Test
    fun aMailtoLinkOpensCompose() {
        assertEquals(Target.Compose("mailto:ada@example.com?subject=Hi"), Links.target("mailto:ada@example.com?subject=Hi"))
        assertEquals(Target.Compose("MAILTO:ada@example.com"), Links.target("MAILTO:ada@example.com"))
    }

    @Test
    fun whatAnotherAppAddsFillsOnlyTheGaps() {
        assertEquals("mailto:ada@example.com?subject=Hi", Links.composeLink("mailto:ada@example.com?subject=Hi"))
        assertEquals(
            "mailto:?to=ada%40example.com%2C%20bo%40example.com&cc=cy%40example.com&subject=Hi%20there&body=a%26b",
            Links.composeLink("mailto:", listOf("ada@example.com", "bo@example.com"), listOf("cy@example.com"), emptyList(), "Hi there", "a&b"),
        )
        assertEquals(
            "mailto:ada@example.com?Subject=Kept&body=New",
            Links.composeLink("mailto:ada@example.com?Subject=Kept", listOf("other@example.com"), subject = "Dropped", text = "New"),
        )
        assertEquals("mailto:ada@example.com?subject=Hi", Links.composeLink("mailto:ada@example.com?", subject = "Hi"))
        assertEquals("mailto:?subject=Title&body=https%3A%2F%2Fexample.com%2F", Links.composeLink(null, subject = "Title", text = "https://example.com/"))
        assertEquals("mailto:", Links.composeLink(null, subject = " ", text = ""))
    }

    @Test
    fun aRavenLinkOpensOnlyKnownPagesAndKeys() {
        assertEquals(page("/mail?folder=INBOX&uid=41"), Links.target("raven://open/mail?folder=INBOX&uid=41"))
        assertEquals(page("/mail?mid=%3Cid%40example.com%3E"), Links.target("raven://open/mail/?mid=%3Cid%40example.com%3E"))
        assertEquals(page("/overview"), Links.target("raven://open/overview"))
        assertNull(Links.target("raven://open/settings"))
        assertNull(Links.target("raven://open/mail?compose=mailto%3Ax"))
        assertNull(Links.target("raven://open/overview?acct=x"))
        assertNull(Links.target("raven://evil/mail"))
        assertNull(Links.target("https://example.com/"))
        assertNull(Links.target("raven://open/mail?mid=" + "a".repeat(Links.MAX_LINK)))
    }

    @Test
    fun anOpenPathStaysInsideTheApp() {
        assertEquals("/mail?folder=INBOX&uid=41&acct=AAAAAAAAAAAAAAAAAAAAAA", Links.openPath("/mail?folder=INBOX&uid=41&acct=AAAAAAAAAAAAAAAAAAAAAA"))
        assertEquals("/people?a=ada%40example.com", Links.openPath("/people?a=ada%40example.com"))
        for (bad in listOf("mail", "//evil.example/mail", "/\\evil.example", "/mail#x", "/mail\n", "/login", "/mail/../login", "/mail?uid=1&uid=2", "/mail?next=x", "/overview?uid=1")) {
            assertNull(bad, Links.openPath(bad))
        }
    }

    @Test
    fun aServerAddressMustBeHttps() {
        assertEquals("https://mail.example.com", Links.serverUrl("  mail.example.com  "))
        assertEquals("https://mail.example.com:8443", Links.serverUrl("https://Mail.Example.com:8443/some/page?x=1"))
        assertNull(Links.serverUrl("http://mail.example.com"))
        assertEquals("http://10.0.2.2:3000", Links.serverUrl("http://10.0.2.2:3000", allowHttp = true))
        for (bad in listOf("", "ftp://mail.example.com", "https://user:pw@mail.example.com", "https://", "javascript:alert(1)", "https://exa mple.com")) {
            assertNull(bad, Links.serverUrl(bad))
        }
    }

    @Test
    fun aMailMaySendTheUserToTheWebOrThePhoneAndNowhereElse() {
        for (link in listOf("https://example.com/a?b=1", "http://example.com", "$server/legal", "tel:+4712345678", "geo:59.9,10.7")) {
            assertTrue(link, Links.canLeave(link))
        }
        for (link in listOf("", "javascript:alert(1)", "intent://x#Intent;end", "file:///sdcard/a", "content://media/1", "data:text/html,a", "mailto:ada@example.com", "https:///a", "blob:$server/1")) {
            assertFalse(link, Links.canLeave(link))
        }
        assertFalse(Links.canLeave("https://example.com/" + "a".repeat(Links.MAX_LINK)))
    }

    @Test
    fun onlyTheServerLoadsInsideTheApp() {
        assertEquals(Route.STAY, Links.route(server, "https://raven-mail.vercel.app/mail?uid=4"))
        assertEquals(Route.STAY, Links.route(server, "https://RAVEN-MAIL.vercel.app:443/"))
        assertEquals(Route.OUTSIDE, Links.route(server, "http://raven-mail.vercel.app/"))
        assertEquals(Route.OUTSIDE, Links.route(server, "https://raven-mail.vercel.app.evil.example/"))
        assertEquals(Route.OUTSIDE, Links.route(server, "https://example.com/"))
        assertEquals(Route.OUTSIDE, Links.route(server, "https://example.com/a?utm={x}|{y}^z#top"))
        assertEquals(Route.OUTSIDE, Links.route(server, "https://click_track.example.com/x"))
        assertEquals(Route.OUTSIDE, Links.route(server, "https://raven-mail.vercel.app@evil.example/"))
        assertEquals(Route.STAY, Links.route(server, "https://raven-mail.vercel.app/mail?q=a|b"))
        assertEquals(Route.BLOCK, Links.route(server, "https:///nowhere"))
        assertEquals(Route.COMPOSE, Links.route(server, "mailto:ada@example.com"))
        assertEquals(Route.OUTSIDE, Links.route(server, "tel:+123"))
        assertEquals(Route.BLOCK, Links.route(server, "intent://scan/#Intent;scheme=zxing;end"))
        assertEquals(Route.BLOCK, Links.route(server, "file:///sdcard/x"))
        assertEquals(Route.BLOCK, Links.route(server, "javascript:alert(1)"))
        assertEquals(Route.BLOCK, Links.route(server, "content://x/y"))
        assertTrue(Links.sameServer(server, "https://raven-mail.vercel.app/x"))
        assertFalse(Links.sameServer(server, "https://raven-mail.vercel.app:8443/x"))
    }
}
