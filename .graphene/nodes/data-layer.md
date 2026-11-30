---
type: module
summary: SQLite via tauri-plugin-sql. items table (kind note|list) with deleted_at trash; notes are {title,text,labels?} JSON (notes.ts), lists {title,colour,rows} JSON (checklist.ts); items.ts all SQL. Tested by node --test.
entry_points:
  - src/items.ts
  - src/checklist.ts
  - src/notes.ts
covers:
  - src/items.ts
  - src/checklist.ts
  - src/notes.ts
  - tests/items.test.mjs
  - tests/notes.test.mjs
edges:
  - to: tauri-android type: depends_on reason: SQL plugin registered with migration in lib.rs
---

- Notes are a JSON doc, src/notes.ts: {title, text, labels?}. decodeNote treats anything that is not an object with 'text' as legacy plain text and splits the first line into the title. Labels are trimmed and empties dropped. Notes have no colour field (removed at the user's request; an old 'colour' key decodes away). encodeNote / noteHeading / notePreview are tested in tests/notes.test.mjs. items.ts adds getNote, loadTrash, trashItem, restoreItem and purgeItem (which also clears item_history); createItem returns lastInsertId; loadItems filters deleted_at IS NULL. Migration v3 adds items.deleted_at. <!-- id:1d6c src:Note doc without colour -->
- NoteDoc gained html?: string for the formatted body; text stays the plain text used by search, cards' fallback and the widget. item_history gained kind (migration v4); snapshot() writes it, undoItem() returns {data, kind} and updates items.kind when the history row has one (legacy NULL rows only restore data). convertItem(id, kind, data) snapshots the current data+kind then updates kind, data and updated_at. createItem still returns lastInsertId. <!-- id:e62f src:Rich notes and kind-aware history -->
- NoteDoc gained remindAt?: number (epoch ms) for the Reminder menu item; decodeNote accepts it only as a finite number. No notification is scheduled: it is a marker/chip only (same model as task due dates). <!-- id:dba1 src:Note reminder marker -->
