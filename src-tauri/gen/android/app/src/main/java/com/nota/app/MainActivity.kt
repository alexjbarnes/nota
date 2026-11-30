package com.nota.app

import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import com.nota.app.widget.NotaWidgetProvider

class MainActivity : TauriActivity() {
  private var webView: WebView? = null
  private val handler = Handler(Looper.getMainLooper())
  private var pendingListId: Long = -1

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    // Watch the db so in-app edits refresh any home-screen widgets, and do
    // one forced refresh on open as a safety net.
    NotaWidgetProvider.observeDb(applicationContext)
    NotaWidgetProvider.updateAll(applicationContext)
    pendingListId = listIdFrom(intent)
    scheduleOpenList(0)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    pendingListId = listIdFrom(intent)
    scheduleOpenList(0)
  }

  override fun onWebViewCreate(webView: WebView) {
    this.webView = webView
    webView.addJavascriptInterface(NotaBridge(), "NotaNative")
  }

  /** Small JS bridge for things the webview cannot do itself (share sheet). */
  private inner class NotaBridge {
    @JavascriptInterface
    fun share(text: String) {
      val send = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_TEXT, text)
      }
      runOnUiThread {
        startActivity(Intent.createChooser(send, "Share note"))
      }
    }
  }

  private fun listIdFrom(intent: Intent?): Long =
    intent?.getLongExtra(EXTRA_OPEN_LIST, -1L) ?: -1L

  /**
   * Ask the webview to open the list the widget header was showing. The page
   * returns false until data has loaded, so retry a few times.
   */
  private fun scheduleOpenList(attempt: Int) {
    if (pendingListId <= 0 || attempt > 8) return
    handler.postDelayed({
      val wv = webView
      if (wv == null || pendingListId <= 0) return@postDelayed
      wv.evaluateJavascript("window.__notaOpenList && window.__notaOpenList($pendingListId)") { result ->
        if (result?.contains("true") == true) pendingListId = -1
        else scheduleOpenList(attempt + 1)
      }
    }, if (attempt == 0) 300L else 700L)
  }

  companion object {
    const val EXTRA_OPEN_LIST = "nota_open_list"
  }
}
