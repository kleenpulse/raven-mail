package io.github.kleenpulse.raven

import java.util.Base64
import org.json.JSONArray
import org.json.JSONObject

data class Watch(val enabled: Boolean, val minutes: Int, val kinds: List<String>, val accounts: List<String>, val hideOnLock: Boolean = false)

data class Notice(
    val title: String,
    val body: String,
    val tag: String,
    val path: String,
    val account: String,
    val uids: List<String>,
)

data class Arrivals(val watermark: String?, val notice: Notice?)

object Wire {
    const val BRIDGE = 2
    const val MIN_MINUTES = 15
    const val MAX_MINUTES = 24 * 60
    const val MAX_MAILBOXES = 5
    const val MAX_KINDS = 12
    const val MAX_ITEMS = 50
    const val MAX_TITLE = 200
    const val MAX_BODY = 600
    const val MAX_PART = 2_000_000
    const val MAX_NAME_BYTES = 200
    const val ANY_TYPE = "application/octet-stream"

    private val ACCOUNT = Regex("^[A-Za-z0-9_-]{22}$")
    private val UID = Regex("^[1-9]\\d{0,9}$")
    private val KIND = Regex("^[a-z][a-z_-]{0,29}$")
    private val COLOR = Regex("^#[0-9a-fA-F]{6}$")
    private val FILE_ID = Regex("^[0-9a-f-]{36}$")
    private val FILE_TYPE = Regex("^[a-z0-9][a-z0-9.+-]*/[a-z0-9][a-z0-9.+-]*$")
    private const val NOT_IN_NAMES = "/\\:*?\"<>|"

    fun account(value: String?): String? = value?.takeIf { ACCOUNT.matches(it) }

    fun uid(value: String?): String? = value?.takeIf { UID.matches(it) && it.toLong() <= 0xffff_ffffL }

    fun color(value: String?): String? = value?.takeIf { COLOR.matches(it) }

    private fun strings(array: JSONArray?, max: Int): List<String>? {
        if (array == null || array.length() > max) return null
        return (0 until array.length()).map { array.opt(it) as? String ?: return null }
    }

    fun uids(array: JSONArray?): List<String>? {
        val list = strings(array, MAX_ITEMS) ?: return null
        if (list.isEmpty() || list.any { uid(it) == null }) return null
        return list
    }

    fun notice(json: JSONObject?): Notice? {
        if (json == null) return null
        val title = json.opt("title") as? String ?: return null
        val body = json.opt("body") as? String ?: return null
        val account = account(json.opt("account") as? String) ?: return null
        val uids = uids(json.optJSONArray("uids")) ?: return null
        val tag = json.opt("tag") as? String ?: return null
        if (tag != "raven:$account:${uids.first()}") return null
        val path = Links.openPath(json.opt("path") as? String ?: return null) ?: return null
        return Notice(title.take(MAX_TITLE), body.take(MAX_BODY), tag, path, account, uids)
    }

    fun watch(json: JSONObject?): Watch? {
        if (json == null) return null
        val kinds = strings(json.optJSONArray("kinds"), MAX_KINDS) ?: return null
        if (kinds.any { !KIND.matches(it) }) return null
        val accounts = strings(json.optJSONArray("accounts"), MAX_MAILBOXES) ?: return null
        if (accounts.any { account(it) == null }) return null
        val minutes = json.optInt("minutes", MIN_MINUTES).coerceIn(MIN_MINUTES, MAX_MINUTES)
        return Watch(json.optBoolean("enabled", false), minutes, kinds, accounts, json.optBoolean("hideOnLock", false))
    }

    fun watchJson(watch: Watch): JSONObject = JSONObject()
        .put("enabled", watch.enabled)
        .put("minutes", watch.minutes)
        .put("kinds", JSONArray(watch.kinds))
        .put("accounts", JSONArray(watch.accounts))
        .put("hideOnLock", watch.hideOnLock)

    fun arrivals(body: String): Arrivals? {
        val json = try {
            JSONObject(body)
        } catch (e: Exception) {
            return null
        }
        if (!json.optBoolean("ok", false)) return null
        val data = json.optJSONObject("data") ?: return null
        val watermark = if (data.isNull("watermark")) null else uid(data.opt("watermark") as? String) ?: return null
        val raw = data.optJSONObject("notice")
        if (raw == null) return Arrivals(watermark, null)
        val notice = notice(raw) ?: return null
        return Arrivals(watermark, notice)
    }

    fun isRaven(body: String): Boolean {
        val json = try {
            JSONObject(body)
        } catch (e: Exception) {
            return false
        }
        return json.opt("ok") == false && json.opt("code") == "unauthorized"
    }

    fun fileName(raw: String?): String {
        val clean = raw.orEmpty()
            .map { if (it < ' ' || it == '\u007f' || it in NOT_IN_NAMES) '_' else it }
            .joinToString("")
            .trim()
            .trimStart('.')
        if (clean.isEmpty()) return "file"
        val dot = clean.lastIndexOf('.')
        val tail = if (dot > 0 && clean.length - dot <= 12) clean.substring(dot) else ""
        var stem = clean.removeSuffix(tail)
        while (stem.isNotEmpty() && (stem + tail).toByteArray(Charsets.UTF_8).size > MAX_NAME_BYTES) {
            stem = stem.dropLast(if (stem.last().isLowSurrogate()) 2 else 1)
        }
        return stem + tail
    }

    fun fileType(raw: String?): String {
        val type = raw.orEmpty().substringBefore(';').trim().lowercase()
        return if (FILE_TYPE.matches(type)) type else ANY_TYPE
    }

    fun part(json: JSONObject?): FilePart? {
        if (json == null) return null
        val id = (json.opt("id") as? String)?.takeIf { FILE_ID.matches(it) } ?: return null
        val index = json.optInt("index", -1)
        val data = json.opt("data") as? String ?: return null
        if (index < 0 || data.length > MAX_PART) return null
        val bytes = try {
            Base64.getDecoder().decode(data)
        } catch (e: IllegalArgumentException) {
            return null
        }
        return FilePart(
            id,
            index,
            json.optBoolean("last", false),
            json.optBoolean("open", false),
            fileName(json.opt("name") as? String),
            fileType(json.opt("type") as? String),
            bytes,
        )
    }

    fun checkUrl(server: String, since: String?, named: Boolean, kinds: List<String>): String {
        val query = mutableListOf("named=" + if (named) "1" else "0", "kinds=" + kinds.joinToString(",") { Links.encodeComponent(it) })
        if (since != null) query.add(0, "since=$since")
        return "$server/api/mail/arrivals?" + query.joinToString("&")
    }
}
