/**
 * Sections (구역) from the menu and the keyboard, as in Hangul (feedback 2027-01-02).
 *
 * The studio sets a section's properties but could neither start one nor take one away, though the
 * engine does both (splitSection, mergeSection). What Hangul 2024 does, tried through its
 * automation: 구역 나누기 cuts the paragraph at the caret and starts a new section on a new page;
 * Backspace at the start of a section, and Delete at the end of the one before, take the break away
 * and join the two paragraphs, one undo step each.
 */
import { keepingLastLook } from './emptied-look.mjs'

/** The caret when it is in the body's own text, or null: a section cannot start in a cell or a note. */
function bodyCaret(ih) {
  const cursor = ih?.cursor
  if (!cursor || cursor.isInHeaderFooter?.() || cursor.isInFootnote?.()) return null
  const pos = ih.getCursorPosition()
  return pos && pos.parentParaIndex === undefined ? pos : null
}

function answer(json) {
  const result = JSON.parse(json)
  if (!result?.ok) throw new Error('the section was not changed')
  return result
}

/** Hangul's 구역 나누기 at the caret. Tells whether it was done. */
export function splitSectionAtCaret(services) {
  const ih = services.getInputHandler()
  const pos = bodyCaret(ih)
  if (!pos) return false
  ih.executeOperation({
    kind: 'snapshot',
    operationType: 'splitSection',
    operation: (wasm) => {
      const made = answer(
        wasm.doc.splitSection(pos.sectionIndex, pos.paragraphIndex, pos.charOffset),
      )
      return { sectionIndex: made.section, paragraphIndex: made.para, charOffset: 0 }
    },
  })
  return true
}

/**
 * Takes away the break the caret's section starts with: its paragraphs go on in the section before
 * and take that one's paper, columns and page numbers. False in the first section.
 */
export function removeSectionBreak(services) {
  const ih = services.getInputHandler()
  const pos = bodyCaret(ih)
  if (!pos || !(pos.sectionIndex > 0)) return false
  ih.executeOperation({
    kind: 'snapshot',
    operationType: 'mergeSection',
    operation: (wasm) => {
      const { section, para } = answer(wasm.doc.mergeSection(pos.sectionIndex))
      return { ...pos, sectionIndex: section, paragraphIndex: para + pos.paragraphIndex }
    },
  })
  return true
}

/**
 * Backspace at the very start of a section ('backward') or Delete at the very end of one
 * ('forward'), where the studio's own keys end: joins the two sections and the paragraphs at the
 * break. Tells whether there was a break to take away.
 */
export function joinSectionsAtCaret(ih, pos, direction) {
  const second = direction === 'backward' ? pos.sectionIndex : pos.sectionIndex + 1
  if (!(second > 0) || second >= ih.wasm.getSectionCount()) return false
  ih.executeOperation({
    kind: 'snapshot',
    operationType: 'joinSections',
    operation: (wasm) => {
      const { section, para } = answer(wasm.doc.mergeSection(second))
      const before = { sectionIndex: section, paragraphIndex: para - 1, charOffset: 0 }
      const after = { ...before, paragraphIndex: para }
      const charOffset = wasm.getParagraphLength(section, para - 1, true)
      keepingLastLook(wasm, before, after, () => wasm.mergeParagraph(section, para))
      return { ...before, charOffset }
    },
  })
  return true
}
