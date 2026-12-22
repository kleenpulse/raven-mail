package io.github.kleenpulse.raven

import android.content.Context
import android.content.pm.ApplicationInfo

object Shell {
    fun version(context: Context): String {
        return try {
            context.packageManager.getPackageInfo(context.packageName, 0).versionName ?: ""
        } catch (e: Exception) {
            ""
        }
    }

    fun debuggable(context: Context): Boolean = (context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0

    fun hex(color: Int): String = String.format("#%06x", color and 0xffffff)
}
