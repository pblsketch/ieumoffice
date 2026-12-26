/**
 * Page numbers of a document that has lost some of its pages.
 *
 * PDFium counts a page whose object is not in the file: the page list has a
 * seat for it, and the pages after it keep their numbers. pdf-lib passes over
 * such a seat, so its own page 2 is the page a reader calls 3.
 */
import { PDFDocument, PDFPageLeaf, PDFPageTree } from 'pdf-lib'
import { PageOpenError } from '../../../pdf2docx/src/extract/lost-page'
import { PdfLoadError, withPdfDocument } from '../../../pdf2docx/src/extract/pdfium'
import { subsetWithPdfium, type TreePdfium } from './pdfium-doc'

/** an empty page put at a lost one's seat needs some size; nobody sees it */
const SEAT_SIZE: [number, number] = [612, 792]

/**
 * Per page as readers count them, its index in pdf-lib's `getPages()`; null
 * where pdf-lib has no page.
 */
export function pageSeats(doc: PDFDocument): (number | null)[] {
  const seats: (number | null)[] = []
  let at = 0
  const walk = (node: PDFPageTree): void => {
    const kids = node.Kids()
    for (let i = 0; i < kids.size(); i++) {
      const kid = kids.lookup(i)
      if (kid instanceof PDFPageTree) walk(kid)
      else seats.push(kid instanceof PDFPageLeaf ? at++ : null)
    }
  }
  const root = doc.catalog.Pages()
  walk(root)
  // a whole branch that is gone took more than the one seat of its entry
  const count = root.Count().asNumber()
  while (seats.length < count) seats.push(null)
  return seats
}

/** pdf-lib's indexes of the 0-based pages; throws at one that it does not have */
export function seatedPages(seats: readonly (number | null)[], pages: readonly number[]): number[] {
  return pages.map((page) => {
    const at = seats[page] ?? null
    if (at === null) throw new PageOpenError(page)
    return at
  })
}

/** those of the 0-based pages that PDFium cannot open */
export function lostPagesOf(m: TreePdfium, doc: number, indices: readonly number[]): number[] {
  return indices.filter((index) => {
    const page = m._FPDF_LoadPage(doc, index)
    if (page) m._FPDF_ClosePage(page)
    return !page
  })
}

/** the PDF with an empty page at each of these 0-based places, which count them in */
export async function withEmptySeats(
  pdf: Uint8Array,
  places: readonly number[],
): Promise<Uint8Array> {
  if (places.length === 0) return pdf
  const doc = await PDFDocument.load(pdf, { updateMetadata: false })
  for (const place of [...places].sort((a, b) => a - b)) doc.insertPage(place, SEAT_SIZE)
  return doc.save()
}

export interface ChosenPages {
  bytes: Uint8Array
  /** 0-based pages of `bytes` that hold the seat of a page the file has lost */
  lostPages: number[]
}

/**
 * Chosen 0-based pages of a document pdf-lib cannot copy them from: PDFium
 * copies those that are there, and the lost ones keep their seats. Throws
 * PdfLoadError when all of them are lost.
 */
export async function copyKeepingSeats(
  m: TreePdfium,
  pdf: Uint8Array,
  indices: readonly number[],
  password?: string,
): Promise<ChosenPages> {
  const { lost, copy } = withPdfDocument(
    m,
    pdf,
    (doc) => {
      const gone = lostPagesOf(m, doc, indices)
      if (gone.length === indices.length) throw new PdfLoadError('corrupt', 0)
      const there = indices.filter((i) => !gone.includes(i))
      return { lost: gone, copy: subsetWithPdfium(m, doc, there) }
    },
    password,
  )
  if (!copy) throw new Error('could not copy the selected pages')
  const lostPages = lost.map((i) => indices.indexOf(i))
  return { bytes: await withEmptySeats(copy, lostPages), lostPages }
}
