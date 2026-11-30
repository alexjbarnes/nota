package com.nota.app.widget

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Direct read/write access to the app's SQLite file. Mirrors the data shape
 * used by src/checklist.ts: kind=list is {title, colour, rows:[{text,done,
 * indent,star,due,note}]}; legacy bare arrays are wrapped on parse.
 */
object NotaStore {
  data class Source(val id: Long, val isList: Boolean, val title: String, val done: Int, val total: Int)

  data class Row(val index: Int, val text: String, val done: Boolean, val star: Boolean, val indent: Int)

  /**
   * Parsed rows for the widget, in the same order the app's list page shows
   * them: a task travels with its trailing steps, in stored (drag) order, with
   * completed tasks last. Starring is a data move in the app, not a render
   * sort. Mirrors renderListPage() in src/main.ts.
   */
  fun rowsFor(raw: String, isList: Boolean): List<Row> {
    if (!isList) {
      return noteLines(raw)
        .filter { it.isNotBlank() }
        .take(300)
        .map { Row(-1, it.trim(), false, false, 0) }
    }
    val doc = try {
      if (raw.trim().startsWith("[")) JSONObject().put("rows", JSONArray(raw.trim()))
      else JSONObject(raw)
    } catch (_: Exception) {
      return emptyList()
    }
    val rs = doc.optJSONArray("rows") ?: return emptyList()
    val parsed = ArrayList<Row>()
    for (i in 0 until rs.length()) {
      val r = rs.optJSONObject(i) ?: continue
      parsed.add(
        Row(
          index = i,
          text = r.optString("text"),
          done = r.optBoolean("done"),
          star = r.optBoolean("star"),
          indent = r.optInt("indent", 0),
        ),
      )
    }
    // A step only indents when a task sits above it. Stale rows can carry
    // indent 1 with no parent left; mirror promoteOrphans() in src/checklist.ts
    // so the widget never displays those as children of an unrelated row.
    val rows = ArrayList<Row>(parsed.size)
    var haveParent = false
    for (r in parsed) {
      val indent = if (r.indent == 1 && haveParent) 1 else 0
      if (indent == 0) haveParent = true
      rows.add(if (indent == r.indent) r else r.copy(indent = indent))
    }
    // Task + its steps is one block: starring or completing the task takes the
    // whole block with it, so a done parent never strands its steps on the
    // active list.
    val active = ArrayList<MutableList<Row>>()
    val done = ArrayList<MutableList<Row>>()
    var block = mutableListOf<Row>()
    for (r in rows) {
      if (r.indent == 0) {
        block = mutableListOf(r)
        if (r.done) done.add(block) else active.add(block)
      } else {
        block.add(r)
      }
    }
    val ordered = ArrayList<Row>(rows.size)
    for (b in active) ordered.addAll(b)
    for (b in done) ordered.addAll(b)
    return ordered
  }

  /**
   * Rows with completed items removed: a done task goes with its steps, and a
   * done step is dropped without taking its parent. Only used when this
   * widget's "show completed" setting is off.
   */
  fun withoutDoneBlocks(rows: List<Row>): List<Row> {
    val out = ArrayList<Row>(rows.size)
    var parentDone = false
    for (r in rows) {
      if (r.indent == 0) parentDone = r.done
      if (!r.done && !parentDone) out.add(r)
    }
    return out
  }

  // tauri-plugin-sql stores "sqlite:nota.db" directly in the data dir on
  // Android (confirmed on device); the other candidates cover platform drift.
  fun dbFile(ctx: Context): File? = listOf(
    File(ctx.dataDir, "nota.db"),
    File(ctx.filesDir, "nota.db"),
    File(ctx.dataDir, "databases/nota.db"),
    File(ctx.dataDir, "files/nota.db"),
  ).firstOrNull { it.exists() }

  private fun open(ctx: Context): SQLiteDatabase? {
    val file = dbFile(ctx)
    if (file == null) {
      android.util.Log.w("NotaWidget", "db not found under ${ctx.dataDir}")
      return null
    }
    return try {
      SQLiteDatabase.openDatabase(file.path, null, SQLiteDatabase.OPEN_READWRITE).also {
        // execSQL rejects PRAGMAs on this API level; rawQuery is allowed.
        it.rawQuery("PRAGMA busy_timeout = 2500", null).use { c -> c.moveToFirst() }
      }
    } catch (e: Exception) {
      android.util.Log.w("NotaWidget", "open ${file.path} failed: $e")
      null
    }
  }

  private fun doc(raw: String): JSONObject {
    val trimmed = raw.trim()
    return try {
      if (trimmed.startsWith("[")) JSONObject().put("title", "").put("rows", JSONArray(trimmed))
      else JSONObject(trimmed)
    } catch (_: Exception) {
      JSONObject().put("title", "").put("rows", JSONArray())
    }
  }

  private fun rows(doc: JSONObject): JSONArray = doc.optJSONArray("rows") ?: JSONArray()

  /**
   * Notes are {title, text, colour?, labels?} JSON now; legacy notes were raw
   * text. The widget shows the title and body as plain lines.
   */
  private fun noteLines(raw: String): List<String> {
    val doc = try { JSONObject(raw) } catch (_: Exception) { null }
    if (doc == null || !doc.has("text")) return raw.lineSequence().filter { it.isNotBlank() }.toList()
    val out = ArrayList<String>()
    doc.optString("title").takeIf { it.isNotBlank() }?.let { out.add(it) }
    doc.optString("text").lineSequence().filter { it.isNotBlank() }.forEach { out.add(it) }
    return out
  }

  private fun noteTitle(raw: String): String {
    val doc = try { JSONObject(raw) } catch (_: Exception) { null }
    val first = if (doc != null && doc.has("text")) {
      doc.optString("title").ifBlank {
        doc.optString("text").lineSequence().firstOrNull { it.isNotBlank() } ?: ""
      }
    } else {
      raw.lineSequence().firstOrNull { it.isNotBlank() } ?: ""
    }
    return first.trim().take(48).ifBlank { "Untitled note" }
  }

  private fun listTitle(doc: JSONObject): String = doc.optString("title").ifBlank { "Untitled list" }

  fun sources(ctx: Context): List<Source> {
    val db = open(ctx) ?: return emptyList()
    val out = ArrayList<Source>()
    db.use {
      it.rawQuery(
        "SELECT id, kind, data FROM items WHERE archived = 0 AND deleted_at IS NULL ORDER BY kind = 'note', updated_at DESC",
        null,
      ).use { c ->
        while (c.moveToNext()) {
          val id = c.getLong(0)
          val kind = c.getString(1)
          val raw = c.getString(2) ?: ""
          if (kind == "list") {
            val d = doc(raw)
            val rs = rows(d)
            var done = 0
            for (i in 0 until rs.length()) if (rs.optJSONObject(i)?.optBoolean("done") == true) done++
            out.add(Source(id, true, listTitle(d), done, rs.length()))
          } else {
            out.add(Source(id, false, noteTitle(raw), 0, 0))
          }
        }
      }
    }
    return out
  }

  /** [widgetId] -> source id, or -1 when nothing usable exists. */
  fun resolveSource(ctx: Context, widgetId: Int): Pair<Source?, String?> {
    val all = sources(ctx)
    if (all.isEmpty()) return null to null
    val wanted = NotaPrefs.source(ctx, widgetId)
    val src = all.firstOrNull { it.id == wanted } ?: all.first()
    val raw = open(ctx)?.use { db ->
      db.rawQuery("SELECT data, kind FROM items WHERE id = ?", arrayOf(src.id.toString())).use { c ->
        if (c.moveToFirst()) c.getString(0) to c.getString(1) else null
      }
    }
    return src to raw?.first
  }

  fun setDone(ctx: Context, itemId: Long, rowIndex: Int, done: Boolean): Boolean =
    mutateRows(ctx, itemId) { rs ->
      val row = rs.optJSONObject(rowIndex)
      if (row == null) null else {
        row.put("done", done)
        rs
      }
    }

  // New tasks go to the top, matching the app's add sheet. org.json has no
  // insert, so build a fresh array with the new row first.
  fun addTask(ctx: Context, itemId: Long, text: String): Boolean =
    mutateRows(ctx, itemId) { rs ->
      val next = JSONArray()
      next.put(JSONObject().put("text", text).put("done", false).put("indent", 0))
      for (i in 0 until rs.length()) next.put(rs.opt(i))
      next
    }

  private inline fun mutateRows(ctx: Context, itemId: Long, edit: (JSONArray) -> JSONArray?): Boolean {
    val db = open(ctx) ?: return false
    return try {
      db.beginTransaction()
      val raw = db.rawQuery("SELECT data FROM items WHERE id = ?", arrayOf(itemId.toString())).use { c ->
        if (c.moveToFirst()) c.getString(0) else null
      } ?: return false
      val d = doc(raw)
      val rs = edit(rows(d)) ?: return false
      d.put("rows", rs)
      val cv = ContentValues().apply {
        put("data", d.toString())
        put("updated_at", System.currentTimeMillis())
      }
      db.update("items", cv, "id = ?", arrayOf(itemId.toString()))
      db.setTransactionSuccessful()
      true
    } catch (_: Exception) {
      false
    } finally {
      db.endTransaction()
      db.close()
    }
  }
}

/** Per-widget chosen source, keyed by app widget id. */
object NotaPrefs {
  private const val FILE = "nota_widget"

  fun source(ctx: Context, widgetId: Int): Long =
    ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE).getLong("src_$widgetId", -1L)

  fun setSource(ctx: Context, widgetId: Int, itemId: Long) {
    ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit().putLong("src_$widgetId", itemId).apply()
  }

  /** Whether completed rows show in this widget. Default keeps the old view. */
  fun showDone(ctx: Context, widgetId: Int): Boolean =
    ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE).getBoolean("show_done_$widgetId", true)

  fun setShowDone(ctx: Context, widgetId: Int, value: Boolean) {
    ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit().putBoolean("show_done_$widgetId", value).apply()
  }
}
