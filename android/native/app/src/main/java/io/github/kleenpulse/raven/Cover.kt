package io.github.kleenpulse.raven

import android.app.Activity
import android.view.LayoutInflater
import android.view.View
import android.widget.Button
import android.widget.ProgressBar
import android.widget.TextView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class Cover(
    activity: Activity,
    private val onContinue: () -> Unit,
    private val onServer: () -> Unit,
    private val onRetry: () -> Unit,
    private val onUpdate: () -> Unit,
) {
    enum class State { HIDDEN, BOOT, WELCOME, OFFLINE, OLD_WEBVIEW }

    val view: View = LayoutInflater.from(activity).inflate(R.layout.raven_cover, null)

    var state = State.HIDDEN
        private set

    private val message: TextView = view.findViewById(R.id.cover_message)
    private val progress: ProgressBar = view.findViewById(R.id.cover_progress)
    private val primary: Button = view.findViewById(R.id.cover_primary)
    private val secondary: Button = view.findViewById(R.id.cover_secondary)
    private val edge = (32 * activity.resources.displayMetrics.density).toInt()

    init {
        view.visibility = View.GONE
        ViewCompat.setOnApplyWindowInsetsListener(view) { target, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            target.setPadding(bars.left + edge, bars.top + edge, bars.right + edge, bars.bottom + edge)
            insets
        }
    }

    private fun text(id: Int?) {
        message.visibility = if (id == null) View.GONE else View.VISIBLE
        if (id != null) message.setText(id)
    }

    private fun button(button: Button, label: Int?, action: (() -> Unit)?) {
        button.visibility = if (label == null) View.GONE else View.VISIBLE
        if (label != null) button.setText(label)
        button.setOnClickListener { action?.invoke() }
    }

    fun show(next: State) {
        if (next == State.HIDDEN) {
            hide()
            return
        }
        state = next
        view.animate().cancel()
        view.alpha = 1f
        view.visibility = View.VISIBLE
        progress.visibility = if (next == State.BOOT) View.VISIBLE else View.GONE
        when (next) {
            State.BOOT -> {
                text(null)
                button(primary, null, null)
                button(secondary, null, null)
            }
            State.WELCOME -> {
                text(R.string.cover_welcome)
                button(primary, R.string.cover_continue, onContinue)
                button(secondary, R.string.cover_own_server, onServer)
            }
            State.OFFLINE -> {
                text(R.string.cover_offline)
                button(primary, R.string.cover_retry, onRetry)
                button(secondary, R.string.cover_change_server, onServer)
            }
            else -> {
                text(R.string.cover_old_webview)
                button(primary, R.string.cover_update, onUpdate)
                button(secondary, null, null)
            }
        }
    }

    fun hide() {
        if (state == State.HIDDEN) return
        state = State.HIDDEN
        view.animate().alpha(0f).setDuration(150).withEndAction {
            view.visibility = View.GONE
            view.alpha = 1f
        }
    }
}
