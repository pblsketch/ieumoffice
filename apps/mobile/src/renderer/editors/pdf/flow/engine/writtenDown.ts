/**
 * Chinese, Japanese or Korean written from top to bottom. Its letters stand
 * upright, so the extraction finds nothing wrong, but the analysis looks for
 * lines across the page and gets scraps.
 */
import type { PdfiumModule } from '../../../../../../../../packages/pdf2docx/src/extract/pdfium'
import { withAlloc } from '../../../../../../../../packages/pdf2docx/src/extract/pdfium'
import type { PdfChar } from '../../../../../../../../packages/pdf2docx/src/ir'
import { isEastAsianScript, scriptOf } from '../../../../../../../../packages/pdf2docx/src/script'

/** a page of columns: over this share of its letters stand right above the next one… */
const STACKED_SHARE = 0.5
/** …out of at least this many, or the labels of a narrow table look like one */
const STACKED_PAIRS = 20

type Letter = Pick<PdfChar, 'text' | 'script' | 'originX' | 'originY' | 'fontSize' | 'isGenerated'>

export function isWrittenDown(chars: readonly Letter[]): boolean {
  let pairs = 0
  let stacked = 0
  let last: Letter | null = null
  for (const c of chars) {
    if (c.isGenerated || c.text.trim() === '') continue
    if (last && isEastAsianScript(last.script) && isEastAsianScript(c.script)) {
      pairs++
      const down = (last.originY - c.originY) / c.fontSize
      const aside = Math.abs(last.originX - c.originX) / c.fontSize
      if (aside < 0.3 && down > 0.5 && down < 2) stacked++
    }
    last = c
  }
  return pairs >= STACKED_PAIRS && stacked > STACKED_SHARE * pairs
}

/** The same of a page that is open in PDFium, before anything else is read of it. */
export function pageIsWrittenDown(m: PdfiumModule, page: number, textPage: number): boolean {
  const count = m._FPDFText_CountChars(textPage)
  const turn = m._FPDFPage_GetRotation(page)
  return withAlloc(m, 40, (at) => {
    const letters: Letter[] = []
    for (let i = 0; i < count; i++) {
      const code = m._FPDFText_GetUnicode(textPage, i)
      const script = scriptOf(code)
      const letter = {
        text: code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '',
        script,
        originX: 0,
        originY: 0,
        fontSize: 1,
        isGenerated: m._FPDFText_IsGenerated(textPage, i) === 1,
      }
      // the places of other letters are not looked at
      if (isEastAsianScript(script) && m._FPDFText_GetCharOrigin(textPage, i, at, at + 8)) {
        const x = m.HEAPF64[at >> 3]!
        const y = m.HEAPF64[(at >> 3) + 1]!
        // as the page is shown, whatever quarter turn is stored with it
        letter.originX = [x, y, -x, -y][turn]!
        letter.originY = [y, -x, -y, x][turn]!
        letter.fontSize = m._FPDFText_GetFontSize(textPage, i)
        if (m._FPDFText_GetMatrix(textPage, i, at + 16)) {
          const matrix = (at + 16) >> 2
          letter.fontSize *= Math.hypot(m.HEAPF32[matrix + 2]!, m.HEAPF32[matrix + 3]!) || 1
        }
      }
      letters.push(letter)
    }
    return isWrittenDown(letters)
  })
}
