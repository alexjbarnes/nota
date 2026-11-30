package com.nota.app.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.FileObserver
import android.os.Handler
import android.os.Looper
import android.view.View
import android.widget.RemoteViews
import com.nota.app.MainActivity
import com.nota.app.R

class NotaWidgetProvider : AppWidgetProvider() {

  override fun onUpdate(ctx: Context, mgr: AppWidgetManager, ids: IntArray) {
    observeDb(ctx)
    ids.forEach { render(ctx, mgr, it) }
  }

  override fun onReceive(ctx: Context, intent: Intent) {
    super.onReceive(ctx, intent)
    if (intent.action == ACTION_TOGGLE) {
      val itemId = intent.getLongExtra(EXTRA_ITEM, -1L)
      val row = intent.getIntExtra(EXTRA_ROW, -1)
      val done = intent.getBooleanExtra(EXTRA_DONE, false)
      if (itemId > 0 && row >= 0) {
        NotaStore.setDone(ctx, itemId, row, done)
        updateAll(ctx)
      }
    }
  }

  companion object {
    const val ACTION_TOGGLE = "com.nota.app.widget.TOGGLE"
    const val EXTRA_ITEM = "item"
    const val EXTRA_ROW = "row"
    const val EXTRA_DONE = "done"
    const val EXTRA_WIDGET = "widget"

    private var observer: FileObserver? = null
    private val handler = Handler(Looper.getMainLooper())
    private val reload = Runnable {
      android.util.Log.d("NotaWidget", "db changed -> refresh widgets")
      pendingCtx?.let { updateAll(it) }
    }
    private var pendingCtx: Context? = null
    private var retryScheduled = false

    private fun night(ctx: Context): Boolean =
      (ctx.resources.configuration.uiMode and
        android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES

    fun textColor(ctx: Context): Int = if (night(ctx)) 0xFFECECED.toInt() else 0xFF1B1B1F.toInt()
    fun dimColor(ctx: Context): Int = if (night(ctx)) 0xFF7D7D85.toInt() else 0xFF8A8A90.toInt()
    fun accentColor(ctx: Context): Int = if (night(ctx)) 0xFF6FBF8F.toInt() else 0xFF2C6E49.toInt()
    private fun cardRes(ctx: Context): Int =
      if (night(ctx)) R.drawable.widget_bg_dark else R.drawable.widget_bg_light

    /** Refresh headers and re-pull the scrollable rows. */
    fun updateAll(ctx: Context) {
      try {
        val mgr = AppWidgetManager.getInstance(ctx)
        val ids = mgr.getAppWidgetIds(ComponentName(ctx, NotaWidgetProvider::class.java))
        ids.forEach { render(ctx, mgr, it) }
        mgr.notifyAppWidgetViewDataChanged(ids, R.id.w_list)
      } catch (e: Exception) {
        android.util.Log.e("NotaWidget", "updateAll failed", e)
      }
    }

    fun render(ctx: Context, mgr: AppWidgetManager, widgetId: Int) {
      try {
        renderInner(ctx, mgr, widgetId)
      } catch (e: Exception) {
        // A throw here used to kill the provider process mid-update and the
        // widget silently froze; show a tappable fallback instead.
        android.util.Log.e("NotaWidget", "render failed for widget $widgetId", e)
        val fallback = RemoteViews(ctx.packageName, R.layout.widget_layout)
        fallback.setTextViewText(R.id.w_title, "Nota")
        fallback.setViewVisibility(R.id.w_empty, View.VISIBLE)
        fallback.setTextViewText(R.id.w_empty, "Open the app to refresh")
        fallback.setOnClickPendingIntent(R.id.w_title, openAppIntent(ctx))
        mgr.updateAppWidget(widgetId, fallback)
      }
    }

    private fun renderInner(ctx: Context, mgr: AppWidgetManager, widgetId: Int) {
      val (src, _) = NotaStore.resolveSource(ctx, widgetId)
      val views = RemoteViews(ctx.packageName, R.layout.widget_layout)
      views.setInt(R.id.w_root, "setBackgroundResource", cardRes(ctx))
      views.setTextColor(R.id.w_title, textColor(ctx))
      views.setTextColor(R.id.w_pick, dimColor(ctx))
      views.setTextColor(R.id.w_add, accentColor(ctx))
      views.setTextColor(R.id.w_settings, dimColor(ctx))
      views.setTextColor(R.id.w_empty, dimColor(ctx))

      views.setTextViewText(R.id.w_title, src?.title ?: "Nota")
      views.setViewVisibility(R.id.w_empty, if (src == null) View.VISIBLE else View.GONE)
      if (src == null) views.setTextViewText(R.id.w_empty, "No lists yet")

      wireHeader(ctx, views, widgetId, src?.id ?: -1L)
      views.setViewVisibility(R.id.w_add, if (src?.isList == true) View.VISIBLE else View.GONE)
      views.setViewVisibility(R.id.w_settings, if (src?.isList == true) View.VISIBLE else View.GONE)

      // Rows come from a collection service so the list scrolls instead of
      // being capped at what fits one RemoteViews layout.
      views.setRemoteAdapter(
        R.id.w_list,
        Intent(ctx, NotaWidgetService::class.java).putExtra(EXTRA_WIDGET, widgetId),
      )
      views.setEmptyView(R.id.w_list, R.id.w_empty)
      if (src?.isList == true) {
        val template = Intent(ctx, NotaWidgetProvider::class.java).setAction(ACTION_TOGGLE)
        views.setPendingIntentTemplate(
          R.id.w_list,
          PendingIntent.getBroadcast(
            ctx,
            widgetId,
            template,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE,
          ),
        )
      } else {
        views.setPendingIntentTemplate(R.id.w_list, openAppIntent(ctx))
      }
      mgr.updateAppWidget(widgetId, views)
    }

    private fun wireHeader(ctx: Context, views: RemoteViews, widgetId: Int, listId: Long) {
      val pick = Intent(ctx, PickerActivity::class.java).putExtra(EXTRA_WIDGET, widgetId).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      views.setOnClickPendingIntent(
        R.id.w_pick,
        PendingIntent.getActivity(ctx, widgetId, pick, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE),
      )
      val add = Intent(ctx, QuickAddActivity::class.java).putExtra(EXTRA_WIDGET, widgetId).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      views.setOnClickPendingIntent(
        R.id.w_add,
        PendingIntent.getActivity(ctx, widgetId + 1000, add, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE),
      )
      val settings = Intent(ctx, WidgetSettingsActivity::class.java)
        .putExtra(EXTRA_WIDGET, widgetId)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      views.setOnClickPendingIntent(
        R.id.w_settings,
        PendingIntent.getActivity(ctx, widgetId + 2000, settings, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE),
      )
      views.setOnClickPendingIntent(R.id.w_title, openAppIntent(ctx, listId))
    }

    /** Opens the app on the list the widget is showing, not just the app. */
    private fun openAppIntent(ctx: Context, listId: Long = -1L): PendingIntent {
      val i = Intent(ctx, MainActivity::class.java)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        .putExtra(MainActivity.EXTRA_OPEN_LIST, listId)
      val req = if (listId > 0) (listId * 7919).toInt() else 0
      return PendingIntent.getActivity(ctx, req, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    /**
     * Watch the db file so writes from the webview refresh the widget without
     * a JS bridge. Registered from MainActivity and from the provider.
     */
    fun observeDb(ctx: Context) {
      val appCtx = ctx.applicationContext
      pendingCtx = appCtx
      if (observer != null) return
      val file = NotaStore.dbFile(appCtx)
      if (file == null) {
        // Db not created yet (fresh install): try again once the app has run.
        if (!retryScheduled) {
          retryScheduled = true
          handler.postDelayed(
            {
              retryScheduled = false
              observeDb(appCtx)
            },
            5000,
          )
        }
        return
      }
      val dir = file.parentFile ?: return
      // Watch every nota.db* name: in WAL mode most writes touch the
      // -wal/-shm sidecar files, so filtering on nota.db alone went stale.
      observer = object : FileObserver(dir, CREATE or MODIFY or CLOSE_WRITE or MOVED_TO) {
        override fun onEvent(event: Int, path: String?) {
          if (path == null || path.startsWith("nota.db")) {
            handler.removeCallbacks(reload)
            handler.postDelayed(reload, 350)
          }
        }
      }.also { it.startWatching() }
    }
  }
}
