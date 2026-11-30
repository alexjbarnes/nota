export interface NoteDoc {
  title: string
  /** Plain text body: used for search, the widget and legacy notes. */
  text: string
  /** Formatted body (sanitised HTML). Absent on legacy plain-text notes. */
  html?: string
  labels?: string[]
  /** Epoch ms reminder marker; undefined = no reminder. */
  remindAt?: number
}

/**
 * Legacy notes were raw text. The first line becomes the title and the rest
 * the body, which is how cards and the editor present a note anyway.
 */
function legacyNote(raw: string): NoteDoc {
  const lines = raw.split('\n')
  const first = lines.findIndex((l) => l.trim() !== '')
  if (first === -1) return { title: '', text: '' }
  return {
    title: lines[first].trim(),
    text: lines.slice(first + 1).join('\n').trim(),
  }
}

// Accepts both the current {title, text} doc and legacy plain text.
export function decodeNote(data: string): NoteDoc {
  try {
    const parsed: unknown = JSON.parse(data)
    if (parsed && typeof parsed === 'object' && 'text' in parsed) {
      const o = parsed as Record<string, unknown>
      const doc: NoteDoc = {
        title: typeof o.title === 'string' ? o.title : '',
        text: typeof o.text === 'string' ? o.text : '',
      }
      if (typeof o.html === 'string' && o.html !== '') doc.html = o.html
      if (typeof o.remindAt === 'number' && Number.isFinite(o.remindAt)) doc.remindAt = o.remindAt
      if (Array.isArray(o.labels)) {
        const labels = o.labels
          .filter((l): l is string => typeof l === 'string')
          .map((l) => l.trim())
          .filter(Boolean)
        if (labels.length > 0) doc.labels = labels
      }
      return doc
    }
  } catch {
    // fall through to legacy plain text
  }
  return legacyNote(data)
}

export function encodeNote(doc: NoteDoc): string {
  return JSON.stringify(doc)
}

/** Card heading: the title, or the first body line when there is no title. */
export function noteHeading(doc: NoteDoc): string {
  if (doc.title.trim()) return doc.title.trim()
  return doc.text.split('\n').find((l) => l.trim() !== '')?.trim() ?? ''
}

/** The body shown under the heading. */
export function notePreview(doc: NoteDoc): string {
  if (doc.title.trim()) return doc.text
  const lines = doc.text.split('\n')
  const first = lines.findIndex((l) => l.trim() !== '')
  return first === -1 ? '' : lines.slice(first + 1).join('\n').trim()
}
