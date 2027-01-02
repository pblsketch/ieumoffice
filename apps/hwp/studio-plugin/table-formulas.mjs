/**
 * A table's formulas (계산식) follow the cells they read, as in Hangul (issue 1638).
 *
 * The engine calculates a table's formula fields again when asked, and nothing asked: a total kept
 * its old number when a cell was typed over, on the page and in the saved file. Hangul 2024, tried
 * through its automation, calculates when the caret leaves the edited cell for another. So does
 * this, and also when the caret leaves the table, and before a save or a print somebody asks for,
 * which would otherwise go out with the old total.
 *
 * What changes is one undo step of its own, after the typing.
 */

/** What the studio reports as a mutation though no content changed, or that is not typed here. */
const NOT_TYPED = new Set([
  'input-handler-cell-overflow',
  'input-handler-resumable-pagination',
  'document-agent',
])

/** How long to wait before looking again while a drag or a composition is under way. */
const BUSY_MS = 150

/** The cell of a table in the body the caret is in, or null. The engine calculates no inner table. */
function caretCell(ih) {
  const cursor = ih?.cursor
  if (!cursor || cursor.isInHeaderFooter?.() || cursor.isInFootnote?.()) return null
  if (cursor.isInTextBox?.()) return null
  const pos = ih.getCursorPosition?.()
  if (pos?.parentParaIndex === undefined || pos.cellIndex === undefined) return null
  if ((pos.cellPath?.length ?? 0) > 1) return null
  return {
    section: pos.sectionIndex,
    para: pos.parentParaIndex,
    control: pos.controlIndex,
    cell: pos.cellIndex,
  }
}

const sameTable = (a, b) => a.section === b.section && a.para === b.para && a.control === b.control
const sameCell = (a, b) => a !== null && b !== null && sameTable(a, b) && a.cell === b.cell

/** Whether a table of the body holds a formula. */
function hasFormula(doc, table) {
  return JSON.parse(doc.getFieldList()).some(({ fieldType, location }) => {
    const [step, ...inner] = location?.path ?? []
    return (
      fieldType === 'formula' &&
      step?.type === 'cell' &&
      inner.length === 0 &&
      sameTable(table, {
        section: location.sectionIndex,
        para: location.paraIndex,
        control: step.controlIndex,
      })
    )
  })
}

/** The caret's place, moved back where the result it stands in got shorter. */
function placeIn(wasm, pos) {
  const { sectionIndex, parentParaIndex, controlIndex, cellIndex, cellParaIndex } = pos
  if (parentParaIndex === undefined || (pos.cellPath?.length ?? 0) > 1) return pos
  const length = wasm.getCellParagraphLength(
    sectionIndex,
    parentParaIndex,
    controlIndex,
    cellIndex,
    cellParaIndex ?? 0,
  )
  return pos.charOffset > length ? { ...pos, charOffset: length } : pos
}

/** Calculates the tables of the edited cells again. Tells whether a result changed. */
export function recalculateTables(ih, cells) {
  let changed = false
  const held = cells.filter((cell) => hasFormula(ih.wasm.doc, cell))
  if (held.length === 0) return false
  ih.executeOperation({
    kind: 'snapshot',
    operationType: 'recalculateTable',
    operation: (wasm) => {
      for (const { section, para, control, cell } of held) {
        const done = JSON.parse(
          wasm.doc.recalculateTableFormulas(section, para, control, cell, true),
        )
        if (done.changed.length > 0) changed = true
      }
      // null: nothing to undo, and nothing to draw again
      return changed ? placeIn(wasm, ih.getCursorPosition()) : null
    },
  })
  return changed
}

/**
 * Watches the edits in tables. Returns `settle`, which calculates at once what is still open, the
 * cell the caret is in included.
 */
export function watchTableFormulas(events, getInputHandler, later = globalThis.setTimeout) {
  let edited = []
  let running = false
  let waiting = false

  const busy = (ih) => ih.isComposing === true || ih.isDragging === true
  /** A block of cells or a selected object would be given up for the caret. */
  const selecting = ({ cursor }) =>
    cursor.isInCellSelectionMode?.() === true ||
    cursor.isInTableObjectSelection?.() === true ||
    cursor.isInPictureObjectSelection?.() === true ||
    cursor.hasSelection?.() === true

  const run = (which) => {
    const ih = getInputHandler()
    const cells = edited.filter(which)
    if (!ih || running || cells.length === 0) return false
    edited = edited.filter((cell) => !cells.includes(cell))
    running = true
    try {
      return recalculateTables(ih, cells)
    } catch (error) {
      // the table is gone, or the document does not take the change: the typing stands
      console.warn('[table-formulas] not calculated:', error)
      return false
    } finally {
      running = false
    }
  }

  const leave = () => {
    waiting = false
    const ih = getInputHandler()
    if (!ih || edited.length === 0) return
    const at = caretCell(ih)
    if (edited.every((cell) => sameCell(cell, at))) return
    if (busy(ih)) schedule(BUSY_MS)
    // coming out of the block moves the caret again
    else if (!selecting(ih)) run((cell) => !sameCell(cell, at))
  }
  const schedule = (ms) => {
    if (waiting) return
    waiting = true
    later(leave, ms)
  }

  events.on('document-mutated', (reason) => {
    const ih = getInputHandler()
    if (running || !ih || NOT_TYPED.has(reason) || ih.isFormMode?.()) return
    // an undo took the document back, results and all: calculating would end the redo
    if (ih.history?.canRedo?.()) {
      edited = []
      return
    }
    const at = caretCell(ih)
    if (at && !edited.some((cell) => sameCell(cell, at))) edited.push(at)
  })
  events.on('cursor-rect-updated', () => {
    if (!running && edited.length > 0) schedule(0)
  })
  events.on('document-swapped', () => {
    edited = []
  })
  return {
    settle: () => {
      const ih = getInputHandler()
      return ih && !busy(ih) ? run(() => true) : false
    },
  }
}

/** Installs the watch in the studio, and the call the app's save and print make first. */
export function installTableFormulas(win, events, getInputHandler) {
  const { settle } = watchTableFormulas(events, getInputHandler, win.setTimeout.bind(win))
  win.__ieumSettleTableFormulas = settle
}
