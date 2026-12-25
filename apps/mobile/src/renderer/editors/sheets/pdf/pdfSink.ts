/** What the pages of one sheet PDF share: its fonts, pictures and invisible text. */
import type { PDFDocument, PDFFont, PDFImage } from 'pdf-lib'
import { glyphPicture, type GlyphPicture } from '../../shared/glyphPicture'
import type { TextLayerWriter } from '../../shared/textLayerPdf'
import type { PdfSink } from './domToPdf'
import { FaceResolver, type LoadedFace } from './fonts'

export function createSink(
  pdf: PDFDocument,
  faces: readonly LoadedFace[],
  unseen: TextLayerWriter,
): PdfSink {
  const glyphs = new Map<
    string,
    Promise<{ readonly image: PDFImage; readonly picture: GlyphPicture } | null>
  >()
  const fonts = new Map<LoadedFace, Promise<PDFFont>>()
  const images = new Map<string, Promise<PDFImage | null>>()
  return {
    pdf,
    resolver: new FaceResolver(faces),
    stats: {
      pages: 0,
      cells: 0,
      textRuns: 0,
      missingGlyphs: 0,
      pictures: 0,
      skippedVisuals: 0,
    },
    font(face) {
      let font = fonts.get(face)
      if (!font) {
        font = pdf.embedFont(face.bytes, { subset: true })
        fonts.set(face, font)
      }
      return font
    },
    unseenText: (page, lines) => unseen.contentFor(page, lines),
    glyphs(document, text, style, emPx) {
      const key = `${style.weight}|${style.italic}|${style.color}|${emPx}|${style.family}|${text}`
      let made = glyphs.get(key)
      if (!made) {
        made = (async () => {
          const picture = glyphPicture(document, text, style, emPx)
          return picture && { image: await pdf.embedPng(picture.png), picture }
        })()
        glyphs.set(key, made)
      }
      return made
    },
    image(src) {
      let image = images.get(src)
      if (!image) {
        image = embedDataUrl(pdf, src)
        images.set(src, image)
      }
      return image
    },
  }
}

async function embedDataUrl(pdf: PDFDocument, src: string): Promise<PDFImage | null> {
  const match = /^data:(image\/(?:png|jpe?g));base64,(.*)$/i.exec(src)
  if (!match) return null
  const bytes = Uint8Array.from(atob(match[2] as string), (char) => char.charCodeAt(0))
  try {
    return /png$/i.test(match[1] as string) ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes)
  } catch {
    return null
  }
}
