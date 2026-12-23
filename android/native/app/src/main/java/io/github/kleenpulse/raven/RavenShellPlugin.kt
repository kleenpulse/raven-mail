package io.github.kleenpulse.raven

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import java.util.Base64
import kotlin.concurrent.thread
import org.json.JSONArray

@CapacitorPlugin(
    name = RavenShellPlugin.NAME,
    permissions = [Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = RavenShellPlugin.NOTICES)],
)
class RavenShellPlugin : Plugin() {
    companion object {
        const val NAME = "RavenShell"
        const val NOTICES = "notices"
        const val OPEN_EVENT = "open"
    }

    private val incoming by lazy { Shared(context.applicationContext) }

    private fun noticesState(): String {
        if (Notices.allowed(context)) return "granted"
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return "denied"
        return when (getPermissionState(NOTICES)) {
            PermissionState.PROMPT, PermissionState.PROMPT_WITH_RATIONALE -> "prompt"
            else -> "denied"
        }
    }

    private fun answerNotices(call: PluginCall) {
        val state = noticesState()
        if (state == "granted") Notices.ensureChannel(context)
        call.resolve(JSObject().put("notices", state))
    }

    @PluginMethod
    fun info(call: PluginCall) {
        call.resolve(JSObject().put("bridge", Wire.BRIDGE).put("version", Shell.version(context)).put("notices", noticesState()))
    }

    @PluginMethod
    fun askNotices(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || noticesState() != "prompt") {
            answerNotices(call)
            return
        }
        requestPermissionForAlias(NOTICES, call, "noticesAnswered")
    }

    @PermissionCallback
    fun noticesAnswered(call: PluginCall) {
        answerNotices(call)
    }

    @PluginMethod
    fun showNotice(call: PluginCall) {
        val notice = Wire.notice(call.data)
        if (notice == null) {
            call.reject("That notice isn't well formed.")
            return
        }
        Notices.post(context, notice)
        call.resolve()
    }

    @PluginMethod
    fun read(call: PluginCall) {
        val account = Wire.account(call.getString("account"))
        val uids = Wire.uids(call.data.optJSONArray("uids"))
        if (account == null || uids == null) {
            call.reject("That isn't a list of messages.")
            return
        }
        Notices.read(context, account, uids)
        call.resolve()
    }

    @PluginMethod
    fun watch(call: PluginCall) {
        val watch = Wire.watch(call.data)
        if (watch == null) {
            call.reject("That isn't a list of mailboxes.")
            return
        }
        Store.setWatch(context, watch)
        Notices.applyLock(context, watch.hideOnLock)
        MailCheck.sync(context)
        call.resolve()
    }

    @PluginMethod
    fun seen(call: PluginCall) {
        val account = Wire.account(call.getString("account"))
        val uid = Wire.uid(call.getString("uid"))
        if (account == null || uid == null) {
            call.reject("That isn't a message.")
            return
        }
        Store.setMark(context, account, uid)
        call.resolve()
    }

    @PluginMethod
    fun openOutside(call: PluginCall) {
        val url = call.getString("url").orEmpty()
        if (!Links.canLeave(url) || !outside(Uri.parse(url))) {
            call.reject("Raven can't open that link.")
            return
        }
        call.resolve()
    }

    @PluginMethod
    fun file(call: PluginCall) {
        val part = Wire.part(call.data)
        if (part == null) {
            call.reject("That isn't a file.", "bad_file")
            return
        }
        try {
            call.resolve(JSObject().put("where", Files.add(context, part)))
        } catch (e: ActivityNotFoundException) {
            call.reject("No app on this phone opens that kind of file.", "no_app")
        } catch (e: Exception) {
            call.reject("The phone couldn't save that file.", "failed")
        }
    }

    @PluginMethod
    fun shared(call: PluginCall) {
        val id = call.getString("id").orEmpty()
        val index = call.getInt("index") ?: -1
        thread {
            try {
                val part = incoming.read(id, index)
                val data = Base64.getEncoder().encodeToString(part.bytes)
                call.resolve(JSObject().put("name", part.name).put("type", part.type).put("last", part.last).put("data", data))
            } catch (e: TooBigException) {
                call.reject("That file is too big to add.", "too_big", JSObject().put("name", e.name))
            } catch (e: Exception) {
                call.reject("Raven couldn't read that file.", "failed")
            }
        }
    }

    @PluginMethod
    fun theme(call: PluginCall) {
        val color = Wire.color(call.getString("color"))
        val dark = call.getBoolean("dark")
        val shell = activity as? MainActivity
        if (color == null || dark == null || shell == null) {
            call.reject("That isn't a theme.")
            return
        }
        shell.runOnUiThread { shell.applyTheme(dark, Color.parseColor(color)) }
        call.resolve()
    }

    @PluginMethod
    fun changeServer(call: PluginCall) {
        val shell = activity as? MainActivity
        if (shell == null) {
            call.reject("Raven isn't open.")
            return
        }
        shell.runOnUiThread { shell.askServer() }
        call.resolve()
    }

    fun canOpen(): Boolean = hasListeners(OPEN_EVENT)

    fun openPage(path: String) {
        notifyListeners(OPEN_EVENT, JSObject().put("path", path), true)
    }

    fun openCompose(link: String, files: List<Uri>) {
        notifyListeners(OPEN_EVENT, JSObject().put("compose", link).put("files", JSONArray(incoming.hold(files))), true)
    }

    override fun handleOnDestroy() {
        Files.dropAll(context)
        incoming.dropAll()
    }

    private fun outside(url: Uri): Boolean {
        return try {
            context.startActivity(Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            true
        } catch (e: ActivityNotFoundException) {
            false
        }
    }

    override fun shouldOverrideLoad(url: Uri): Boolean? {
        val text = url.toString()
        return when (Links.route(Store.server(context), text)) {
            Route.STAY -> null
            Route.COMPOSE -> {
                (activity as? MainActivity)?.open(Target.Compose(text))
                true
            }
            Route.OUTSIDE -> {
                outside(url)
                true
            }
            Route.BLOCK -> true
        }
    }
}
