/**
 * Footnote numbers in the text that the analysis left there as digits, because
 * the notes they belong to are not numbered the way Word numbers them ("1)"),
 * or stand on another page. Read on, the number would end up in the middle of
 * two sentences and be spoken with them.
 */
import type { Line, PageBlock, Span } from '../../../../../../../../packages/pdf2docx/src/ir'

/** against the letters before it: a number this small… */
const SMALL = 0.8
/** …whose foot stands this much higher (in their size) is raised */
const RAISED = 0.15

const MARKER = /^(?:[([]?\d{1,3}[)\]]?(?:\s*[,\-–]\s*\d{1,3}[)\]]?)*|[*†‡§]{1,3}|[①-⑳])$/u
/**
 * What a note is set after: the end of a clause, or a word. A number after a
 * short run of Latin letters is a power or a formula (m², H₂O, x³).
 */
const AFTER =
  /(?:[.,;:!?…。，、；：！？)\]}”’"'»」』】）]|[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|\p{L}{4,})$/u

export interface RaisedNotes {
  blocks: PageBlock[]
  /** what is printed for a `Span.noteRef` made here */
  markers: ReadonlyMap<string, string>
}

/** `keep` are left as they are: the drawing they belong to knows them by themselves */
export function raisedNotes(
  blocks: readonly PageBlock[],
  keep: (block: PageBlock) => boolean,
): RaisedNotes {
  const markers = new Map<string, string>()

  const spansOf = (line: Line): Span[] => {
    const out: Span[] = []
    line.spans.forEach((span, i) => {
      const before = out.findLast((s) => s.text.trim() !== '')
      const marker = span.text.trim()
      const next = line.spans[i + 1]?.text ?? ''
      const isNote =
        span.noteRef === undefined &&
        before !== undefined &&
        MARKER.test(marker) &&
        span.fontSize <= SMALL * before.fontSize &&
        span.box.y0 >= line.baseline + RAISED * before.fontSize &&
        AFTER.test(before.text.trimEnd()) &&
        // a word that goes on after it is no word with a note
        (/\s$/.test(span.text) || !/^[\p{Script=Latin}\d]/u.test(next))
      if (!isNote) {
        out.push(span)
        return
      }
      const id = `raised-${markers.size}`
      markers.set(id, marker)
      out.push({ ...span, text: '', noteRef: id })
      if (/\s$/.test(span.text)) out.push({ ...span, text: ' ' })
    })
    return out
  }

  const inside = (block: PageBlock): PageBlock => {
    if (block.kind === 'text') {
      const lines = block.lines.map((line) => {
        const spans = spansOf(line)
        return spans.length === line.spans.length && spans.every((s, i) => s === line.spans[i])
          ? line
          : { ...line, spans }
      })
      return lines.every((line, i) => line === block.lines[i]) ? block : { ...block, lines }
    }
    if (block.kind !== 'table') return block
    const before = markers.size
    const table = {
      ...block,
      rows: block.rows.map((row) =>
        row.map((cell) => ({ ...cell, blocks: cell.blocks.map(inside) as typeof cell.blocks })),
      ),
    }
    return markers.size > before ? table : block
  }
  return { blocks: blocks.map((block) => (keep(block) ? block : inside(block))), markers }
}
