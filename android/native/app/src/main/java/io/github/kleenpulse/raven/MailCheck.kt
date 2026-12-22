package io.github.kleenpulse.raven

import android.content.Context
import android.webkit.CookieManager
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequest
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URI
import java.util.concurrent.TimeUnit

object AppState {
    @Volatile
    var visible = false
}

class MailCheckWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        try {
            MailCheck.run(applicationContext)
        } catch (e: Throwable) {
            return Result.success()
        }
        return Result.success()
    }
}

object MailCheck {
    private const val WORK = "raven-mail-check"
    private const val ACCOUNT_HEADER = "x-raven-account"
    private const val CONNECT_MS = 15_000
    private const val READ_MS = 45_000
    private const val MAX_BODY = 64 * 1024

    fun sync(context: Context) {
        val watch = Store.watch(context)
        val manager = WorkManager.getInstance(context.applicationContext)
        if (watch == null || !watch.enabled || watch.accounts.isEmpty()) {
            manager.cancelUniqueWork(WORK)
            return
        }
        val constraints = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
        val request = PeriodicWorkRequest.Builder(MailCheckWorker::class.java, watch.minutes.toLong(), TimeUnit.MINUTES)
            .setConstraints(constraints)
            .build()
        manager.enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.UPDATE, request)
    }

    fun run(context: Context) {
        val watch = Store.watch(context) ?: return
        if (!watch.enabled || watch.accounts.isEmpty() || AppState.visible || !Notices.allowed(context)) return
        val server = Store.server(context)
        val named = watch.accounts.size > 1
        for (account in watch.accounts) {
            try {
                check(context, server, account, named, watch.kinds)
            } catch (e: Exception) {
                continue
            }
        }
        if (Store.watch(context)?.accounts.isNullOrEmpty()) sync(context)
    }

    fun isRaven(server: String): Boolean {
        return try {
            val connection = URI(Wire.checkUrl(server, null, false, emptyList())).toURL().openConnection() as HttpURLConnection
            try {
                connection.connectTimeout = CONNECT_MS
                connection.readTimeout = CONNECT_MS
                connection.instanceFollowRedirects = false
                connection.setRequestProperty("Accept", "application/json")
                val signedOut = connection.responseCode == HttpURLConnection.HTTP_UNAUTHORIZED
                signedOut && Wire.isRaven(connection.errorStream?.use { read(it) }.orEmpty())
            } finally {
                connection.disconnect()
            }
        } catch (e: Exception) {
            false
        }
    }

    private fun read(stream: InputStream): String? {
        val out = ByteArrayOutputStream()
        val chunk = ByteArray(8 * 1024)
        while (true) {
            val count = stream.read(chunk)
            if (count < 0) break
            out.write(chunk, 0, count)
            if (out.size() > MAX_BODY) return null
        }
        return out.toString("UTF-8")
    }

    private fun check(context: Context, server: String, account: String, named: Boolean, kinds: List<String>) {
        val cookies = CookieManager.getInstance()
        val cookie = cookies.getCookie(server) ?: return
        val since = Store.mark(context, account)
        val connection = URI(Wire.checkUrl(server, since, named, kinds)).toURL().openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = CONNECT_MS
            connection.readTimeout = READ_MS
            connection.instanceFollowRedirects = false
            connection.setRequestProperty("Cookie", cookie)
            connection.setRequestProperty(ACCOUNT_HEADER, account)
            connection.setRequestProperty("Accept", "application/json")
            val status = connection.responseCode
            for ((name, values) in connection.headerFields) {
                if (name == null || !name.equals("Set-Cookie", ignoreCase = true)) continue
                for (value in values) cookies.setCookie(server, value)
            }
            cookies.flush()
            if (status == HttpURLConnection.HTTP_UNAUTHORIZED) {
                Store.dropMailbox(context, account)
                return
            }
            if (status != HttpURLConnection.HTTP_OK) return
            val body = connection.inputStream.use { read(it) } ?: return
            val arrivals = Wire.arrivals(body) ?: return
            if (arrivals.notice != null && arrivals.notice.account == account && !AppState.visible) {
                Notices.post(context, arrivals.notice)
            }
            if (arrivals.watermark != null) Store.setMark(context, account, arrivals.watermark)
        } finally {
            connection.disconnect()
        }
    }
}
