package com.nota.app.widget

import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.graphics.Paint
import android.view.View
import android.widget.RemoteViews
import android.widget.RemoteViewsService
import com.nota.app.R

/**
 * Scrollable rows for the widget: a factory the launcher pulls views from, so
 * the list isn't capped at whatever fits a fixed RemoteViews layout.
 */
class NotaWidgetService : RemoteViewsService() {
  override fun onGetViewFactory(intent: Intent): RemoteViewsFactory =
    NotaViewsFactory(applicationContext, intent.getIntExtra(NotaWidgetProvider.EXTRA_WIDGET, -1))
}

class NotaViewsFactory(
  private val ctx: Context,
  private val widgetId: Int,
) : RemoteViewsService.RemoteViewsFactory {

  private var source: NotaStore.Source? = null
  private var rows: List<NotaStore.Row> = emptyList()

  override fun onCreate() = Unit

  override fun onDataSetChanged() {
    val (src, raw) = NotaStore.resolveSource(ctx, widgetId)
    source = src
    rows = if (src == null || raw == null) {
      emptyList()
    } else {
      val all = NotaStore.rowsFor(raw, src.isList)
      if (src.isList && !NotaPrefs.showDone(ctx, widgetId)) NotaStore.withoutDoneBlocks(all) else all
    }
  }

  override fun getCount(): Int = rows.size

  override fun getViewAt(position: Int): RemoteViews {
    val r = rows[position]
    val isList = source?.isList == true
    val row = RemoteViews(ctx.packageName, R.layout.widget_row)
    row.setViewVisibility(R.id.row_box, if (isList) View.VISIBLE else View.GONE)
    row.setImageViewResource(R.id.row_box, if (r.done) R.drawable.ic_check_on else R.drawable.ic_check_off)
    row.setTextViewText(R.id.row_text, r.text)
    row.setTextColor(R.id.row_text, if (r.done) 0xFF7D7D85.toInt() else NotaWidgetProvider.textColor(ctx))
    row.setInt(R.id.row_text, "setPaintFlags", if (r.done) Paint.STRIKE_THRU_TEXT_FLAG else 0)
    row.setTextViewText(R.id.row_star, if (r.star) "★" else "")
    row.setTextColor(R.id.row_star, NotaWidgetProvider.accentColor(ctx))
    // Set padding on every row, not just indented ones: the launcher recycles
    // row views, so an omitted action leaves a previous row's indent behind.
    val density = ctx.resources.displayMetrics.density
    row.setViewPadding(
      R.id.row_inner,
      if (r.indent > 0) (12 * density).toInt() else 0,
      (5 * density).toInt(),
      0,
      (5 * density).toInt(),
    )
    if (isList && r.index >= 0) {
      // The template pending intent on the ListView supplies the action; this
      // fills in which row was tapped.
      row.setOnClickFillInIntent(
        R.id.row_inner,
        Intent()
          .putExtra(NotaWidgetProvider.EXTRA_ITEM, source?.id ?: -1L)
          .putExtra(NotaWidgetProvider.EXTRA_ROW, r.index)
          .putExtra(NotaWidgetProvider.EXTRA_DONE, !r.done),
      )
    }
    return row
  }

  override fun getLoadingView(): RemoteViews? = null
  override fun getViewTypeCount(): Int = 1
  override fun getItemId(position: Int): Long = position.toLong()
  override fun hasStableIds(): Boolean = false
  override fun onDestroy() = Unit
}
