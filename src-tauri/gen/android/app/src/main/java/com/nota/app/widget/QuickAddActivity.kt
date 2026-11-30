package com.nota.app.widget

import android.app.Activity
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import android.widget.TextView
import com.nota.app.R

/**
 * Add tasks straight from the widget: a small dialog over the launcher with a
 * focused text field. Enter adds and keeps the sheet open for the next task.
 */
class QuickAddActivity : Activity() {

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    setContentView(R.layout.activity_quick_add)
    val widgetId = intent.getIntExtra(NotaWidgetProvider.EXTRA_WIDGET, -1)
    val (src, _) = NotaStore.resolveSource(this, widgetId)

    if (src == null || !src.isList) {
      finish()
      return
    }
    findViewById<TextView>(R.id.quick_title).text = src.title
    val field = findViewById<EditText>(R.id.quick_input)
    field.requestFocus()

    fun submit() {
      val text = field.text.toString().trim()
      if (text.isEmpty()) return
      NotaStore.addTask(this, src.id, text)
      field.setText("")
      NotaWidgetProvider.updateAll(this)
    }

    field.setOnEditorActionListener { _, actionId, _ ->
      if (actionId == EditorInfo.IME_ACTION_DONE || actionId == EditorInfo.IME_ACTION_SEND || actionId == EditorInfo.IME_ACTION_NEXT) {
        submit()
        true
      } else false
    }
    // Soft keyboards send an IME action; hardware/ADB Enter arrives as a key.
    field.setOnKeyListener { _, keyCode, event ->
      if (keyCode == KeyEvent.KEYCODE_ENTER && event.action == KeyEvent.ACTION_DOWN) {
        submit()
        true
      } else false
    }
    findViewById<View>(R.id.quick_send).setOnClickListener { submit() }
    findViewById<View>(R.id.quick_close).setOnClickListener { finish() }
  }
}
