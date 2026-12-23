package io.github.kleenpulse.raven

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

object Notices {
    const val CHANNEL = "new-mail"
    const val OPEN = "io.github.kleenpulse.raven.OPEN"
    const val PATH = "path"
    private const val ID = 1

    fun ensureChannel(context: Context) {
        val channel = NotificationChannel(CHANNEL, context.getString(R.string.channel_name), NotificationManager.IMPORTANCE_DEFAULT)
        channel.description = context.getString(R.string.channel_description)
        context.getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }

    fun allowed(context: Context): Boolean {
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return false
        val channel = context.getSystemService(NotificationManager::class.java).getNotificationChannel(CHANNEL)
        return channel == null || channel.importance != NotificationManager.IMPORTANCE_NONE
    }

    private fun plain(context: Context): NotificationCompat.Builder = NotificationCompat.Builder(context, CHANNEL)
        .setSmallIcon(R.drawable.ic_notice)
        .setColor(context.getColor(R.color.raven_signal))

    private fun onLock(hidden: Boolean): Int = if (hidden) NotificationCompat.VISIBILITY_SECRET else NotificationCompat.VISIBILITY_PRIVATE

    @SuppressLint("MissingPermission")
    fun post(context: Context, notice: Notice): Boolean {
        if (!allowed(context)) return false
        ensureChannel(context)
        val intent = Intent(context, MainActivity::class.java)
            .setAction(OPEN)
            .setData(Uri.parse("raven-notice://open/" + Links.encodeComponent(notice.tag)))
            .putExtra(PATH, notice.path)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val tap = PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val notification = plain(context)
            .setContentTitle(notice.title)
            .setContentText(notice.body.substringBefore('\n'))
            .setStyle(NotificationCompat.BigTextStyle().bigText(notice.body))
            .setCategory(NotificationCompat.CATEGORY_EMAIL)
            .setContentIntent(tap)
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            .setVisibility(onLock(Store.watch(context)?.hideOnLock == true))
            .setPublicVersion(plain(context).setContentTitle(context.getString(R.string.channel_name)).build())
            .build()
        NotificationManagerCompat.from(context).notify(notice.tag, ID, notification)
        Store.noteShown(context, notice)
        return true
    }

    fun read(context: Context, account: String, uids: List<String>) {
        val manager = NotificationManagerCompat.from(context)
        for (tag in Store.takeRead(context, account, uids)) manager.cancel(tag, ID)
    }

    fun applyLock(context: Context, hidden: Boolean) {
        val manager = context.getSystemService(NotificationManager::class.java)
        for (shown in manager.activeNotifications) {
            val tag = shown.tag
            if (shown.id != ID || tag == null || shown.notification.visibility == onLock(hidden)) continue
            val again = Notification.Builder.recoverBuilder(context, shown.notification)
                .setVisibility(onLock(hidden))
                .setOnlyAlertOnce(true)
                .build()
            manager.notify(tag, ID, again)
        }
    }

    fun clear(context: Context) {
        NotificationManagerCompat.from(context).cancelAll()
    }
}
