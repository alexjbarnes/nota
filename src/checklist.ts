export type Kind = 'note' | 'list'

export interface ChecklistItem {
  text: string
  done: boolean
  /** 0 = top-level task, 1 = step of the nearest task above. One level only. */
  indent: number
  /** Epoch ms; undefined = no reminder date. */
  due?: number
  note?: string
  /** Favourited: renders at the top of the active section. */
  star?: boolean
}

export interface ListDoc {
  title: string
  rows: ChecklistItem[]
  /** Index into the app's fixed colour palette; undefined = no colour. */
  colour?: number
}

function isRow(r: unknown): r is ChecklistItem {
  return (
    typeof r === 'object' &&
    r !== null &&
    'text' in r &&
    typeof (r as ChecklistItem).text === 'string'
  )
}

function rowsFrom(value: unknown): ChecklistItem[] {
  if (!Array.isArray(value)) return []
  return value.filter(isRow).map((r) => {
    const src = r as unknown as Record<string, unknown>
    const row: ChecklistItem = {
      text: r.text,
      done: !!r.done,
      indent: r.indent === 1 ? 1 : 0,
    }
    if (typeof src.due === 'number') row.due = src.due
    if (typeof src.note === 'string' && src.note !== '') row.note = src.note
    if (src.star === true) row.star = true
    return row
  })
}

// Accepts both the current {title, rows} shape and legacy bare-row arrays.
export function decodeList(data: string): ListDoc {
  try {
    const parsed: unknown = JSON.parse(data)
    if (Array.isArray(parsed)) return { title: '', rows: rowsFrom(parsed) }
    if (parsed && typeof parsed === 'object' && 'rows' in parsed) {
      const o = parsed as Record<string, unknown>
      // Palette length lives in main.ts COLOURS; keep this bound in step.
      const colour =
        typeof o.colour === 'number' && Number.isInteger(o.colour) && o.colour >= 0 && o.colour < 8
          ? o.colour
          : undefined
      return {
        title: typeof o.title === 'string' ? o.title : '',
        rows: rowsFrom(o.rows),
        colour,
      }
    }
  } catch {
    // fall through to empty doc
  }
  return { title: '', rows: [] }
}

export function encodeList(doc: ListDoc): string {
  return JSON.stringify(doc)
}

/**
 * New order from a drag, which only covers the rows rendered in the active
 * container. Rows outside `order` (completed ones live in their own section)
 * keep their positions, so a drag can never drop them.
 */
export function applyNewOrder(rows: ChecklistItem[], order: number[]): ChecklistItem[] {
  const active = new Set(order)
  const out: ChecklistItem[] = []
  let k = 0
  for (let i = 0; i < rows.length; i++) {
    out.push(active.has(i) ? rows[order[k++]] : rows[i])
  }
  return promoteOrphans(out)
}

/**
 * Starring moves a task block (the task plus its trailing steps) to the top
 * of the list. Unstarring is deliberately not the inverse: it leaves the
 * block where it is, so unpinning never teleports a row.
 */
export function withBlockAtTop(rows: ChecklistItem[], i: number): ChecklistItem[] {
  if (i < 0 || i >= rows.length || rows[i].indent !== 0) return rows
  let end = i + 1
  while (end < rows.length && rows[end].indent === 1) end++
  return [...rows.slice(i, end), ...rows.slice(0, i), ...rows.slice(end)]
}

// After a drag or delete a step can lose its parent; demote orphans so the
// invariant "step belongs to the nearest task above" always holds.
export function promoteOrphans(rows: ChecklistItem[]): ChecklistItem[] {
  let haveParent = false
  return rows.map((r) => {
    const indent = r.indent === 1 && haveParent ? 1 : 0
    if (indent === 0) haveParent = true
    return indent === r.indent ? r : { ...r, indent }
  })
}

const DASH_RE = /^\s*[-*+](\s|$)/
const ROW_RE = /^\s*[-*+]\s+(?:\[(.)\]\s+)?(.*)$/

// Quick-add syntax: any dashed line makes the input a list. A plain line
// before the first dash becomes the list title; each dashed line becomes a
// task ("- [x] " marks it done). Anything else is a plain note.
export function parseQuickAdd(raw: string): { kind: Kind; data: string } | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const lines = trimmed.split('\n')
  const firstDash = lines.findIndex((l) => DASH_RE.test(l))
  if (firstDash !== -1) {
    const title = lines
      .slice(0, firstDash)
      .map((l) => l.trim())
      .filter(Boolean)
      .join(' ')
    const rows = lines
      .slice(firstDash)
      .map((l) => ROW_RE.exec(l))
      .filter((m): m is RegExpExecArray => !!m)
      .map((m) => ({ text: m[2].trim(), done: (m[1] ?? '').toLowerCase() === 'x', indent: 0 }))
      .filter((row) => row.text !== '')
    if (rows.length === 0 && !title) return null
    return { kind: 'list', data: encodeList({ title, rows }) }
  }
  return { kind: 'note', data: trimmed }
}
