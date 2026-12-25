/**
 * Pages whose letters do not stand upright as the page is shown: a wide table
 * drawn on its side, or a page someone turned and saved. They read like any
 * other once the page is taken the right way round.
 */
import type { PdfChar } from '../../../../../../../../packages/pdf2docx/src/ir'

/** share of a page's letters that must lie on the same side for the page to be read turned */
const ON_SIDE_SHARE = 0.9
/** letters this far (radians) off a direction do not follow it; pdf2docx's own limit */
export const OFF_DIRECTION = 0.26
/** a gap between letters over this share of their size is a space */
const SPACE_GAP = 0.15

const RTL = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}]/u
const isLetter = (c: PdfChar): boolean => !c.isGenerated && c.text.trim() !== ''

/** Quarter turns clockwise that set a page's letters upright, 0 when they run in several directions. */
export function turnToUpright(chars: readonly PdfChar[]): number {
  const quarters = [0, 0, 0, 0]
  const letters = chars.filter(isLetter)
  for (const { angle } of letters) {
    const quarter = Math.round(angle / (Math.PI / 2))
    if (Math.abs(angle - quarter * (Math.PI / 2)) <= OFF_DIRECTION) quarters[(quarter + 4) % 4]!++
  }
  const at = quarters.findIndex((n) => n >= ON_SIDE_SHARE * letters.length)
  if (at === 2 && !hangs(letters)) return 0
  return at <= 0 ? 0 : 4 - at
}

/**
 * Whether the letters hang down from their line, as on a page that lies on its
 * head. A font drawn through a mirrored matrix gives the same angle to letters
 * that stand upright.
 */
function hangs(letters: readonly PdfChar[]): boolean {
  let down = 0
  for (const { box, originY } of letters) down += Math.sign(2 * originY - box.y0 - box.y1)
  return down > 0
}

/**
 * The letters of a page that was turned, each line the way it reads. PDFium
 * hands them out as they stand on the page as it is stored, so on one that
 * lies on its head a line can come from its end to its beginning.
 */
export function inReadingOrder(chars: readonly PdfChar[]): PdfChar[] {
  const out: PdfChar[] = []
  let line: PdfChar[] = []
  const end = () => {
    out.push(...(runsBackwards(line) ? reversed(line) : line))
    line = []
  }
  for (const c of chars) {
    const last = line.findLast(isLetter)
    if (last && isLetter(c) && Math.abs(c.originY - last.originY) > 0.5 * last.fontSize) end()
    if (c.code === 0x0d || c.code === 0x0a) {
      end()
      out.push(c)
    } else line.push(c)
  }
  end()
  return out
}

function runsBackwards(line: readonly PdfChar[]): boolean {
  const letters = line.filter(isLetter)
  if (letters.some((c) => RTL.test(c.text))) return false
  let back = 0
  for (let i = 1; i < letters.length; i++) {
    back += Math.sign(letters[i - 1]!.originX - letters[i]!.originX)
  }
  return back > 0
}

/** Turned round; of the spaces PDFium put in itself, only those with room for one stay. */
function reversed(line: readonly PdfChar[]): PdfChar[] {
  const back = [...line].reverse()
  return back.filter((c, i) => {
    if (!c.isGenerated) return true
    const before = back.slice(0, i).findLast((other) => !other.isGenerated)
    const after = back.slice(i + 1).find((other) => !other.isGenerated)
    if (!before || !after) return false
    return after.box.x0 - before.box.x1 > SPACE_GAP * before.fontSize && before.text.trim() !== ''
  })
}
