package io.github.kleenpulse.raven

import android.net.Uri
import java.net.URI
import java.net.URLDecoder

enum class Route { STAY, COMPOSE, OUTSIDE, BLOCK }

sealed interface Target {
    data class Page(val path: String) : Target
    data class Compose(val link: String, val files: List<Uri> = emptyList()) : Target
}

object Links {
    const val PUBLIC_SERVER = "https://raven-mail.vercel.app"
    const val START_PATH = "/overview"
    const val MAX_LINK = 16_384
    const val MAX_SERVER = 300

    private val OPEN_PARAMS: Map<String, Set<String>> = mapOf(
        "/mail" to setOf("folder", "uid", "mid", "compose", "acct", "q"),
        "/overview" to setOf("acct"),
        "/people" to setOf("a", "acct"),
    )

    private val RAVEN_PAGES: Map<String, Set<String>> = mapOf(
        "/mail" to setOf("folder", "uid", "mid"),
        "/overview" to emptySet(),
    )

    private val RAVEN_LINK = Regex("^raven://open(/[^?#]*)(\\?[^#]*)?$", RegexOption.IGNORE_CASE)
    private val WEB = Regex("^https?://[^/?#\\\\]+", RegexOption.IGNORE_CASE)
    private val HOST = Regex("^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$")
    private const val UNRESERVED = "-_.!~*'()"
    private const val HEX = "0123456789ABCDEF"

    fun encodeComponent(value: String): String {
        val out = StringBuilder(value.length)
        for (byte in value.toByteArray(Charsets.UTF_8)) {
            val code = byte.toInt() and 0xff
            val char = code.toChar()
            if (char in 'a'..'z' || char in 'A'..'Z' || char in '0'..'9' || char in UNRESERVED) {
                out.append(char)
            } else {
                out.append('%').append(HEX[code shr 4]).append(HEX[code and 0x0f])
            }
        }
        return out.toString()
    }

    private fun queryKeys(query: String): List<String>? {
        if (query.isEmpty()) return emptyList()
        return try {
            query.split('&').filter { it.isNotEmpty() }.map { URLDecoder.decode(it.substringBefore('='), "UTF-8") }
        } catch (e: IllegalArgumentException) {
            null
        }
    }

    fun openPath(path: String): String? {
        if (!path.startsWith("/") || path.startsWith("//") || path.contains('\\') || path.contains('#')) return null
        if (path.any { it < ' ' || it == '\u007f' }) return null
        val allowed = OPEN_PARAMS[path.substringBefore('?')] ?: return null
        val keys = queryKeys(path.substringAfter('?', "")) ?: return null
        if (keys.any { it !in allowed } || keys.toSet().size != keys.size) return null
        return path
    }

    private fun ravenPath(link: String): String? {
        if (link.length > MAX_LINK) return null
        val match = RAVEN_LINK.find(link) ?: return null
        val raw = match.groupValues[1]
        val page = if (raw.length > 1) raw.removeSuffix("/") else raw
        val allowed = RAVEN_PAGES[page] ?: return null
        val query = match.groupValues[2]
        val keys = queryKeys(query.removePrefix("?")) ?: return null
        if (keys.any { it !in allowed }) return null
        return openPath(page + query)
    }

    fun isMailto(link: String): Boolean = link.startsWith("mailto:", ignoreCase = true)

    fun target(link: String): Target? {
        if (isMailto(link)) return Target.Compose(link)
        val path = ravenPath(link) ?: return null
        return Target.Page(path)
    }

    fun composeLink(
        link: String?,
        to: List<String> = emptyList(),
        cc: List<String> = emptyList(),
        bcc: List<String> = emptyList(),
        subject: String? = null,
        text: String? = null,
    ): String {
        val base = link ?: "mailto:"
        val query = base.substringAfter('?', "")
        val given = queryKeys(query).orEmpty().map { it.lowercase() }.toMutableSet()
        if (base.substringAfter(':').substringBefore('?').isNotBlank()) given.add("to")
        val extras = listOf(
            "to" to to.joinToString(", "),
            "cc" to cc.joinToString(", "),
            "bcc" to bcc.joinToString(", "),
            "subject" to subject.orEmpty(),
            "body" to text.orEmpty(),
        ).filter { (key, value) -> value.isNotBlank() && key !in given }
        if (extras.isEmpty()) return base
        val joint = if (!base.contains('?')) "?" else if (query.isEmpty()) "" else "&"
        return base + joint + extras.joinToString("&") { (key, value) -> key + "=" + encodeComponent(value) }
    }

    fun serverUrl(input: String, allowHttp: Boolean = false): String? {
        val raw = input.trim()
        if (raw.isEmpty() || raw.length > MAX_SERVER) return null
        val uri = try {
            URI(if (raw.contains("://")) raw else "https://$raw")
        } catch (e: Exception) {
            return null
        }
        val scheme = uri.scheme?.lowercase() ?: return null
        if (scheme != "https" && !(allowHttp && scheme == "http")) return null
        val host = uri.host?.lowercase() ?: return null
        if (uri.userInfo != null || !HOST.matches(host)) return null
        val port = if (uri.port == -1) "" else ":${uri.port}"
        return "$scheme://$host$port"
    }

    private fun origin(url: String): String? {
        val uri = try {
            URI(WEB.find(url)?.value ?: return null)
        } catch (e: Exception) {
            return null
        }
        val scheme = uri.scheme.lowercase()
        val host = uri.host?.lowercase() ?: return null
        val port = if (uri.port != -1) uri.port else if (scheme == "https") 443 else 80
        return "$scheme://$host:$port"
    }

    fun sameServer(server: String, url: String): Boolean {
        val mine = origin(server) ?: return false
        return mine == origin(url)
    }

    fun canLeave(url: String): Boolean = url.length <= MAX_LINK && route("", url) == Route.OUTSIDE

    fun route(server: String, url: String): Route {
        return when (url.substringBefore(':', "").lowercase()) {
            "mailto" -> Route.COMPOSE
            "http", "https" -> if (sameServer(server, url)) Route.STAY else if (WEB.containsMatchIn(url)) Route.OUTSIDE else Route.BLOCK
            "tel", "sms", "geo" -> Route.OUTSIDE
            "about", "blob", "data" -> Route.STAY
            else -> Route.BLOCK
        }
    }
}
