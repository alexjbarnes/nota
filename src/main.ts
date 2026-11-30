import './styles.css'
import iconSearch from '@material-symbols/svg-400/outlined/search.svg?raw'
import iconAlarm from '@material-symbols/svg-400/outlined/alarm.svg?raw'
import iconCopy from '@material-symbols/svg-400/outlined/content_copy.svg?raw'
import iconSend from '@material-symbols/svg-400/outlined/send.svg?raw'
import iconLabel from '@material-symbols/svg-400/outlined/label.svg?raw'
import iconHelp from '@material-symbols/svg-400/outlined/help.svg?raw'
import iconConvert from '@material-symbols/svg-400/outlined/swap_horiz.svg?raw'
import iconDelete from '@material-symbols/svg-400/outlined/delete.svg?raw'
import iconText from '@material-symbols/svg-400/outlined/subject.svg?raw'
import iconPin from '@material-symbols/svg-400/outlined/keep.svg?raw'
import iconArchive from '@material-symbols/svg-400/outlined/archive.svg?raw'
import iconUnarchive from '@material-symbols/svg-400/outlined/unarchive.svg?raw'
import iconRestore from '@material-symbols/svg-400/outlined/restore_from_trash.svg?raw'
import iconStar from '@material-symbols/svg-400/outlined/star.svg?raw'
import iconBack from '@material-symbols/svg-400/outlined/arrow_back.svg?raw'
import iconUndo from '@material-symbols/svg-400/outlined/undo.svg?raw'
import iconRedo from '@material-symbols/svg-400/outlined/redo.svg?raw'
import iconMore from '@material-symbols/svg-400/outlined/more_vert.svg?raw'
import iconGrip from '@material-symbols/svg-400/outlined/drag_indicator.svg?raw'
import iconClose from '@material-symbols/svg-400/outlined/close.svg?raw'
import iconAdd from '@material-symbols/svg-400/outlined/add.svg?raw'
import iconCheck from '@material-symbols/svg-400/outlined/check.svg?raw'
import iconNote from '@material-symbols/svg-400/outlined/sticky_note_2.svg?raw'
import iconList from '@material-symbols/svg-400/outlined/checklist.svg?raw'
import {
  loadItems,
  loadTrash,
  createItem,
  updateItemData,
  undoItem,
  setPinned,
  setArchived,
  trashItem,
  restoreItem,
  purgeItem,
  getList,
  saveList,
  getNote,
  convertItem,
  type Item,
} from './items'
import {
  applyNewOrder,
  encodeList,
  promoteOrphans,
  withBlockAtTop,
  type ChecklistItem,
  type ListDoc,
} from './checklist'
import { decodeNote, encodeNote, noteHeading, notePreview, type NoteDoc } from './notes'

let items: Item[] = []
let showArchived = false
let trashMode = false

const cards = document.getElementById('cards')!

// Fixed palette for list colours.
const COLOURS = ['#5b8def', '#e0564f', '#e0a13f', '#4fae62', '#8e5bd6', '#d65ba0', '#3fb3b3', '#8a8a90']

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  if (cls) el.className = cls
  return el
}

async function refresh(): Promise<void> {
  items = trashMode ? await loadTrash() : await loadItems(showArchived)
  render()
}

// ---------------------------------------------------------------------------
// Overlay plumbing. Overlays can stack (list → task → step task); each open
// pushes one history entry, hardware back pops the topmost via popstate.
// Close functions pop their own stack entry so both paths stay balanced.
interface OverlayEntry {
  el: HTMLElement
  close: () => void | Promise<void>
}

const overlayStack: OverlayEntry[] = []

/** push=false adopts the current history entry (used when one overlay hands
 *  over to another, so back does not need an extra press). */
function openOverlay(entry: OverlayEntry, push = true): void {
  const { el, close } = entry
  el.classList.add('open')
  overlayStack.push({ el, close })
  if (push) history.pushState({}, '')
}

function popOverlay(entry: OverlayEntry): void {
  const i = overlayStack.indexOf(entry)
  if (i !== -1) overlayStack.splice(i, 1)
}

// Hardware back arrives as popstate; we don't trust event.state, we read the
// visible UI instead. When a button consumes a layer itself it calls
// history.back() via consumeBack and the resulting popstate is swallowed.
// One close can need two history steps (menu over editor). The first starts
// the traversal; any further calls queue until its popstate arrives.
let pendingBack = false
let queuedBacks = 0

function consumeBack(): void {
  if (pendingBack) {
    queuedBacks++
    return
  }
  pendingBack = true
  history.back()
}

window.addEventListener('popstate', () => {
  if (pendingBack) {
    pendingBack = false
    if (queuedBacks > 0) {
      queuedBacks--
      consumeBack()
    }
    return
  }
  if (!lpSheet.classList.contains('hidden')) {
    closeSheet()
    return
  }
  if (selectionMode) {
    exitSelection()
    return
  }
  const top = overlayStack[overlayStack.length - 1]
  if (top) void top.close()
})

// ---------------------------------------------------------------------------
// ⋮ action sheet, shared by cards, rows and editors.

interface MenuAction {
  label: string
  icon?: string
  danger?: boolean
  divider?: boolean
  run: () => void | Promise<void>
}

// Material Symbols (outlined), the same icon family Google Keep uses.
const ICON_SVGS: Record<string, string> = {
  search: iconSearch,
  clock: iconAlarm,
  copy: iconCopy,
  send: iconSend,
  label: iconLabel,
  help: iconHelp,
  convert: iconConvert,
  trash: iconDelete,
  text: iconText,
  pin: iconPin,
  archive: iconArchive,
  unarchive: iconUnarchive,
  restore: iconRestore,
  star: iconStar,
  back: iconBack,
  undo: iconUndo,
  redo: iconRedo,
  more: iconMore,
  grip: iconGrip,
  close: iconClose,
  add: iconAdd,
  check: iconCheck,
  note: iconNote,
  list: iconList,
}

function menuIcon(name: string): HTMLElement {
  const span = h('span', 'icon')
  span.innerHTML = ICON_SVGS[name] ?? ''
  span.setAttribute('aria-hidden', 'true')
  return span
}

function setIconButton(id: string, name: string): void {
  const btn = document.getElementById(id)
  if (!btn) return
  btn.textContent = ''
  btn.append(menuIcon(name))
}

for (const [id, icon] of [
  ['editor-close', 'back'],
  ['editor-undo', 'undo'],
  ['editor-redo', 'redo'],
  ['editor-pin', 'pin'],
  ['editor-archive', 'archive'],
  ['editor-menu', 'more'],
  ['lp-close', 'back'],
  ['lp-pin', 'pin'],
  ['lp-archive', 'archive'],
  ['lp-menu', 'more'],
  ['tp-close', 'back'],
  ['tp-undo', 'undo'],
  ['tp-redo', 'redo'],
  ['tp-delete', 'trash'],
  ['tp-due-clear', 'close'],
  ['editor-find-close', 'close'],
  ['editor-reminder-clear', 'close'],
  ['add-btn', 'add'],
  ['lp-fab', 'add'],
  ['lp-sheet-close', 'close'],
  ['new-close', 'close'],
  ['sel-exit', 'close'],
  ['sel-complete', 'check'],
  ['sel-delete', 'trash'],
] as const) {
  setIconButton(id, icon)
}

document.querySelector('#new-note .new-ico')?.replaceChildren(menuIcon('note'))
document.querySelector('#new-list .new-ico')?.replaceChildren(menuIcon('list'))

// Keep the floating format pill above the keyboard. With edge-to-edge the
// layout viewport may not resize, so use the visual viewport height.
function syncViewportInset(): void {
  const vv = window.visualViewport
  const inset = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0
  document.documentElement.style.setProperty('--kb-inset', `${inset}px`)
}

window.visualViewport?.addEventListener('resize', syncViewportInset)
window.visualViewport?.addEventListener('scroll', syncViewportInset)
window.addEventListener('resize', syncViewportInset)
syncViewportInset()

const actionMenuEl = document.getElementById('actionmenu')!
const menuItemsEl = document.getElementById('menu-items')!
let menuOpenedAt = 0

function closeActionMenu(): void {
  actionMenuEl.classList.remove('open')
  popOverlay(actionMenuEntry)
}

const actionMenuEntry: OverlayEntry = { el: actionMenuEl, close: closeActionMenu }

function positionActionMenu(anchor?: HTMLElement): void {
  const panel = actionMenuEl.querySelector('.menu-card') as HTMLElement
  const margin = 8
  const vw = window.innerWidth
  const vh = window.innerHeight
  const pw = Math.min(14 * 16, vw - margin * 2)
  panel.style.width = `${pw}px`
  let left = vw - pw - margin
  let top = vh * 0.25
  if (anchor) {
    const r = anchor.getBoundingClientRect()
    left = Math.min(Math.max(margin, r.right - pw), vw - pw - margin)
    top = r.bottom + 6
    if (top + panel.offsetHeight > vh - margin) top = Math.max(margin, r.top - panel.offsetHeight - 6)
  }
  panel.style.left = `${left}px`
  panel.style.top = `${top}px`
}

function openActionMenu(
  title: string,
  actions: MenuAction[],
  anchor?: HTMLElement,
  header?: string,
): void {
  actionMenuEl.setAttribute('aria-label', title)
  menuItemsEl.innerHTML = ''
  if (header) {
    const head = h('div', 'menu-head')
    head.textContent = header
    menuItemsEl.append(head)
  }
  for (const a of actions) {
    if (a.divider) menuItemsEl.append(h('div', 'menu-divider'))
    const b = h('button', 'menu-item' + (a.danger ? ' danger' : '')) as HTMLButtonElement
    b.type = 'button'
    if (a.icon) {
      const ico = h('span', 'menu-ico')
      ico.append(menuIcon(a.icon))
      b.append(ico)
    }
    const label = h('span', 'menu-label')
    label.textContent = a.label
    b.append(label)
    b.onclick = () => {
      closeActionMenu()
      consumeBack()
      void a.run()
    }
    menuItemsEl.append(b)
  }
  menuOpenedAt = Date.now()
  openOverlay(actionMenuEntry)
  positionActionMenu(anchor)
}

actionMenuEl.addEventListener('click', (e) => {
  if (e.target !== actionMenuEl) return
  // A swipe opens the sheet under the finger; ignore its trailing click.
  if (Date.now() - menuOpenedAt < 350) return
  closeActionMenu()
  consumeBack()
})

// ---------------------------------------------------------------------------
// Note editor screen

let editingId: number | null = null
// A brand-new note isn't written until it has content; closing it empty just
// discards it.
let editingNew = false
// Live document while editing: title, body, colour and labels save together.
let editorDoc: NoteDoc = { title: '', text: '' }

const editorEl = document.getElementById('editor')!
const editorTitle = document.getElementById('editor-title') as HTMLInputElement
const editorText = document.getElementById('editor-text') as HTMLDivElement
const editorLabelsEl = document.getElementById('editor-labels')!
const editorLabelBar = document.getElementById('editor-labelbar')!
const editorLabelInput = document.getElementById('editor-label') as HTMLInputElement
const editorReminder = document.getElementById('editor-reminder')!
const editorReminderLabel = document.getElementById('editor-reminder-label')!
const editorReminderInput = document.getElementById('editor-reminder-input') as HTMLInputElement
const editorReminderClear = document.getElementById('editor-reminder-clear') as HTMLButtonElement

let editorSaveTimer: number | null = null
// Autosave and close can both reach the create path; share one insert so a
// new note can never be written twice.
let editorCreate: Promise<number | null> | null = null

// Rich body markup is limited to what the toolbar can produce; anything else
// (pasted HTML, attributes, scripts) is stripped before it is stored or drawn.
const NOTE_TAGS = new Set([
  'B',
  'STRONG',
  'I',
  'EM',
  'U',
  'S',
  'STRIKE',
  'H1',
  'H2',
  'UL',
  'OL',
  'LI',
  'BR',
  'DIV',
  'P',
  'SPAN',
])

function sanitiseNoteHtml(html: string): string {
  if (!html) return ''
  const tpl = document.createElement('template')
  tpl.innerHTML = html
  cleanNoteChildren(tpl.content)
  return tpl.innerHTML
}

function cleanNoteChildren(parent: ParentNode): void {
  for (const child of Array.from(parent.childNodes)) cleanNoteNode(child)
}

function cleanNoteNode(node: Node): void {
  if (node.nodeType === Node.TEXT_NODE) return
  if (node.nodeType !== Node.ELEMENT_NODE) {
    node.parentNode?.removeChild(node)
    return
  }
  const el = node as HTMLElement
  if (!NOTE_TAGS.has(el.tagName)) {
    const kids = Array.from(el.childNodes)
    el.replaceWith(...kids)
    for (const kid of kids) cleanNoteNode(kid)
    return
  }
  for (const attr of Array.from(el.attributes)) el.removeAttribute(attr.name)
  cleanNoteChildren(el)
}

function noteFromFields(): NoteDoc {
  const plain = editorText.innerText.trim()
  const doc: NoteDoc = {
    title: editorTitle.value.trim(),
    text: plain,
  }
  if (plain) doc.html = sanitiseNoteHtml(editorText.innerHTML.trim())
  if (editorDoc.labels?.length) doc.labels = [...editorDoc.labels]
  if (editorDoc.remindAt !== undefined) doc.remindAt = editorDoc.remindAt
  return doc
}

function updateReminderRow(): void {
  const at = editorDoc.remindAt
  const has = at !== undefined
  editorReminder.classList.toggle('hidden', !has)
  editorReminderClear.hidden = !has
  editorReminderLabel.textContent = has ? dueLabel(at) : 'Add reminder'
  editorReminderLabel.classList.toggle('dim', !has)
  editorReminderInput.value = has ? epochToLocalInput(at) : ''
}

editorReminderInput.addEventListener('change', () => {
  editorDoc.remindAt = editorReminderInput.value
    ? new Date(editorReminderInput.value).getTime()
    : undefined
  updateReminderRow()
  queueEditorSave()
})

editorReminderClear.onclick = (e) => {
  e.preventDefault()
  editorDoc.remindAt = undefined
  updateReminderRow()
  queueEditorSave()
}

function renderEditorLabels(): void {
  editorLabelsEl.innerHTML = ''
  for (const label of editorDoc.labels ?? []) {
    const chip = h('button', 'label-chip') as HTMLButtonElement
    chip.type = 'button'
    chip.textContent = `${label} ✕`
    chip.onclick = () => {
      editorDoc.labels = (editorDoc.labels ?? []).filter((l) => l !== label)
      if (editorDoc.labels.length === 0) delete editorDoc.labels
      renderEditorLabels()
      queueEditorSave()
    }
    editorLabelsEl.append(chip)
  }
}

function loadEditorData(data: string): void {
  const doc = decodeNote(data)
  editorDoc = { ...doc, labels: doc.labels ? [...doc.labels] : undefined }
  editorTitle.value = doc.title
  if (doc.html) editorText.innerHTML = sanitiseNoteHtml(doc.html)
  else editorText.textContent = doc.text
  renderEditorLabels()
  updateReminderRow()
}

function queueEditorSave(): void {
  if (editorSaveTimer) clearTimeout(editorSaveTimer)
  editorSaveTimer = window.setTimeout(() => {
    editorSaveTimer = null
    void saveEditorNow()
  }, 500)
}

editorTitle.addEventListener('input', queueEditorSave)
editorText.addEventListener('input', queueEditorSave)

// Autosave while typing; an empty note is never created.
async function saveEditorNow(): Promise<void> {
  const next = noteFromFields()
  if (!next.title && !next.text) return
  editorDoc = next
  if (editingNew) {
    editorCreate ??= createItem('note', encodeNote(next))
    let id: number | null = null
    try {
      id = await editorCreate
    } finally {
      editorCreate = null
    }
    if (id !== null) {
      editingId = id
      editingNew = false
    }
    await refresh()
    return
  }
  if (editingId === null) return
  const original = items.find((it) => it.id === editingId)
  if (!original) return
  const encoded = encodeNote(next)
  if (encoded !== original.data) {
    await updateItemData(editingId, encoded)
    original.data = encoded
  }
}

function hideEditor(): void {
  if (editorSaveTimer) {
    clearTimeout(editorSaveTimer)
    editorSaveTimer = null
  }
  editingId = null
  editingNew = false
  editorEl.classList.remove('open')
  findBar.classList.add('hidden')
  findInput.value = ''
  findHits = []
  popOverlay(editorEntry)
}

async function closeEditor(): Promise<void> {
  if (editingId === null && !editingNew) return
  await saveEditorNow()
  hideEditor()
  await refresh()
}

const editorEntry: OverlayEntry = { el: editorEl, close: closeEditor }

function openEditor(item: Item): void {
  editingId = item.id
  editingNew = false
  loadEditorData(item.data)
  editorRedoStack = []
  editorUndoBtn.disabled = false
  editorRedoBtn.disabled = true
  editorLabelBar.classList.add('hidden')
  syncEditorIcons()
  openOverlay(editorEntry)
  editorText.focus()
}

/** Opened from the add chooser; adopts the chooser's history entry. */
function openNewNote(): void {
  editingId = null
  editingNew = true
  editorDoc = { title: '', text: '' }
  editorTitle.value = ''
  editorText.innerHTML = ''
  renderEditorLabels()
  updateReminderRow()
  syncEditorIcons()
  editorRedoStack = []
  editorUndoBtn.disabled = true
  editorRedoBtn.disabled = true
  editorLabelBar.classList.add('hidden')
  openOverlay(editorEntry, false)
  editorText.focus()
}

const editorUndoBtn = document.getElementById('editor-undo') as HTMLButtonElement
const editorRedoBtn = document.getElementById('editor-redo') as HTMLButtonElement
let editorRedoStack: string[] = []

function syncEditorItem(data: string): void {
  const it = items.find((i) => i.id === editingId)
  if (it) it.data = data
}

editorUndoBtn.onclick = async () => {
  if (editingId === null) return
  const saved = await undoItem(editingId)
  if (saved === null) {
    editorUndoBtn.disabled = true
    return
  }
  editorRedoStack.push(encodeNote(noteFromFields()))
  loadEditorData(saved.data)
  syncEditorItem(saved.data)
  editorRedoBtn.disabled = false
}

editorRedoBtn.onclick = async () => {
  if (editingId === null) return
  const next = editorRedoStack.pop()
  if (next === undefined) {
    editorRedoBtn.disabled = true
    return
  }
  await updateItemData(editingId, next)
  loadEditorData(next)
  syncEditorItem(next)
  editorUndoBtn.disabled = false
}

editorLabelInput.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return
  const label = editorLabelInput.value.trim()
  if (!label) return
  const labels = editorDoc.labels ?? []
  if (!labels.some((l) => l.toLowerCase() === label.toLowerCase())) labels.push(label)
  editorDoc.labels = labels
  editorLabelInput.value = ''
  renderEditorLabels()
  queueEditorSave()
})

// Formatting toolbar. Tapping a button can move focus out of the editable
// body, so remember the last selection inside it and restore it first.
let noteRange: Range | null = null

document.addEventListener('selectionchange', () => {
  const sel = document.getSelection()
  if (!sel || sel.rangeCount === 0) return
  const range = sel.getRangeAt(0)
  if (editorText.contains(range.commonAncestorContainer)) noteRange = range.cloneRange()
})

function applyFormat(command: string, value?: string): void {
  editorText.focus()
  const sel = document.getSelection()
  if (noteRange && sel) {
    sel.removeAllRanges()
    sel.addRange(noteRange)
  }
  // Prefer <b>/<i>/<u> over style spans so the sanitiser keeps the markup.
  document.execCommand('styleWithCSS', false, 'false')
  document.execCommand(command, false, value)
  queueEditorSave()
}

for (const [id, command, value] of [
  ['fmt-bold', 'bold', undefined],
  ['fmt-italic', 'italic', undefined],
  ['fmt-underline', 'underline', undefined],
  ['fmt-ul', 'insertUnorderedList', undefined],
  ['fmt-ol', 'insertOrderedList', undefined],
  ['fmt-strike', 'strikeThrough', undefined],
  ['fmt-h1', 'formatBlock', 'h1'],
  ['fmt-h2', 'formatBlock', 'h2'],
  ['fmt-normal', 'formatBlock', 'div'],
  ['fmt-clear', 'removeFormat', undefined],
] as const) {
  const btn = document.getElementById(id)!
  btn.addEventListener('mousedown', (e) => e.preventDefault())
  btn.addEventListener('click', () => applyFormat(command, value))
}

/** Make sure the draft has a row, then return its id. */
async function ensureEditorItem(): Promise<number | null> {
  if (editingNew) await saveEditorNow()
  return editingId
}

function editedLabel(item?: Item): string {
  if (!item) return 'New note'
  if (Date.now() - item.updated_at < 60_000) return 'Edited just now'
  return `Edited at ${new Date(item.updated_at).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  })}`
}

function syncEditorIcons(): void {
  const it = editingId !== null ? items.find((i) => i.id === editingId) : undefined
  ;(document.getElementById('editor-pin') as HTMLButtonElement).style.opacity = it?.pinned ? '1' : '0.55'
  document
    .getElementById('editor-archive')!
    .setAttribute('aria-label', showArchived ? 'Restore from archive' : 'Archive')
}

async function toggleEditorPin(): Promise<void> {
  const id = await ensureEditorItem()
  if (id === null) return
  const it = items.find((i) => i.id === id)
  if (!it) return
  await setPinned(id, !it.pinned)
  syncEditorIcons()
  await refresh()
}

async function archiveEditorNote(): Promise<void> {
  const id = await ensureEditorItem()
  if (id === null) return
  await setArchived(id, !showArchived)
  hideEditor()
  consumeBack()
  await refresh()
}

document.getElementById('editor-pin')!.onclick = () => void toggleEditorPin()
document.getElementById('editor-archive')!.onclick = () => void archiveEditorNote()

const findBar = document.getElementById('editor-find')!
const findInput = document.getElementById('editor-find-input') as HTMLInputElement
let findHits: { node: Text; index: number }[] = []
let findPos = 0

function openFind(): void {
  findBar.classList.remove('hidden')
  findInput.focus()
  findInput.select()
}

function collectFind(query: string): void {
  findHits = []
  findPos = 0
  if (!query) return
  const needle = query.toLowerCase()
  const walker = document.createTreeWalker(editorText, NodeFilter.SHOW_TEXT)
  let n: Node | null
  while ((n = walker.nextNode())) {
    const text = (n.textContent ?? '').toLowerCase()
    let i = text.indexOf(needle)
    while (i !== -1) {
      findHits.push({ node: n as Text, index: i })
      i = text.indexOf(needle, i + needle.length)
    }
  }
  if (findHits.length) selectFindHit(0)
}

function selectFindHit(pos: number): void {
  if (!findHits.length) return
  findPos = (pos + findHits.length) % findHits.length
  const hit = findHits[findPos]
  const range = document.createRange()
  range.setStart(hit.node, hit.index)
  range.setEnd(hit.node, hit.index + findInput.value.trim().length)
  const sel = document.getSelection()
  if (sel) {
    sel.removeAllRanges()
    sel.addRange(range)
  }
  hit.node.parentElement?.scrollIntoView({ block: 'center' })
}

findInput.addEventListener('input', () => collectFind(findInput.value.trim()))
findInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault()
    selectFindHit(findPos + (e.shiftKey ? -1 : 1))
  }
})
document.getElementById('editor-find-close')!.onclick = () => {
  findBar.classList.add('hidden')
  findInput.value = ''
  findHits = []
  document.getSelection()?.removeAllRanges()
}

function openReminderPicker(): void {
  editorReminder.classList.remove('hidden')
  try {
    editorReminderInput.showPicker()
  } catch {
    editorReminderInput.focus()
    editorReminderInput.click()
  }
}

async function shareEditorNote(): Promise<void> {
  const doc = noteFromFields()
  const text = doc.title ? `${doc.title}\n\n${doc.text}` : doc.text
  const native = (window as unknown as { NotaNative?: { share?: (t: string) => void } }).NotaNative
  if (native?.share) native.share(text)
  else await copyText(text)
}

document.getElementById('editor-menu')!.onclick = () => {
  const current = editingId !== null ? items.find((i) => i.id === editingId) : undefined
  openActionMenu(
    'Note actions',
    [
      { label: 'Find in note', icon: 'search', run: openFind },
      { label: 'Reminder', icon: 'clock', run: openReminderPicker },
      {
        label: 'Make a copy',
        icon: 'copy',
        run: async () => {
          const id = await ensureEditorItem()
          if (id === null) return
          const it = items.find((i) => i.id === id)
          if (it) {
            await createItem(it.kind, it.data)
            await refresh()
          }
        },
      },
      { label: 'Send', icon: 'send', run: shareEditorNote },
      {
        label: 'Labels',
        icon: 'label',
        run: () => {
          editorLabelBar.classList.remove('hidden')
          editorLabelInput.focus()
        },
      },
      {
        label: 'Copy text',
        icon: 'text',
        run: () => {
          const doc = noteFromFields()
          return copyText(doc.title ? `${doc.title}\n\n${doc.text}` : doc.text)
        },
      },
      {
        label: 'Convert to list',
        icon: 'convert',
        run: async () => {
          const id = await ensureEditorItem()
          if (id === null) return
          const doc = noteFromFields()
          await convertItem(id, 'list', encodeList({ title: doc.title, rows: noteToRows(doc) }))
          hideEditor()
          consumeBack()
          await refresh()
        },
      },
      {
        label: 'Delete note',
        icon: 'trash',
        danger: true,
        divider: true,
        run: async () => {
          if (editingId === null) {
            // Draft never written: just discard it.
            hideEditor()
            consumeBack()
            return
          }
          if (!confirm('Move to Trash?')) return
          await trashItem(editingId)
          hideEditor()
          consumeBack()
          await refresh()
        },
      },
    ],
    document.getElementById('editor-menu')!,
    editedLabel(current),
  )
}

document.getElementById('editor-close')!.onclick = () => {
  void closeEditor()
  consumeBack()
}

// ---------------------------------------------------------------------------
// List page — To Do-style full-screen list.

let lpItem: Item | null = null
let lrows: ChecklistItem[] = []
let lpColour: number | null = null

const lpEl = document.getElementById('listpage')!
const lpTitle = document.getElementById('lp-title') as HTMLInputElement
const lpCount = document.getElementById('lp-count')!
const lpBodyEl = document.getElementById('lp-body')!
const lpRowsEl = document.getElementById('lp-rows')!
const lpDoneHead = document.getElementById('lp-done-head') as HTMLButtonElement
const lpDoneRowsEl = document.getElementById('lp-done-rows')!

// Colour picker lives between the back button and the title.
const lpColourBtn = h('button', 'cdot') as HTMLButtonElement
lpColourBtn.type = 'button'
lpColourBtn.title = 'List colour'
const lpPalette = h('div', 'palette')

function applyListColour(): void {
  lpColourBtn.style.background = lpColour === null ? 'transparent' : COLOURS[lpColour]
  lpColourBtn.classList.toggle('nocolour', lpColour === null)
}

lpColourBtn.onclick = () => lpPalette.classList.toggle('hidden')

COLOURS.forEach((c, i) => {
  const swatch = h('button', 'cdot') as HTMLButtonElement
  swatch.type = 'button'
  swatch.title = `Colour ${i + 1}`
  swatch.style.background = c
  swatch.onclick = () => {
    lpColour = lpColour === i ? null : i
    applyListColour()
    lpPalette.classList.add('hidden')
    void persistList()
  }
  lpPalette.append(swatch)
})
lpPalette.classList.add('hidden')
document.getElementById('listpage-header')!.insertBefore(lpColourBtn, lpTitle)
document.getElementById('listpage-header')!.insertBefore(lpPalette, lpCount)

async function persistList(): Promise<void> {
  if (!lpItem) return
  await saveList(lpItem, {
    title: lpTitle.value.trim(),
    rows: lrows,
    colour: lpColour ?? undefined,
  })
}

async function persistAndRerender(): Promise<void> {
  await persistList()
  renderListPage()
}

/** Always-visible reorder handle; its pointerdown starts a move at once. */
function gripButton(): HTMLButtonElement {
  const grip = h('button', 'grip') as HTMLButtonElement
  grip.type = 'button'
  grip.append(menuIcon('grip'))
  grip.setAttribute('aria-label', 'Reorder')
  grip.onclick = (e) => {
    e.preventDefault()
    e.stopPropagation()
  }
  return grip
}

function makeRowLine(row: ChecklistItem, i: number): HTMLElement {
  const line = h('label', 'row' + (row.indent === 1 ? ' sub' : '') + (row.done ? ' done' : ''))
  line.dataset.i = String(i)

  const box = h('input') as HTMLInputElement
  box.type = 'checkbox'
  const text = h('span')
  text.textContent = row.text

  if (selectionMode) {
    // Checkbox doubles as the selection marker; the whole row taps to toggle.
    line.classList.toggle('sel', selected.has(i))
    box.checked = selected.has(i)
    box.onchange = () => {
      if (selected.has(i)) selected.delete(i)
      else selected.add(i)
      line.classList.toggle('sel', selected.has(i))
      selCount.textContent = `${selected.size} selected`
    }
    line.append(gripButton(), box, text)
    return line
  }

  box.checked = row.done
  box.onchange = async () => {
    lrows[i].done = box.checked
    await persistAndRerender()
  }

  // Tap the task text to open its full-screen detail page.
  text.onclick = (e) => {
    e.preventDefault()
    openTaskPage(i)
  }

  line.append(gripButton(), box, text)
  if (row.due) line.append(...makeDueChip(row.due))
  // Starring moves the block to the top; unstarring leaves it in place.
  const star = h('button', 'starbtn' + (row.star ? ' on' : '')) as HTMLButtonElement
  star.type = 'button'
  star.append(menuIcon('star'))
  star.title = 'Favourite'
  star.onclick = async (e) => {
    e.preventDefault()
    lrows[i].star = !lrows[i].star
    if (lrows[i].star) starBlockAtTop(i)
    await persistAndRerender()
  }
  line.append(star)
  return line
}

/** Starring moves the block to the top; unstarring leaves it where it is. */
function starBlockAtTop(i: number): void {
  const next = withBlockAtTop(lrows, i)
  if (next === lrows) return
  lrows.length = 0
  lrows.push(...next)
}

function renderListPage(): void {
  lpRowsEl.innerHTML = ''
  lpDoneRowsEl.innerHTML = ''
  // Order whole blocks (task + its steps) as stored; star is a data move, not
  // a render sort, so unstarring can never make a row jump.
  const ordered = blocksOf(lrows).flat()
  let doneCount = 0
  for (const i of ordered) {
    const line = makeRowLine(lrows[i], i)
    if (lrows[i].done) {
      doneCount++
      lpDoneRowsEl.append(line)
    } else {
      lpRowsEl.append(line)
    }
  }
  lpCount.textContent = `${lrows.length - doneCount} of ${lrows.length}`
  lpDoneHead.hidden = doneCount === 0
  lpDoneHead.textContent = `▾ Completed · ${doneCount}`
  lpDoneHead.classList.toggle('collapsed', lpDoneRowsEl.hidden)
  if (lpDoneHead.classList.contains('collapsed')) lpDoneHead.textContent = `▸ Completed · ${doneCount}`
  lpEl.classList.toggle('selecting', selectionMode)
  if (selectionMode) selCount.textContent = `${selected.size} selected`
}

function openListPage(item: Item, pushOverlay = true): void {
  lpItem = item
  const doc = getList(item)
  // Hygiene: demote any orphaned steps left by older bugs.
  lrows = promoteOrphans(doc.rows)
  lpColour = doc.colour ?? null
  lpTitle.value = doc.title
  applyListColour()
  lpPalette.classList.add('hidden')
  syncListIcons()
  bakeStarOrderOnce()
  // Completed starts expanded: ticked items stay visible rather than looking
  // like they were deleted.
  lpDoneRowsEl.hidden = false
  renderListPage()
  if (pushOverlay) openOverlay(listEntry)
}

/**
 * Star used to float rows at render time. Order now lives in the data, so on
 * the first open of a list after this change, bake the order it was displayed
 * in: starred active blocks first, done rows untouched (they render in their
 * own section). One-shot per list; dragging a starred row down afterwards
 * must stick.
 */
function bakeStarOrderOnce(): void {
  if (!lpItem) return
  const key = `nota.starOrder.${lpItem.id}`
  if (localStorage.getItem(key)) return
  localStorage.setItem(key, '1')
  const natural: number[] = []
  for (let i = 0; i < lrows.length; i++) if (!lrows[i].done) natural.push(i)
  const active = blocksOf(lrows).filter((b) => !lrows[b[0]].done)
  const visual = [
    ...active.filter((b) => lrows[b[0]].star).flat(),
    ...active.filter((b) => !lrows[b[0]].star).flat(),
  ]
  if (visual.every((v, k) => v === natural[k])) return
  const baked = applyNewOrder(lrows, visual)
  lrows.length = 0
  lrows.push(...baked)
  void persistList()
}

function hideListPage(): void {
  lpItem = null
  lrows = []
  lpEl.classList.remove('open')
  popOverlay(listEntry)
}

async function closeListPage(): Promise<void> {
  closeSheet()
  if (lpItem) await persistList()
  hideListPage()
  await refresh()
}

const listEntry: OverlayEntry = { el: lpEl, close: closeListPage }

function syncListIcons(): void {
  ;(document.getElementById('lp-pin') as HTMLButtonElement).style.opacity = lpItem?.pinned ? '1' : '0.55'
  document
    .getElementById('lp-archive')!
    .setAttribute('aria-label', showArchived ? 'Restore from archive' : 'Archive')
}

document.getElementById('lp-pin')!.onclick = async () => {
  if (!lpItem) return
  await setPinned(lpItem.id, !lpItem.pinned)
  lpItem.pinned = lpItem.pinned ? 0 : 1
  syncListIcons()
  await refresh()
}

document.getElementById('lp-archive')!.onclick = async () => {
  if (!lpItem) return
  await persistList()
  await setArchived(lpItem.id, !showArchived)
  hideListPage()
  consumeBack()
  await refresh()
}

document.getElementById('lp-menu')!.onclick = () => {
  if (!lpItem) return
  const item = lpItem
  openActionMenu(lpTitle.value.trim() || 'Untitled list', [
    {
      label: 'Copy as text',
      icon: 'text',
      run: () => copyText(listToText({ title: lpTitle.value.trim(), rows: lrows })),
    },
    {
      label: 'Make a copy',
      icon: 'copy',
      run: async () => {
        await persistList()
        await createItem(
          'list',
          encodeList({ title: lpTitle.value.trim(), rows: lrows, colour: lpColour ?? undefined }),
        )
        await refresh()
      },
    },
    {
      label: 'Convert to note',
      icon: 'convert',
      run: async () => {
        await persistList()
        await convertItem(item.id, 'note', encodeNote(listToNote({ title: lpTitle.value.trim(), rows: lrows })))
        hideListPage()
        consumeBack()
        await refresh()
      },
    },
    {
      label: 'Delete list',
      icon: 'trash',
      danger: true,
      divider: true,
      run: async () => {
        if (!confirm('Move to Trash?')) return
        await trashItem(item.id)
        hideListPage()
        consumeBack()
        await refresh()
      },
    },
  ], document.getElementById('lp-menu')!)
}

document.getElementById('lp-close')!.onclick = () => {
  void closeListPage()
  consumeBack()
}

lpTitle.onchange = () => void persistList()

lpDoneHead.onclick = () => {
  lpDoneRowsEl.hidden = !lpDoneRowsEl.hidden
  renderListPage()
}

// --- Add-task sheet, opened by the FAB ---

const lpFab = document.getElementById('lp-fab')!
const lpSheet = document.getElementById('lp-sheet')!

function closeSheet(): void {
  lpSheet.classList.add('hidden')
}

lpFab.onclick = () => {
  lpSheet.classList.remove('hidden')
  history.pushState({ layer: 'sheet' }, '')
  ;(document.getElementById('lp-add') as HTMLInputElement).focus()
}

document.getElementById('lp-sheet-close')!.onclick = () => {
  closeSheet()
  consumeBack()
}

document.getElementById('lp-addbar')!.addEventListener('submit', async (e) => {
  e.preventDefault()
  const addInput = document.getElementById('lp-add') as HTMLInputElement
  const text = addInput.value.trim()
  if (!text || !lpItem) return
  // New tasks go straight to the top of the list.
  lrows.unshift({ text, done: false, indent: 0 })
  addInput.value = ''
  await persistAndRerender()
  lpBodyEl.scrollTop = 0 // the new task is at the top; show it
  closeSheet()
  consumeBack()
})

// --- Selection mode: long-press a row (release without moving) to enter it.

let selectionMode = false
const selected = new Set<number>()
const selCount = document.getElementById('sel-count')!

function enterSelection(firstIndex: number): void {
  selectionMode = true
  selected.clear()
  selected.add(firstIndex)
  history.pushState({ layer: 'sel' }, '')
  renderListPage()
}

function exitSelection(): void {
  if (!selectionMode) return
  selectionMode = false
  selected.clear()
  renderListPage()
}

document.getElementById('sel-exit')!.onclick = () => {
  exitSelection()
  consumeBack()
}

document.getElementById('sel-complete')!.onclick = async () => {
  for (const i of selected) lrows[i].done = true
  selectionMode = false
  selected.clear()
  await persistAndRerender()
}

document.getElementById('sel-delete')!.onclick = async () => {
  // Splice from the bottom so indexes stay valid; orphaned steps demote.
  for (const i of [...selected].sort((a, b) => b - a)) lrows.splice(i, 1)
  const kept = promoteOrphans(lrows)
  lrows.length = 0
  lrows.push(...kept)
  selectionMode = false
  selected.clear()
  await persistAndRerender()
}

/** Swipe-right menu for a task row. */
function openRowMenu(i: number, anchor?: HTMLElement): void {
  const row = lrows[i]
  if (!row) return
  openActionMenu(row.text || 'Task', [
    {
      label: row.star ? 'Remove star' : 'Star',
      icon: 'star',
      run: async () => {
        const idx = lrows.indexOf(row)
        if (idx === -1) return
        row.star = !row.star
        if (row.star) starBlockAtTop(idx)
        await persistAndRerender()
      },
    },
    {
      label: 'Delete',
      icon: 'trash',
      danger: true,
      divider: true,
      run: async () => {
        const idx = lrows.indexOf(row)
        if (idx === -1) return
        lrows.splice(idx, 1)
        const kept = promoteOrphans(lrows)
        lrows.length = 0
        lrows.push(...kept)
        await persistAndRerender()
      },
    },
  ], anchor)
}

// --- Task detail page ---
// Pages stack: tapping a step opens its own detail page over the parent's.

const taskStack: number[] = []
const tpEl = document.getElementById('taskpage')!
const tpListName = document.getElementById('tp-listname')!
const tpDone = document.getElementById('tp-done') as HTMLInputElement
const tpTitle = document.getElementById('tp-title') as HTMLInputElement
const tpStar = document.getElementById('tp-star') as HTMLButtonElement
const tpDue = document.getElementById('tp-due') as HTMLInputElement
const tpDueLabel = document.getElementById('tp-due-label')!
const tpDueClear = document.getElementById('tp-due-clear') as HTMLButtonElement
const tpNote = document.getElementById('tp-note') as HTMLTextAreaElement
const tpStepsEl = document.getElementById('tp-steps')!
const tpAddStepRow = document.getElementById('tp-addstep-row')!
const tpPromote = document.getElementById('tp-promote') as HTMLButtonElement

function stepBlockEnd(i: number): number {
  let end = i + 1
  while (end < lrows.length && lrows[end].indent === 1) end++
  return end
}

/** Block index groups: each task with the steps that follow it. */
function blocksOf(rows: ChecklistItem[]): number[][] {
  const blocks: number[][] = []
  for (let i = 0; i < rows.length; ) {
    let end = i + 1
    while (end < rows.length && rows[end].indent === 1) end++
    blocks.push(Array.from({ length: end - i }, (_, k) => i + k))
    i = end
  }
  return blocks
}

function tpIndex(): number | null {
  return taskStack.length ? taskStack[taskStack.length - 1] : null
}

function renderTaskPage(): void {
  const i = tpIndex()
  if (i === null || !lpItem) return
  const row = lrows[i]
  tpListName.textContent = lpTitle.value || 'Untitled list'
  tpDone.checked = row.done
  tpTitle.value = row.text
  tpStar.textContent = row.star ? '★' : '☆'
  tpStar.classList.toggle('on', !!row.star)
  tpDue.value = row.due ? epochToLocalInput(row.due) : ''
  tpDueLabel.textContent = row.due ? `⏰ ${dueLabel(row.due)}` : 'Add due date'
  tpDueLabel.classList.toggle('dim', !row.due)
  tpDueClear.hidden = !row.due
  tpNote.value = row.note ?? ''

  // Steps are one level deep: a step's own page has no steps section.
  const isStep = row.indent === 1
  tpStepsEl.hidden = isStep
  tpAddStepRow.hidden = isStep
  tpPromote.hidden = !isStep

  tpStepsEl.innerHTML = ''
  for (let k = i + 1; k < lrows.length && lrows[k].indent === 1; k++) {
    const step = lrows[k]
    const line = h('label', 'trow step' + (step.done ? ' done' : ''))
    const box = h('input') as HTMLInputElement
    box.type = 'checkbox'
    box.checked = step.done
    box.onchange = async () => {
      lrows[k].done = box.checked
      await persistList()
    }
    const text = h('span')
    text.textContent = step.text
    // Tapping a step opens its own detail page, To Do-style.
    text.onclick = (e) => {
      e.preventDefault()
      openTaskPage(k)
    }
    line.append(box, text)
    tpStepsEl.append(line)
  }
}

function openTaskPage(i: number): void {
  taskStack.push(i)
  tpRedoStack = []
  tpUndoBtn.disabled = false
  tpRedoBtn.disabled = true
  renderTaskPage()
  openOverlay(taskEntry)
}

// Undo/redo on the task page works on the whole list document, since tasks,
// steps, notes and due dates all live in that one JSON blob.
const tpUndoBtn = document.getElementById('tp-undo') as HTMLButtonElement
const tpRedoBtn = document.getElementById('tp-redo') as HTMLButtonElement
let tpRedoStack: string[] = []

async function reloadListDoc(): Promise<void> {
  if (!lpItem) return
  const fresh = (await loadItems(showArchived)).find((it) => it.id === lpItem!.id)
  if (fresh) {
    lpItem = fresh
    lrows = getList(fresh).rows
  }
  renderTaskPage()
}

tpUndoBtn.onclick = async () => {
  if (!lpItem) return
  const saved = await undoItem(lpItem.id)
  if (saved === null) {
    tpUndoBtn.disabled = true
    return
  }
  if (saved.kind === 'note') {
    // Undoing across a conversion restored a note: leave the list view and
    // consume the entries the task and list pages pushed.
    const steps = taskStack.length + 1
    while (taskStack.length) {
      taskStack.pop()
      popOverlay(taskEntry)
    }
    hideListPage()
    for (let k = 0; k < steps; k++) consumeBack()
    await refresh()
    return
  }
  tpRedoStack.push(JSON.stringify({ title: lpTitle.value.trim(), rows: lrows, colour: lpColour ?? undefined }))
  await reloadListDoc()
  tpRedoBtn.disabled = false
}

tpRedoBtn.onclick = async () => {
  if (!lpItem) return
  const next = tpRedoStack.pop()
  if (next === undefined) {
    tpRedoBtn.disabled = true
    return
  }
  await updateItemData(lpItem.id, next)
  await reloadListDoc()
  tpUndoBtn.disabled = false
}

async function closeTaskPage(): Promise<void> {
  const i = tpIndex()
  if (i === null) return
  // Rename if changed; empty reverts. Note saves on blur, but persist here
  // too so nothing is lost if the field never blurred.
  const t = tpTitle.value.trim()
  if (t) lrows[i].text = t
  const note = tpNote.value.trim()
  lrows[i].note = note || undefined
  await persistList()
  taskStack.pop()
  popOverlay(taskEntry)
  if (taskStack.length) {
    renderTaskPage()
  } else {
    tpEl.classList.remove('open')
    await persistAndRerender()
  }
}

const taskEntry: OverlayEntry = { el: tpEl, close: closeTaskPage }

document.getElementById('tp-close')!.onclick = () => {
  void closeTaskPage()
  consumeBack()
}

tpDone.onchange = async () => {
  const i = tpIndex()
  if (i === null) return
  lrows[i].done = tpDone.checked
  await persistList()
}

tpTitle.onchange = async () => {
  const i = tpIndex()
  if (i === null) return
  const t = tpTitle.value.trim()
  if (t) lrows[i].text = t
  else tpTitle.value = lrows[i].text
  await persistList()
}

tpStar.onclick = async () => {
  const i = tpIndex()
  if (i === null) return
  lrows[i].star = !lrows[i].star
  if (lrows[i].star && lrows[i].indent === 0) {
    // Starring moves the block to the top; follow it so the page and its
    // steps keep pointing at the same rows.
    starBlockAtTop(i)
    taskStack[taskStack.length - 1] = 0
    renderTaskPage()
  } else {
    tpStar.textContent = lrows[i].star ? '★' : '☆'
    tpStar.classList.toggle('on', !!lrows[i].star)
  }
  await persistList()
}

tpDue.onchange = async () => {
  const i = tpIndex()
  if (i === null) return
  lrows[i].due = tpDue.value ? new Date(tpDue.value).getTime() : undefined
  tpDueLabel.textContent = lrows[i].due ? `⏰ ${dueLabel(lrows[i].due!)}` : 'Add due date'
  tpDueLabel.classList.toggle('dim', !lrows[i].due)
  tpDueClear.hidden = !tpDue.value
  await persistList()
}

tpDueClear.onclick = async (e) => {
  e.preventDefault()
  const i = tpIndex()
  if (i === null) return
  lrows[i].due = undefined
  tpDue.value = ''
  tpDueLabel.textContent = 'Add due date'
  tpDueLabel.classList.add('dim')
  tpDueClear.hidden = true
  await persistList()
}

tpNote.onblur = async () => {
  const i = tpIndex()
  if (i === null) return
  const note = tpNote.value.trim()
  lrows[i].note = note || undefined
  await persistList()
}

// Same autosave for a task's note.
let tpNoteTimer: number | null = null
tpNote.addEventListener('input', () => {
  if (tpNoteTimer) clearTimeout(tpNoteTimer)
  tpNoteTimer = window.setTimeout(() => {
    tpNoteTimer = null
    const i = tpIndex()
    if (i === null) return
    lrows[i].note = tpNote.value.trim() || undefined
    void persistList()
  }, 500)
})

document.getElementById('tp-addstep')!.addEventListener('keydown', async (e) => {
  const i = tpIndex()
  if (i === null || e.key !== 'Enter') return
  const input = e.target as HTMLInputElement
  const text = input.value.trim()
  if (!text) return
  lrows.splice(stepBlockEnd(i), 0, { text, done: false, indent: 1 })
  input.value = ''
  await persistList()
  renderTaskPage()
})

document.getElementById('tp-delete')!.onclick = async () => {
  const i = tpIndex()
  if (i === null) return
  // Deleting a task takes its step block with it.
  lrows.splice(i, stepBlockEnd(i) - i)
  taskStack.pop()
  popOverlay(taskEntry)
  await persistList()
  if (taskStack.length) {
    renderTaskPage()
  } else {
    tpEl.classList.remove('open')
    await persistAndRerender()
  }
  consumeBack()
}

// Promote a step to a full task: it stops travelling with its old parent.
tpPromote.onclick = async () => {
  const i = tpIndex()
  if (i === null) return
  lrows[i].indent = 0
  // Park it just after its parent's block, alongside its former siblings.
  let parent = i - 1
  while (parent >= 0 && lrows[parent].indent === 1) parent--
  const [row] = lrows.splice(i, 1)
  const dest = parent >= 0 ? stepBlockEnd(parent) : lrows.length
  lrows.splice(dest, 0, row)
  await persistList()
  taskStack.pop()
  popOverlay(taskEntry)
  if (taskStack.length) {
    renderTaskPage()
  } else {
    tpEl.classList.remove('open')
    await persistAndRerender()
  }
  consumeBack()
}

function epochToLocalInput(ms: number): string {
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

function dueLabel(ms: number): string {
  const d = new Date(ms)
  const now = new Date()
  const day = (x: Date) => `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`
  const p = (n: number) => String(n).padStart(2, '0')
  const hm = `${p(d.getHours())}:${p(d.getMinutes())}`
  let label: string
  if (day(d) === day(now)) label = `Today ${hm}`
  else if (day(d) === day(new Date(now.getTime() + 86400000))) label = `Tomorrow ${hm}`
  else label = `${d.getDate()} ${d.toLocaleString('en-GB', { month: 'short' })}${hm === '00:00' ? '' : ` ${hm}`}`
  return label
}

function makeDueChip(due: number): HTMLElement[] {
  const chip = h('span', 'due' + (due < Date.now() ? ' overdue' : ''))
  chip.textContent = `⏰ ${dueLabel(due)}`
  return [chip]
}


// Long-press (450ms) anywhere on a task row: the row lifts, but nothing is
// committed yet. Moving the finger clearly from there starts a drag; letting
// go without moving enters selection mode. In selection mode, a drag gathers
// every selected block and moves the set as one. Listeners attach once and
// read module state, so they survive re-renders of the container's children.
//
// The lift is the intermediate state: a hold on its own is ambiguous between
// "select" and "move", so neither mode engages until the finger resolves it.
let drag: {
  id: number
  lastY: number
  grabOffset: number
  blockH: number
  block: HTMLElement[]
  swaps: number
} | null = null
let lift: {
  id: number
  row: HTMLElement
  index: number
  y0: number
  group: boolean
} | null = null
let pressTimer: number | null = null
let pressOrigin: { x: number; y: number } | null = null
let pressRow: HTMLElement | null = null
// A long-press ends with a synthetic click; it must not toggle the selection
// it just created.
let suppressClick = false

function blockFrom(first: HTMLElement): HTMLElement[] {
  const out = [first]
  const els = Array.from(lpRowsEl.children) as HTMLElement[]
  for (let k = els.indexOf(first) + 1; k < els.length; k++) {
    if (!els[k].classList.contains('sub')) break
    out.push(els[k])
  }
  return out
}

/**
 * Selection-mode drag: every selected row (a task carries its steps) is moved
 * into one contiguous block where the grabbed row sat, preserving visual
 * order, so the single-block drag engine can move the whole selection.
 */
function gatherSelected(row: HTMLElement): HTMLElement[] | null {
  if (!selected.has(Number(row.dataset.i))) return null
  const wanted = new Set<number>()
  for (const i of selected) {
    const r = lrows[i]
    if (!r) continue
    wanted.add(i)
    if (r.indent === 0) {
      for (let k = i + 1; k < lrows.length && lrows[k].indent === 1; k++) wanted.add(k)
    }
  }
  const block = (Array.from(lpRowsEl.children) as HTMLElement[]).filter((el) =>
    wanted.has(Number(el.dataset.i)),
  )
  if (!block.length) return null
  const marker = document.createComment('drag')
  row.before(marker)
  // Reverse order: each insert lands directly after the marker.
  for (let k = block.length - 1; k >= 0; k--) marker.after(block[k])
  marker.remove()
  return block
}

// Position the block so its top sits at desiredTop (viewport coords),
// measured fresh with transforms cleared — no drift, margins included.
function placeBlock(block: HTMLElement[], desiredTop: number): void {
  block.forEach((b) => (b.style.transform = ''))
  const naturalTop = block[0].getBoundingClientRect().top
  const dy = desiredTop - naturalTop
  if (dy !== 0) block.forEach((b) => (b.style.transform = `translateY(${dy}px)`))
}

function startDrag(id: number, row: HTMLElement, y: number, group = false): void {
  const block = (group && gatherSelected(row)) || blockFrom(row)
  block.forEach((b) => b.classList.add('dragging'))
  block.forEach((b) => (b.style.transform = ''))
  const firstTop = block[0].getBoundingClientRect().top
  const lastBottom = block[block.length - 1].getBoundingClientRect().bottom
  drag = {
    id,
    lastY: y,
    grabOffset: y - firstTop,
    blockH: lastBottom - firstTop,
    block,
    swaps: 0,
  }
  try {
    row.setPointerCapture(id)
  } catch {
    // capture is best-effort; drag still works without it
  }
}

function moveDrag(e: PointerEvent): void {
  if (!drag) return
  const y = e.clientY
  const desiredTop = y - drag.grabOffset
  // Only swap in the direction the finger is moving. Without this the two
  // branches can undo each other forever and lock the renderer.
  const dir = Math.sign(y - drag.lastY)
  drag.lastY = y

  // Auto-scroll the list when dragging near its edges.
  const bodyRect = lpBodyEl.getBoundingClientRect()
  if (y < bodyRect.top + 56) lpBodyEl.scrollTop -= 8
  else if (y > bodyRect.bottom - 56) lpBodyEl.scrollTop += 8

  // Swap while the dragged block passes a neighbour's midpoint. All rects
  // are read with transforms cleared, then the block is re-anchored exactly.
  let guard = 0
  for (; guard < 200; guard++) {
    placeBlock(drag.block, desiredTop)
    const cur = Array.from(lpRowsEl.children) as HTMLElement[]
    const fi = cur.indexOf(drag.block[0])
    const li = fi + drag.block.length - 1
    const below = cur[li + 1]
    const above = cur[fi - 1]
    const desiredBottom = desiredTop + drag.blockH
    if (below && dir > 0) {
      const nRect = below.getBoundingClientRect()
      if (desiredBottom > nRect.top + nRect.height / 2) {
        below.after(...drag.block)
        drag.swaps++
        continue
      }
    }
    if (above && dir < 0) {
      const aRect = above.getBoundingClientRect()
      if (desiredTop < aRect.top + aRect.height / 2) {
        above.before(...drag.block)
        drag.swaps++
        continue
      }
    }
    break
  }
  placeBlock(drag.block, desiredTop)
}

/** Commit the DOM's current row order to lrows. */
function applyDomOrder(): void {
  const order = (Array.from(lpRowsEl.children) as HTMLElement[]).map((el) => Number(el.dataset.i))
  const next = applyNewOrder(lrows, order)
  lrows.length = 0
  lrows.push(...next)
}

function finishDrag(save: boolean): void {
  if (!drag) return
  drag.block.forEach((b) => {
    b.classList.remove('dragging')
    b.style.transform = ''
  })
  const swapped = save && drag.swaps > 0
  drag = null
  if (swapped) {
    applyDomOrder()
    if (selectionMode) {
      // Reordering is a move, not a selection: disengage selection mode and
      // consume the history entry the hold pushed.
      selectionMode = false
      selected.clear()
      consumeBack()
    }
    void persistAndRerender()
    return
  }
  // Released without a reorder. A gathered selection must un-clump; selection
  // mode itself stays on.
  if (selectionMode) renderListPage()
}

lpRowsEl.addEventListener('contextmenu', (e) => e.preventDefault())

// The click that follows a long-press must not toggle the row it selected.
lpRowsEl.addEventListener(
  'click',
  (e) => {
    if (!suppressClick) return
    suppressClick = false
    e.preventDefault()
    e.stopPropagation()
  },
  true,
)

lpRowsEl.addEventListener('pointerdown', (e) => {
  if (drag || lift) return
  suppressClick = false
  const target = e.target as HTMLElement
  const row = target.closest('.row') as HTMLElement | null
  if (!row) return
  // In selection mode only a selected row starts the group drag; an
  // unselected row is a plain tap-to-select.
  if (selectionMode && !selected.has(Number(row.dataset.i))) return
  if (target.closest('.grip')) {
    // The handle moves the block immediately, with no hold.
    e.preventDefault()
    suppressClick = true
    window.setTimeout(() => {
      suppressClick = false
    }, 400)
    startDrag(e.pointerId, row, e.clientY, selectionMode)
    try {
      navigator.vibrate(10)
    } catch {
      // vibration unsupported; the drag still starts
    }
    return
  }
  if (target.closest('button, input, textarea')) return
  pressOrigin = { x: e.clientX, y: e.clientY }
  pressRow = row
  pressTimer = window.setTimeout(() => {
    pressTimer = null
    suppressClick = true
    lift = { id: e.pointerId, row, index: Number(row.dataset.i), y0: e.clientY, group: selectionMode }
    row.classList.add('lifted')
    try {
      navigator.vibrate(15)
    } catch {
      // vibration unsupported; the lift still shows
    }
  }, 450)
})

// Movement from the lift point that clearly means "move", not "hold".
const LIFT_SLOP = 10

lpRowsEl.addEventListener('pointermove', (e) => {
  if (lift && e.pointerId === lift.id) {
    if (Math.abs(e.clientY - lift.y0) <= LIFT_SLOP) return
    // Past the slop: commit to a drag from the lift point so the row does not
    // jump under the finger.
    e.preventDefault()
    const l = lift
    lift = null
    l.row.classList.remove('lifted')
    startDrag(l.id, l.row, l.y0, l.group)
    moveDrag(e)
    return
  }
  if (drag && e.pointerId === drag.id) {
    e.preventDefault()
    moveDrag(e)
    return
  }
  if (!pressOrigin) return
  const dx = e.clientX - pressOrigin.x
  const dy = e.clientY - pressOrigin.y
  // Swipe right on a row opens its action sheet, unless selection is governing
  // the page or a drag has already engaged.
  if (!selectionMode && dx > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) {
    const row = pressRow
    if (lift) {
      lift.row.classList.remove('lifted')
      lift = null
    }
    if (pressTimer) {
      clearTimeout(pressTimer)
      pressTimer = null
    }
    pressOrigin = null
    pressRow = null
    suppressClick = true
    window.setTimeout(() => {
      suppressClick = false
    }, 400)
    if (row) openRowMenu(Number(row.dataset.i), row)
    return
  }
  // Finger drifted before the hold completed: that's a scroll, not a press.
  if (pressTimer && Math.hypot(dx, dy) > 12) {
    clearTimeout(pressTimer)
    pressTimer = null
  }
})

// Native touch scrolling must not fight a lift or an engaged drag.
lpRowsEl.addEventListener('touchmove', (e) => {
  if (drag || lift) e.preventDefault()
}, { passive: false })

lpRowsEl.addEventListener('pointerup', (e) => {
  if (pressTimer) {
    clearTimeout(pressTimer)
    pressTimer = null
  }
  pressOrigin = null
  pressRow = null
  if (lift && e.pointerId === lift.id) {
    const l = lift
    lift = null
    l.row.classList.remove('lifted')
    // Letting go without moving commits to selection mode.
    if (!selectionMode) enterSelection(l.index)
    return
  }
  if (drag && e.pointerId === drag.id) finishDrag(true)
})

lpRowsEl.addEventListener('pointercancel', () => {
  if (pressTimer) {
    clearTimeout(pressTimer)
    pressTimer = null
  }
  pressOrigin = null
  pressRow = null
  if (lift) {
    lift.row.classList.remove('lifted')
    lift = null
  }
  if (drag) finishDrag(false)
})

// ---------------------------------------------------------------------------
// Home feed

function noteCard(item: Item): HTMLElement {
  const doc = getNote(item)
  const card = h('div', 'card note')
  if (item.pinned) {
    const pin = h('span', 'pin-mark')
    pin.append(menuIcon('pin'))
    card.append(pin)
  }
  const view = h('div', 'note-view')
  const heading = doc.title || (doc.html ? '' : noteHeading(doc))
  if (heading) {
    const title = h('div', 'note-title')
    title.textContent = heading
    view.append(title)
  }
  if (doc.html) {
    const body = h('div', 'note-body')
    body.innerHTML = sanitiseNoteHtml(doc.html)
    view.append(body)
  } else {
    const preview = notePreview(doc)
    if (preview) {
      const body = h('div', 'note-body')
      body.textContent = preview
      view.append(body)
    }
  }
  if (doc.labels?.length) {
    const labelRow = h('div', 'label-row')
    for (const label of doc.labels) {
      const chip = h('button', 'label-chip') as HTMLButtonElement
      chip.type = 'button'
      chip.textContent = label
      chip.onclick = (e) => {
        e.stopPropagation()
        searchInput.value = label
        query = label.toLowerCase()
        render()
      }
      labelRow.append(chip)
    }
    view.append(labelRow)
  }
  if (doc.remindAt !== undefined) {
    const chip = h('span', 'due note-remind')
    chip.textContent = `⏰ ${dueLabel(doc.remindAt)}`
    view.append(chip)
  }
  card.dataset.item = String(item.id)
  if (!trashMode) view.onclick = () => openEditor(item)
  card.append(view, cardMenuButton(item))
  return card
}

function listSummaryCard(item: Item): HTMLElement {
  const doc = getList(item)
  const card = h('div', 'card sum')
  const view = h('div', 'sum-view')
  const title = h('div', 'sum-title')
  const dot = h('span', 'cdot')
  if (doc.colour !== undefined) dot.style.background = COLOURS[doc.colour]
  else dot.classList.add('nocolour')
  const name = h('span')
  name.textContent = doc.title || 'Untitled list'
  title.append(dot, name)
  const done = doc.rows.filter((r) => r.done).length
  const count = h('div', 'sum-count')
  count.textContent = `${done} of ${doc.rows.length} done`
  view.append(title, count)
  card.dataset.item = String(item.id)
  if (!trashMode) view.onclick = () => openListPage(item)
  card.append(view, cardMenuButton(item))
  return card
}

function itemTitle(item: Item): string {
  if (item.kind === 'note') {
    const doc = getNote(item)
    return doc.title || noteHeading(doc) || 'Note'
  }
  return getList(item).title || 'Untitled list'
}

function cardMenuButton(item: Item): HTMLButtonElement {
  const b = h('button', 'card-menu') as HTMLButtonElement
  b.type = 'button'
  b.textContent = '⋮'
  b.setAttribute('aria-label', 'More')
  b.onclick = (e) => {
    e.stopPropagation()
    openItemMenu(item, b)
  }
  return b
}

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    return
  } catch {
    // clipboard API can be unavailable in the webview; fall back below
  }
  const ta = document.createElement('textarea')
  ta.value = text
  document.body.append(ta)
  ta.select()
  document.execCommand('copy')
  ta.remove()
}

function noteToRows(doc: NoteDoc): ChecklistItem[] {
  return doc.text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((text) => ({ text, done: false, indent: 0 }))
}

function listToLines(doc: ListDoc): string {
  return doc.rows.map((r) => `${r.indent === 1 ? '  ' : ''}${r.done ? '[x] ' : ''}${r.text}`).join('\n')
}

function listToText(doc: ListDoc): string {
  return [doc.title, listToLines(doc)].filter(Boolean).join('\n')
}

function listToNote(doc: ListDoc): NoteDoc {
  return { title: doc.title, text: listToLines(doc) }
}

async function convertItemKind(item: Item, to: 'note' | 'list'): Promise<void> {
  if (to === 'list') {
    const doc = getNote(item)
    await convertItem(item.id, 'list', encodeList({ title: doc.title, rows: noteToRows(doc) }))
  } else {
    await convertItem(item.id, 'note', encodeNote(listToNote(getList(item))))
  }
  await refresh()
}

function openItemMenu(item: Item, anchor?: HTMLElement): void {
  if (trashMode) {
    openActionMenu(itemTitle(item), [
      {
        label: 'Restore',
        icon: 'restore',
        run: async () => {
          await restoreItem(item.id)
          await refresh()
        },
      },
      {
        label: 'Delete forever',
        icon: 'trash',
        danger: true,
        divider: true,
        run: async () => {
          if (confirm('Delete permanently? This cannot be undone.')) {
            await purgeItem(item.id)
            await refresh()
          }
        },
      },
    ], anchor)
    return
  }
  const actions: MenuAction[] = [
    {
      label: item.pinned ? 'Unpin' : 'Pin',
      icon: 'pin',
      run: async () => {
        await setPinned(item.id, !item.pinned)
        await refresh()
      },
    },
    {
      label: showArchived ? 'Restore from archive' : 'Archive',
      icon: showArchived ? 'unarchive' : 'archive',
      run: async () => {
        await setArchived(item.id, !showArchived)
        await refresh()
      },
    },
  ]
  if (item.kind === 'note') {
    const doc = getNote(item)
    actions.push({
      label: 'Copy text',
      icon: 'text',
      run: () => copyText(doc.title ? `${doc.title}\n\n${doc.text}` : doc.text),
    })
    actions.push({ label: 'Convert to list', icon: 'convert', run: () => convertItemKind(item, 'list') })
  } else {
    actions.push({ label: 'Convert to note', icon: 'convert', run: () => convertItemKind(item, 'note') })
    actions.push({ label: 'Copy as text', icon: 'text', run: () => copyText(listToText(getList(item))) })
  }
  actions.push({
    label: 'Make a copy',
    icon: 'copy',
    run: async () => {
      await createItem(item.kind, item.data)
      await refresh()
    },
  })
  actions.push({
    label: 'Delete',
    icon: 'trash',
    danger: true,
    divider: true,
    run: async () => {
      await trashItem(item.id)
      await refresh()
    },
  })
  openActionMenu(itemTitle(item), actions, anchor)
}

// Swipe a card right to open its ⋮ sheet.
let cardSwipe: { id: number; x0: number; y0: number; item: Item; el: HTMLElement; fired: boolean } | null = null
let suppressCardClick = false

cards.addEventListener(
  'click',
  (e) => {
    if (!suppressCardClick) return
    suppressCardClick = false
    e.preventDefault()
    e.stopPropagation()
  },
  true,
)

cards.addEventListener('pointerdown', (e) => {
  if ((e.target as HTMLElement).closest('button, input, textarea')) return
  const card = (e.target as HTMLElement).closest('.card') as HTMLElement | null
  if (!card) return
  const item = items.find((it) => String(it.id) === card.dataset.item)
  if (!item) return
  cardSwipe = { id: e.pointerId, x0: e.clientX, y0: e.clientY, item, el: card, fired: false }
})

document.addEventListener('pointermove', (e) => {
  if (!cardSwipe || e.pointerId !== cardSwipe.id || cardSwipe.fired) return
  const dx = e.clientX - cardSwipe.x0
  const dy = e.clientY - cardSwipe.y0
  if (dx > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) {
    cardSwipe.fired = true
    suppressCardClick = true
    window.setTimeout(() => {
      suppressCardClick = false
    }, 400)
    openItemMenu(cardSwipe.item, cardSwipe.el)
  }
})

document.addEventListener('pointerup', (e) => {
  if (cardSwipe && e.pointerId === cardSwipe.id) cardSwipe = null
})
document.addEventListener('pointercancel', () => {
  cardSwipe = null
})

function matchesQuery(item: Item, q: string): boolean {
  if (!q) return true
  if (item.kind === 'note') {
    const doc = getNote(item)
    return `${doc.title}\n${doc.text}\n${(doc.labels ?? []).join(' ')}`.toLowerCase().includes(q)
  }
  const doc = getList(item)
  const rows = doc.rows.map((r) => `${r.text} ${r.note ?? ''}`).join('\n')
  return `${doc.title}\n${rows}`.toLowerCase().includes(q)
}

function render(): void {
  cards.innerHTML = ''
  const visible = query ? items.filter((it) => matchesQuery(it, query)) : items
  if (visible.length === 0) {
    const empty = h('div', 'empty')
    empty.textContent = query
      ? 'No matches.'
      : trashMode
        ? 'Trash is empty.'
        : showArchived
          ? 'Archive is empty.'
          : 'Nothing yet. Tap ＋ to add.'
    cards.append(empty)
    return
  }
  for (const item of visible) {
    cards.append(item.kind === 'note' ? noteCard(item) : listSummaryCard(item))
  }
}

// --- Search: filters the loaded feed (notes, list titles and task text). ---

const searchInput = document.getElementById('search') as HTMLInputElement
let query = ''

searchInput.addEventListener('input', () => {
  query = searchInput.value.trim().toLowerCase()
  render()
})

// --- Add chooser: the ＋ in the chips row asks note or list. ---

const newSheetEl = document.getElementById('newsheet')!

function closeNewSheet(): void {
  newSheetEl.classList.remove('open')
  popOverlay(newSheetEntry)
}

const newSheetEntry: OverlayEntry = { el: newSheetEl, close: closeNewSheet }

document.getElementById('add-btn')!.onclick = () => openOverlay(newSheetEntry)

document.getElementById('new-close')!.onclick = () => {
  closeNewSheet()
  consumeBack()
}

// Note/list adopt the chooser's history entry: calling back() and push() in
// the same tick races.
document.getElementById('new-note')!.onclick = () => {
  closeNewSheet()
  openNewNote()
}

document.getElementById('new-list')!.onclick = () => {
  closeNewSheet()
  void createEmptyList()
}

async function createEmptyList(): Promise<void> {
  const id = await createItem('list', encodeList({ title: '', rows: [] }))
  await refresh()
  const item = id !== null ? items.find((it) => it.id === id) : undefined
  if (!item) return
  // The page isn't open yet, so render first, then take over the chooser's
  // history entry.
  openListPage(item, false)
  openOverlay(listEntry, false)
  lpTitle.focus()
}

// The widget can write to the db while we're backgrounded; reload on return.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return
  void (async () => {
    if (lpItem) {
      const fresh = (await loadItems(showArchived)).find((it) => it.id === lpItem!.id)
      if (fresh) {
        lrows = getList(fresh).rows
        renderListPage()
      }
    }
    await refresh()
  })()
})

// Called from MainActivity (via evaluateJavascript) when the widget header is
// tapped; returns false while data isn't loaded yet so Kotlin retries.
;(window as unknown as { __notaOpenList?: (id: number) => boolean }).__notaOpenList = (id: number): boolean => {
  const item = items.find((it) => it.id === id)
  if (!item || item.kind !== 'list') return false
  const alreadyOpen = document.querySelector('#listpage.open') !== null
  if (alreadyOpen && lpItem?.id === id) return true
  // Swapping in place keeps one history entry for the page.
  openListPage(item, !alreadyOpen)
  return true
}

for (const [id, archived, trash] of [
  ['chip-active', false, false],
  ['chip-archived', true, false],
  ['chip-trash', false, true],
] as const) {
  document.getElementById(id)!.onclick = () => {
    showArchived = archived
    trashMode = trash
    document.querySelectorAll('.chip').forEach((c) => c.classList.remove('on'))
    document.getElementById(id)!.classList.add('on')
    refresh()
  }
}

refresh()
