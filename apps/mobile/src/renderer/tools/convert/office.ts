/**
 * PDF pages → a Word or Excel file, in the tools worker. The conversion is
 * packages/pdf2docx, the PC's own, unchanged. It reads every page of the
 * document it is given and tells its progress only in the second of its two
 * passes, so it is handed a view of PDFium in which the document has the
 * chosen pages alone and the first pass can be counted too.
 *
 * No fonts are installed that a phone lets an app read. pdf2docx then leaves
 * the PDF's own font names in the file and lines of Latin letters as wide as
 * the PDF has them; tests/pdf-convert-parity.test.ts holds the result to what
 * the PC code makes on a machine without fonts.
 *
 * One page comes out unlike the PC's: a page written from top to bottom goes
 * into a Word file as a picture and is left out of an Excel file. As text it
 * is a paragraph or a cell for every letter.
 */
import type { PdfiumModule } from '../../../../../../packages/pdf2docx/src/extract/pdfium'
import {
  extractIrDocument,
  isScannedDocument,
  type ConvertOptions as Pdf2docxOptions,
  type PageResult,
} from '../../../../../../packages/pdf2docx/src/pipeline'
import { pageIsWrittenDown } from '../../editors/pdf/flow/engine/writtenDown'
import type { ConvertedPage } from '../engine/types'

export interface OfficeFile {
  bytes: Uint8Array
  pages: ConvertedPage[]
  scannedDocument: boolean
  warnings: string[]
}

/**
 * `m` as if the document it opens had only `pages` (1-based), in that order.
 * `onPage` hears of each one, by its place among them, when it is first read.
 */
function onlyPages(
  m: PdfiumModule,
  pages: readonly number[],
  onPage: (at: number) => void,
): PdfiumModule {
  // reads through to the module, HEAP views replaced on memory growth included
  const view = Object.create(m) as PdfiumModule
  let next = 0
  view._FPDF_GetPageCount = () => pages.length
  view._FPDF_LoadPage = (doc, at) => {
    if (at === next) onPage(next++)
    return m._FPDF_LoadPage(doc, pages[at]! - 1)
  }
  // a link to a page left out goes nowhere
  const target = m._FPDFDest_GetDestPageIndex
  if (target) {
    view._FPDFDest_GetDestPageIndex = (doc, dest) => pages.indexOf(target(doc, dest) + 1)
  }
  return view
}

/** half a right angle: off every direction that pdf2docx reads letters in */
const ASLANT = Math.PI / 4

interface Columns {
  /** `m` as if the letters of those pages lay aslant */
  view: PdfiumModule
  /** the pages (1-based, of the PDF) found so far */
  pages: Set<number>
}

/**
 * Finds the pages written from top to bottom while pdf2docx reads them. It
 * makes a picture of a page whose letters lie aslant ('vertical-text') and
 * leaves them out of cells, but does not know the pages whose letters stand
 * upright.
 */
function findColumns(m: PdfiumModule): Columns {
  const view = Object.create(m) as PdfiumModule
  const pages = new Set<number>()
  const numbers = new Map<number, number>()
  const down = new Set<number>()
  view._FPDF_LoadPage = (doc, at) => {
    const page = m._FPDF_LoadPage(doc, at)
    if (page) numbers.set(page, at + 1)
    return page
  }
  view._FPDFText_LoadPage = (page) => {
    const textPage = m._FPDFText_LoadPage(page)
    if (textPage && pageIsWrittenDown(m, page, textPage)) {
      down.add(textPage)
      pages.add(numbers.get(page)!)
    }
    return textPage
  }
  view._FPDFText_ClosePage = (textPage) => {
    down.delete(textPage)
    m._FPDFText_ClosePage(textPage)
  }
  view._FPDFText_GetCharAngle = (textPage, at) =>
    down.has(textPage) ? ASLANT : m._FPDFText_GetCharAngle(textPage, at)
  return { view, pages }
}

interface Made {
  bytes: Uint8Array
  pageResults: PageResult[]
  scannedDocument: boolean
  warnings: string[]
}

/** each writer is loaded for its own format: an Excel file needs none of the Word engine */
const CONVERT = {
  // pdf2docx's convertPdfToDocx; the module that has it brings the PowerPoint writer along
  async docx(pdf: Uint8Array, options: Pdf2docxOptions): Promise<Made> {
    const { rebuildDocx } = await import('../../../../../../packages/pdf2docx/src/rebuild')
    const { irPages, warnings, pageResults, furnitureHf } = extractIrDocument(pdf, options)
    const bytes = await rebuildDocx(irPages, { furnitureHf })
    const scannedDocument = isScannedDocument(pageResults, irPages.length)
    return { bytes, pageResults, scannedDocument, warnings }
  },
  // pdf2docx's convertPdfToXlsx, without the pages in `leftOut`, which is full once all are read;
  // the sheets are named after the pages of the PDF
  async xlsx(
    pdf: Uint8Array,
    options: Pdf2docxOptions,
    pages: readonly number[],
    leftOut: ReadonlySet<number>,
  ): Promise<Made> {
    const [{ planPageGroups, rebuildXlsx }, { applyOutputFontSubstitutions }, { nameSheets }] =
      await Promise.all([
        import('../../../../../../packages/pdf2docx/src/rebuild-xlsx/rebuild'),
        import('../../../../../../packages/pdf2docx/src/rebuild/fontmap'),
        import('../engine/sheetNames'),
      ])
    const read = extractIrDocument(pdf, { ...options, cellData: true })
    const irPages = read.irPages
      .map((page, at) => ({ ...page, index: pages[at]! - 1 }))
      .filter(({ index }) => !leftOut.has(index + 1))
    const pageResults = read.pageResults.map((result, at) =>
      leftOut.has(pages[at]!)
        ? { page: result.page, status: 'degraded' as const, reason: 'vertical-text' }
        : result,
    )
    applyOutputFontSubstitutions(irPages, [])
    const { xlsx, warnings } = await rebuildXlsx(irPages, read.furnitureHf)
    const sheets = planPageGroups(irPages).map((sheet) => sheet.map((at) => irPages[at]!.index + 1))
    return {
      bytes: await nameSheets(xlsx, sheets),
      pageResults,
      scannedDocument: isScannedDocument(pageResults, pageResults.length),
      warnings: [...read.warnings, ...warnings],
    }
  },
}

/** `pages`: 1-based, at least one, all in the document and none of them lost */
export async function pdfToOffice(
  m: PdfiumModule,
  pdf: Uint8Array,
  format: 'docx' | 'xlsx',
  pages: readonly number[],
  password: string | undefined,
  onProgress?: (done: number, total: number) => void,
): Promise<OfficeFile> {
  // a page is done when it has been read and, in the second pass, laid out
  let read = 0
  let laidOut = 0
  const tell = () => onProgress?.(Math.floor((read + laidOut) / 2), pages.length)
  const columns = findColumns(m)
  const options: Pdf2docxOptions = {
    pdfium: onlyPages(columns.view, pages, (at) => {
      read = at
      tell()
    }),
    ...(password !== undefined ? { password } : {}),
    onProgress: (done) => {
      read = pages.length
      laidOut = done
      tell()
    },
  }
  const made = await CONVERT[format](pdf, options, pages, columns.pages)
  return {
    bytes: made.bytes,
    pages: made.pageResults.map(({ page, status, reason }) => ({
      page: pages[page - 1]!,
      // 'ocr' needs a recognizer, which is not given
      status: status === 'ocr' ? 'ok' : status,
      ...(reason ? { reason } : {}),
    })),
    scannedDocument: made.scannedDocument,
    // "page 2: scanned page, …" counts among the chosen pages
    warnings: made.warnings.map((w) =>
      w.replace(/^page (\d+):/, (_, at: string) => `page ${pages[Number(at) - 1]}:`),
    ),
  }
}
