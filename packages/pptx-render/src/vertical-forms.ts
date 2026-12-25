import type { OpentypeFontLike } from './metrics'

/**
 * What a character of a TrueType face takes and looks like in vertical text (font units), read
 * from the tables opentype.js leaves out. Measured on PowerPoint for Windows with ten faces:
 *   - A letter steps by its `vmtx` advance, its ink one top bearing below the start of the step.
 *     A face without that table steps by its typographic height, the baseline at sTypoAscender.
 *   - Brackets, commas and other marks with a glyph of their own for vertical text (GSUB `vert`)
 *     take the step and the place of that glyph.
 */
export interface VerticalForm {
  advance: number
  /** Where the character's level glyph covers its vertical form: its origin, down from the start
   *  of the step and right from the left edge of the em box */
  down: number
  across: number
  /** The glyph lies on its side there, as brackets do */
  turned?: true
}

const VERT = 0x76657274
const VRT2 = 0x76727432
const SINGLE_SUBSTITUTION = 1
const EXTENSION = 7
/** Up to this ratio of its sides an ink box counts as square */
const SQUARE = 1.25

/** Glyphs of a coverage table, in its order. */
function coveredGlyphs(view: DataView, at: number): number[] {
  const count = view.getUint16(at + 2)
  const out: number[] = []
  for (let i = 0; i < count; i++) {
    if (view.getUint16(at) === 1) out.push(view.getUint16(at + 4 + 2 * i))
    else {
      const last = view.getUint16(at + 6 + 6 * i)
      for (let g = view.getUint16(at + 4 + 6 * i); g <= last; g++) out.push(g)
    }
  }
  return out
}

/** Glyph -> the one that replaces it in vertical text. */
function verticalGlyphs(view: DataView, gsub: number): Map<number, number> {
  const u16 = (at: number): number => view.getUint16(at)
  const features = gsub + u16(gsub + 6)
  const lookups = gsub + u16(gsub + 8)
  const used = new Set<number>()
  for (let i = 0; i < u16(features); i++) {
    const record = features + 2 + 6 * i
    const tag = view.getUint32(record)
    if (tag !== VERT && tag !== VRT2) continue
    const feature = features + u16(record + 4)
    for (let k = 0; k < u16(feature + 2); k++) used.add(u16(feature + 4 + 2 * k))
  }
  const out = new Map<number, number>()
  for (const index of used) {
    const lookup = lookups + u16(lookups + 2 + 2 * index)
    for (let i = 0; i < u16(lookup + 4); i++) {
      let table = lookup + u16(lookup + 6 + 2 * i)
      let type = u16(lookup)
      if (type === EXTENSION) {
        type = u16(table + 2)
        table += view.getUint32(table + 4)
      }
      if (type !== SINGLE_SUBSTITUTION) continue
      const byDelta = u16(table) === 1
      coveredGlyphs(view, table + u16(table + 2)).forEach((glyph, n) => {
        const to = byDelta ? (glyph + u16(table + 4)) & 0xffff : u16(table + 6 + 2 * n)
        if (!out.has(glyph)) out.set(glyph, to)
      })
    }
  }
  return out
}

interface Ink {
  left: number
  bottom: number
  right: number
  top: number
}

/** Reads the vertical forms of a face, given the bytes of that face alone. */
export function verticalReader(
  sfnt: ArrayBuffer,
  font: Pick<OpentypeFontLike, 'charToGlyphIndex'>,
): NonNullable<OpentypeFontLike['vertical']> {
  const view = new DataView(sfnt)
  const u16 = (at: number): number => view.getUint16(at)
  const i16 = (at: number): number => view.getInt16(at)
  const table = new Map<string, number>()
  for (let i = 0; i < u16(4); i++) {
    const record = 12 + 16 * i
    const tag = String.fromCharCode(...new Uint8Array(sfnt, record, 4))
    table.set(tag, view.getUint32(record + 8))
  }
  const [glyf, loca, head, os2] = ['glyf', 'loca', 'head', 'OS/2'].map((t) => table.get(t))
  if (!glyf || !loca || !head || !os2 || !font.charToGlyphIndex) return () => null
  const typoAscent = i16(os2 + 68)
  const typoHeight = typoAscent - i16(os2 + 70)
  const vhea = table.get('vhea')
  const vmtx = table.get('vmtx')
  // The last advance holds for every glyph after it; those carry their top bearing alone
  const longs = vhea && vmtx ? u16(vhea + 34) : 0
  const gsub = table.get('GSUB')
  const forms = gsub ? verticalGlyphs(view, gsub) : new Map<number, number>()

  const longLoca = u16(head + 50) === 1
  const offset = (glyph: number): number =>
    longLoca ? view.getUint32(loca + 4 * glyph) : 2 * u16(loca + 2 * glyph)
  const inkOf = (glyph: number): Ink | undefined => {
    const at = offset(glyph)
    if (offset(glyph + 1) <= at) return undefined
    const [left, bottom, right, top] = [2, 4, 6, 8].map((n) => i16(glyf + at + n)) as [
      number,
      number,
      number,
      number,
    ]
    return { left, bottom, right, top }
  }
  /** A bracket is long one way and its vertical glyph the other; a comma is about as wide as high */
  const lies = (own: Ink, form: Ink): boolean => {
    const long = (own.right - own.left) / (own.top - own.bottom)
    const formLong = (form.right - form.left) / (form.top - form.bottom)
    return long > SQUARE ? formLong < 1 : long < 1 / SQUARE && formLong > 1
  }

  return (char) => {
    const glyph = font.charToGlyphIndex!(char)
    if (!glyph) return null
    const form = forms.get(glyph) ?? glyph
    const own = inkOf(glyph)
    const ink = form === glyph ? own : inkOf(form)
    const advance = longs ? u16(vmtx! + 4 * Math.min(form, longs - 1)) : typoHeight
    if (!own || !ink) return { advance, down: typoAscent, across: 0 }
    const above = !longs
      ? typoAscent - ink.top
      : i16(vmtx! + (form < longs ? 4 * form + 2 : 4 * longs + 2 * (form - longs)))
    if (form === glyph) return { advance, down: above + own.top, across: 0 }
    // The level glyph goes where its middle is the middle of the vertical one
    const midX = (ink.left + ink.right) / 2
    const midY = above + (ink.top - ink.bottom) / 2
    const ownX = (own.left + own.right) / 2
    const ownY = (own.bottom + own.top) / 2
    return lies(own, ink)
      ? { advance, down: midY - ownX, across: midX - ownY, turned: true }
      : { advance, down: midY + ownY, across: midX - ownX }
  }
}
