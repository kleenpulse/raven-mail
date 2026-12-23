package io.github.kleenpulse.raven

import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.DialogInterface
import android.content.Intent
import android.content.res.Configuration
import android.net.Uri
import android.net.http.SslError
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.text.InputType
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AlertDialog
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.core.view.WindowCompat
import androidx.webkit.URLUtilCompat
import androidx.webkit.WebViewCompat
import com.getcapacitor.Bridge
import com.getcapacitor.BridgeActivity
import com.getcapacitor.BridgeWebViewClient
import com.getcapacitor.CapConfig
import org.json.JSONObject
import kotlin.concurrent.thread

class MainActivity : BridgeActivity() {
    companion object {
        const val SERVER = "io.github.kleenpulse.raven.SERVER"
        const val MIN_WEBVIEW = 111
        private const val SLOW_MS = 20_000L
        private const val WEBVIEW_PACKAGE = "com.google.android.webview"
    }

    private lateinit var server: String
    private lateinit var wanted: String
    private var cover: Cover? = null
    private var launch: Intent? = null
    private var shown = false
    private var failed = false
    private var bars: Pair<Boolean, Int>? = null
    private var asking: AlertDialog? = null
    private val main = Handler(Looper.getMainLooper())
    private val tooSlow = Runnable { if (cover?.state == Cover.State.BOOT) cover?.show(Cover.State.OFFLINE) }

    private val back = object : OnBackPressedCallback(false) {
        override fun handleOnBackPressed() {
            failed = false
            bridge?.webView?.goBack()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        val welcomed = Store.welcomed(this)
        val target = if (welcomed && savedInstanceState == null) target(intent) else null
        val start = (target as? Target.Page)?.path ?: Links.START_PATH
        server = Store.server(this)
        wanted = server + start
        launch = intent
        registerPlugin(RavenShellPlugin::class.java)
        val shell = CapConfig.Builder(this)
            .setAppendedUserAgentString("RavenAndroid/" + Shell.version(this))
            .setBackgroundColor(Shell.hex(getColor(R.color.raven_bg)))
            .setLoggingEnabled(Shell.debuggable(this))
            .setResolveServiceWorkerRequests(false)
            .setPluginsConfiguration(JSONObject().put("SystemBars", JSONObject().put("initialViewportFitValueHint", "cover")))
        if (welcomed) shell.setServerUrl(server).setStartPath(start)
        config = shell.create()
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        val bridge = bridge ?: return
        allowOnlyTheShell(bridge)
        bridge.setWebViewClient(Client(bridge))
        bridge.webView.setDownloadListener { url, _, disposition, mime, _ -> download(url, disposition, mime) }
        onBackPressedDispatcher.addCallback(this, back)

        val cover = Cover(this, { useServer(server) }, ::askServer, ::retry, ::updateWebView)
        this.cover = cover
        addContentView(cover.view, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        when {
            webViewMajor() < MIN_WEBVIEW -> {
                bridge.webView.stopLoading()
                cover.show(Cover.State.OLD_WEBVIEW)
            }
            !welcomed -> cover.show(Cover.State.WELCOME)
            else -> boot()
        }
        if (target is Target.Compose) open(target)
        if (savedInstanceState == null && intent?.action == SERVER) askServer()
        MailCheck.sync(this)
        thread { Files.sweep(applicationContext) }
    }

    override fun onStart() {
        super.onStart()
        AppState.visible = true
    }

    override fun onStop() {
        AppState.visible = false
        super.onStop()
        thread { CookieManager.getInstance().flush() }
    }

    override fun onDestroy() {
        main.removeCallbacks(tooSlow)
        super.onDestroy()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (intent === launch) return
        setIntent(intent)
        if (intent.action == SERVER) askServer() else target(intent)?.let(::open)
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        val (dark, color) = bars ?: return
        window.decorView.post { applyTheme(dark, color) }
    }

    private fun target(intent: Intent?): Target? {
        if (intent == null || (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return null
        return try {
            read(intent)
        } catch (e: RuntimeException) {
            null
        }
    }

    private fun read(intent: Intent): Target? = when (intent.action) {
        Notices.OPEN -> intent.getStringExtra(Notices.PATH)?.let(Links::openPath)?.let { Target.Page(it) }
        Intent.ACTION_VIEW, Intent.ACTION_SENDTO -> intent.dataString?.let { if (Links.isMailto(it)) compose(intent, it) else Links.target(it) }
        Intent.ACTION_SEND, Intent.ACTION_SEND_MULTIPLE -> compose(intent, null)
        else -> null
    }

    private fun compose(intent: Intent, link: String?): Target {
        fun people(extra: String): List<String> = intent.getStringArrayExtra(extra)?.filterNotNull().orEmpty()
        return Target.Compose(
            Links.composeLink(
                link,
                people(Intent.EXTRA_EMAIL),
                people(Intent.EXTRA_CC),
                people(Intent.EXTRA_BCC),
                intent.getStringExtra(Intent.EXTRA_SUBJECT),
                intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString(),
            ),
            Shared.uris(this, intent),
        )
    }

    fun open(target: Target) {
        if (!Store.welcomed(this) || cover?.state == Cover.State.OLD_WEBVIEW) return
        val plugin = bridge?.getPlugin(RavenShellPlugin.NAME)?.instance as? RavenShellPlugin ?: return
        when (target) {
            is Target.Compose -> plugin.openCompose(target.link, target.files)
            is Target.Page -> if (shown && plugin.canOpen()) plugin.openPage(target.path) else load(server + target.path)
        }
    }

    fun applyTheme(dark: Boolean, color: Int) {
        bars = dark to color
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        controller.isAppearanceLightStatusBars = !dark
        controller.isAppearanceLightNavigationBars = !dark
        window.decorView.setBackgroundColor(color)
    }

    private fun allowOnlyTheShell(bridge: Bridge) {
        val calls = bridge.getCallInterceptor("message") ?: return
        bridge.registerInterceptor("message") { data ->
            if (data.optString("pluginId") == RavenShellPlugin.NAME) calls.intercept(data)
        }
    }

    private fun webViewMajor(): Int {
        val name = WebViewCompat.getCurrentWebViewPackage(this)?.versionName ?: return Int.MAX_VALUE
        return Regex("\\d+").find(name)?.value?.toIntOrNull() ?: Int.MAX_VALUE
    }

    private fun boot() {
        failed = false
        shown = false
        cover?.show(Cover.State.BOOT)
        main.removeCallbacks(tooSlow)
        main.postDelayed(tooSlow, SLOW_MS)
    }

    private fun load(url: String) {
        wanted = url
        boot()
        bridge?.webView?.loadUrl(url)
    }

    private fun retry() {
        load(wanted)
    }

    private fun pageShown() {
        if (failed) {
            failed = false
            return
        }
        shown = true
        main.removeCallbacks(tooSlow)
        val cover = cover ?: return
        if (cover.state == Cover.State.BOOT || cover.state == Cover.State.OFFLINE) cover.hide()
    }

    private fun pageFailed(url: String) {
        failed = true
        shown = false
        if (Links.sameServer(server, url)) wanted = url
        main.removeCallbacks(tooSlow)
        val cover = cover ?: return
        if (cover.state == Cover.State.BOOT || cover.state == Cover.State.HIDDEN) cover.show(Cover.State.OFFLINE)
    }

    private fun updateWebView() {
        val name = WebViewCompat.getCurrentWebViewPackage(this)?.packageName ?: WEBVIEW_PACKAGE
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$name")))
        } catch (e: ActivityNotFoundException) {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=$name")))
        }
    }

    fun askServer() {
        if (asking?.isShowing == true || isFinishing) return
        val field = EditText(this)
        field.inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
        field.setHint(R.string.server_hint)
        field.setSingleLine()
        if (server != Links.PUBLIC_SERVER) field.setText(server)
        val edge = (20 * resources.displayMetrics.density).toInt()
        val holder = FrameLayout(this)
        holder.setPadding(edge, 0, edge, 0)
        holder.addView(field)
        val dialog = AlertDialog.Builder(this)
            .setTitle(R.string.server_title)
            .setMessage(R.string.server_message)
            .setView(holder)
            .setPositiveButton(R.string.server_save, null)
            .setNegativeButton(android.R.string.cancel, null)
            .setNeutralButton(R.string.server_public) { _, _ -> useServer(Links.PUBLIC_SERVER) }
            .create()
        dialog.setOnShowListener {
            val save = dialog.getButton(DialogInterface.BUTTON_POSITIVE)
            save.setOnClickListener {
                val url = Links.serverUrl(field.text.toString(), Shell.debuggable(this))
                if (url == null) {
                    field.error = getString(R.string.server_bad)
                } else {
                    save.isEnabled = false
                    checkServer(url) { raven ->
                        save.isEnabled = true
                        if (!dialog.isShowing) return@checkServer
                        if (raven) {
                            dialog.dismiss()
                            useServer(url)
                        } else {
                            field.error = getString(R.string.server_not_raven)
                        }
                    }
                }
            }
        }
        asking = dialog
        dialog.show()
    }

    private fun checkServer(url: String, done: (Boolean) -> Unit) {
        thread {
            val raven = MailCheck.isRaven(url)
            runOnUiThread { if (!isDestroyed) done(raven) }
        }
    }

    private fun useServer(url: String) {
        val waiting = if (Store.welcomed(this)) null else target(intent)
        Store.setWelcomed(this)
        if (url != server) {
            Notices.clear(this)
            Store.setServer(this, url)
            MailCheck.sync(this)
        }
        val next = if (waiting == null) Intent(Intent.ACTION_MAIN) else Intent(intent)
        finish()
        startActivity(next.setClass(this, MainActivity::class.java))
    }

    private fun download(url: String, disposition: String?, mime: String?) {
        if (!Links.sameServer(server, url)) {
            Toast.makeText(this, R.string.download_unsupported, Toast.LENGTH_SHORT).show()
            return
        }
        val name = Wire.fileName(URLUtilCompat.guessFileName(url, disposition, mime))
        val request = DownloadManager.Request(Uri.parse(url))
            .setTitle(name)
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
        if (!mime.isNullOrBlank()) request.setMimeType(mime)
        CookieManager.getInstance().getCookie(url)?.let { request.addRequestHeader("Cookie", it) }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name)
        } else {
            request.setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, name)
        }
        getSystemService(DownloadManager::class.java).enqueue(request)
        Toast.makeText(this, getString(R.string.download_started, name), Toast.LENGTH_SHORT).show()
    }

    private inner class Client(bridge: Bridge) : BridgeWebViewClient(bridge) {
        override fun onPageCommitVisible(view: WebView, url: String) {
            super.onPageCommitVisible(view, url)
            pageShown()
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            super.onReceivedError(view, request, error)
            if (request.isForMainFrame) pageFailed(request.url.toString())
        }

        override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, errorResponse: WebResourceResponse) {
            super.onReceivedHttpError(view, request, errorResponse)
            if (request.isForMainFrame && errorResponse.statusCode >= 500) pageFailed(request.url.toString())
        }

        override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
            super.onReceivedSslError(view, handler, error)
            if (!shown) pageFailed(error.url)
        }

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            super.onRenderProcessGone(view, detail)
            recreate()
            return true
        }

        override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) {
            super.doUpdateVisitedHistory(view, url, isReload)
            back.isEnabled = view.canGoBack()
        }
    }
}
