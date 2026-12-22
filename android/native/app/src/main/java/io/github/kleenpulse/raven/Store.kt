package io.github.kleenpulse.raven

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject

object Store {
    private const val FILE = "raven-shell"
    private const val SERVER = "server"
    private const val WELCOMED = "welcomed"
    private const val WATCH = "watch"
    private const val MARK = "mark:"
    private const val SHOWN = "shown"
    private const val MAX_SHOWN = 50

    private fun prefs(context: Context): SharedPreferences =
        context.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE)

    fun server(context: Context): String = prefs(context).getString(SERVER, null) ?: Links.PUBLIC_SERVER

    fun setServer(context: Context, server: String) {
        val prefs = prefs(context)
        val edit = prefs.edit().putString(SERVER, server).remove(WATCH).remove(SHOWN)
        for (key in prefs.all.keys) if (key.startsWith(MARK)) edit.remove(key)
        edit.apply()
    }

    fun welcomed(context: Context): Boolean = prefs(context).getBoolean(WELCOMED, false)

    fun setWelcomed(context: Context) {
        prefs(context).edit().putBoolean(WELCOMED, true).apply()
    }

    fun watch(context: Context): Watch? {
        val raw = prefs(context).getString(WATCH, null) ?: return null
        return try {
            Wire.watch(JSONObject(raw))
        } catch (e: Exception) {
            null
        }
    }

    fun setWatch(context: Context, watch: Watch) {
        val prefs = prefs(context)
        val edit = prefs.edit().putString(WATCH, Wire.watchJson(watch).toString())
        val kept = watch.accounts.map { MARK + it }.toSet()
        for (key in prefs.all.keys) if (key.startsWith(MARK) && key !in kept) edit.remove(key)
        edit.apply()
    }

    fun dropMailbox(context: Context, account: String) {
        val watch = watch(context) ?: return
        setWatch(context, watch.copy(accounts = watch.accounts - account))
    }

    fun mark(context: Context, account: String): String? = prefs(context).getString(MARK + account, null)

    fun setMark(context: Context, account: String, uid: String) {
        prefs(context).edit().putString(MARK + account, uid).apply()
    }

    private fun shown(context: Context): JSONObject {
        val raw = prefs(context).getString(SHOWN, null) ?: return JSONObject()
        return try {
            JSONObject(raw)
        } catch (e: Exception) {
            JSONObject()
        }
    }

    fun noteShown(context: Context, notice: Notice) {
        val all = shown(context)
        all.remove(notice.tag)
        all.put(notice.tag, JSONObject().put("account", notice.account).put("uids", JSONArray(notice.uids)))
        val names = all.keys().asSequence().toList()
        for (old in names.take((names.size - MAX_SHOWN).coerceAtLeast(0))) all.remove(old)
        prefs(context).edit().putString(SHOWN, all.toString()).apply()
    }

    fun takeRead(context: Context, account: String, uids: List<String>): List<String> {
        val all = shown(context)
        val done = mutableListOf<String>()
        for (tag in all.keys().asSequence().toList()) {
            val entry = all.optJSONObject(tag) ?: continue
            if (entry.optString("account") != account) continue
            val left = JSONArray()
            val kept = entry.optJSONArray("uids") ?: JSONArray()
            for (i in 0 until kept.length()) {
                val uid = kept.optString(i)
                if (uid !in uids) left.put(uid)
            }
            if (left.length() == 0) {
                all.remove(tag)
                done.add(tag)
            } else {
                entry.put("uids", left)
            }
        }
        prefs(context).edit().putString(SHOWN, all.toString()).apply()
        return done
    }
}
