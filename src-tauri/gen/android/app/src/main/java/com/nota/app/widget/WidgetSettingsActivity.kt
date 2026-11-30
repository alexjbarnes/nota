package com.nota.app.widget

import android.app.Activity
import android.os.Bundle
import android.widget.Switch
import android.widget.TextView
import com.nota.app.R

/** Per-widget settings, opened from the gear in the widget header. */
class WidgetSettingsActivity : Activity() {

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    setContentView(R.layout.activity_widget_settings)
    val widgetId = intent.getIntExtra(NotaWidgetProvider.EXTRA_WIDGET, -1)

    val showDone = findViewById<Switch>(R.id.ws_show_done)
    showDone.isChecked = NotaPrefs.showDone(this, widgetId)
    showDone.setOnCheckedChangeListener { _, checked ->
      if (widgetId > 0) {
        NotaPrefs.setShowDone(this, widgetId, checked)
        NotaWidgetProvider.updateAll(this)
      }
    }
    findViewById<TextView>(R.id.ws_close).setOnClickListener { finish() }
  }
}
