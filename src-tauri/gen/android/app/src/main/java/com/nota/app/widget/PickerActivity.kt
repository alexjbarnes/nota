package com.nota.app.widget

import android.app.Activity
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.widget.BaseAdapter
import android.widget.ListView
import android.widget.TextView
import com.nota.app.R

/** The widget's dropdown: a dialog listing every list and note. */
class PickerActivity : Activity() {

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    setContentView(R.layout.activity_picker)
    val widgetId = intent.getIntExtra(NotaWidgetProvider.EXTRA_WIDGET, -1)
    val sources = NotaStore.sources(this)

    findViewById<TextView>(R.id.picker_title).text = "Show in widget"
    val list = findViewById<ListView>(R.id.picker_list)
    list.adapter = object : BaseAdapter() {
      override fun getCount() = sources.size
      override fun getItem(position: Int) = sources[position]
      override fun getItemId(position: Int) = sources[position].id
      override fun getView(position: Int, convertView: View?, parent: ViewGroup?): View {
        val view = convertView ?: layoutInflater.inflate(R.layout.picker_item, parent, false)
        val s = sources[position]
        view.findViewById<TextView>(R.id.item_title).text = s.title
        view.findViewById<TextView>(R.id.item_meta).text =
          if (s.isList) "${s.total - s.done} of ${s.total}" else "Note"
        return view
      }
    }
    list.setOnItemClickListener { _, _, position, _ ->
      if (widgetId > 0) {
        NotaPrefs.setSource(this, widgetId, sources[position].id)
        NotaWidgetProvider.updateAll(this)
      }
      finish()
    }
    findViewById<View>(R.id.picker_close).setOnClickListener { finish() }
  }
}
