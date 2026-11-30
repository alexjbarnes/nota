import Database from '@tauri-apps/plugin-sql'
import { decodeList, encodeList, type ListDoc, type Kind } from './checklist'
import { decodeNote, type NoteDoc } from './notes'

const db = await Database.load('sqlite:nota.db')

export interface Item {
  id: number
  kind: Kind
  data: string
  pinned: number
  archived: number
  deleted_at: number | null
  created_at: number
  updated_at: number
}

export async function loadItems(archived = false): Promise<Item[]> {
  return db.select<Item[]>(
    'SELECT * FROM items WHERE archived = $1 AND deleted_at IS NULL ORDER BY pinned DESC, updated_at DESC',
    [archived ? 1 : 0],
  )
}

export async function loadTrash(): Promise<Item[]> {
  return db.select<Item[]>(
    'SELECT * FROM items WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC',
  )
}

export async function createItem(kind: Kind, data: string): Promise<number | null> {
  const now = Date.now()
  const res = await db.execute(
    'INSERT INTO items (kind, data, created_at, updated_at) VALUES ($1, $2, $3, $4)',
    [kind, data, now, now],
  )
  return res.lastInsertId ?? null
}

// Args are listed before the trailing id so callers pass only the real args.
async function runForId(sql: string, args: unknown[], id: number): Promise<void> {
  await db.execute(sql, [...args, id])
}

// Versioning: every save keeps the previous content as a snapshot, so undo
// survives restarts. Newest 250 versions per item are kept.
const HISTORY_LIMIT = 250

async function snapshot(itemId: number, data: string, kind: Kind): Promise<void> {
  await db.execute('INSERT INTO item_history (item_id, data, kind, created_at) VALUES ($1, $2, $3, $4)', [
    itemId,
    data,
    kind,
    Date.now(),
  ])
  await db.execute(
    `DELETE FROM item_history WHERE item_id = $1 AND id NOT IN (
       SELECT id FROM item_history WHERE item_id = $1 ORDER BY id DESC LIMIT $2
     )`,
    [itemId, HISTORY_LIMIT],
  )
}

export async function updateItemData(id: number, data: string): Promise<void> {
  const current = await db.select<{ data: string; kind: Kind }[]>(
    'SELECT data, kind FROM items WHERE id = $1',
    [id],
  )
  if (current.length > 0 && current[0].data !== data) {
    await snapshot(id, current[0].data, current[0].kind)
  }
  await runForId('UPDATE items SET data = $1, updated_at = $2 WHERE id = $3', [data, Date.now()], id)
}

/** In-place note/list conversion, with the old shape kept in history. */
export async function convertItem(id: number, kind: Kind, data: string): Promise<void> {
  const current = await db.select<{ data: string; kind: Kind }[]>(
    'SELECT data, kind FROM items WHERE id = $1',
    [id],
  )
  if (current.length > 0) await snapshot(id, current[0].data, current[0].kind)
  await db.execute('UPDATE items SET kind = $1, data = $2, updated_at = $3 WHERE id = $4', [
    kind,
    data,
    Date.now(),
    id,
  ])
}

/**
 * Restore the newest snapshot. `kind` is the shape the data had when it was
 * saved (null for pre-migration rows), so undoing a conversion restores both.
 */
export async function undoItem(id: number): Promise<{ data: string; kind: Kind | null } | null> {
  const history = await db.select<{ id: number; data: string; kind: Kind | null }[]>(
    'SELECT id, data, kind FROM item_history WHERE item_id = $1 ORDER BY id DESC LIMIT 1',
    [id],
  )
  if (history.length === 0) return null
  const row = history[0]
  await runForId('UPDATE items SET data = $1, updated_at = $2 WHERE id = $3', [
    row.data,
    Date.now(),
  ], id)
  if (row.kind) {
    await runForId('UPDATE items SET kind = $1 WHERE id = $2', [row.kind], id)
  }
  await db.execute('DELETE FROM item_history WHERE id = $1', [row.id])
  return { data: row.data, kind: row.kind ?? null }
}

export async function setPinned(id: number, pinned: boolean): Promise<void> {
  // Pinning reorders, so bump updated_at too.
  await runForId('UPDATE items SET pinned = $1, updated_at = $2 WHERE id = $3', [pinned ? 1 : 0, Date.now()], id)
}

export async function setArchived(id: number, archived: boolean): Promise<void> {
  await runForId('UPDATE items SET archived = $1, updated_at = $2 WHERE id = $3', [archived ? 1 : 0, Date.now()], id)
}

export async function trashItem(id: number): Promise<void> {
  await runForId('UPDATE items SET deleted_at = $1, updated_at = $1 WHERE id = $2', [Date.now()], id)
}

export async function restoreItem(id: number): Promise<void> {
  await runForId('UPDATE items SET deleted_at = NULL, updated_at = $1 WHERE id = $2', [Date.now()], id)
}

export async function purgeItem(id: number): Promise<void> {
  await db.execute('DELETE FROM item_history WHERE item_id = $1', [id])
  await db.execute('DELETE FROM items WHERE id = $1', [id])
}

export function getList(item: Item): ListDoc {
  return decodeList(item.data)
}

export async function saveList(item: Item, doc: ListDoc): Promise<void> {
  await updateItemData(item.id, encodeList(doc))
}

export function getNote(item: Item): NoteDoc {
  return decodeNote(item.data)
}
