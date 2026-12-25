/**
 * An object over the cells that is not a picture (a chart), as one picture and
 * the text seen in it.
 *
 * The desktop draws a chart with an SVG and a few HTML boxes around it (title,
 * legend). Laid out in the hidden page (visualStage.ts), all of it is written
 * down as one SVG that needs no style sheet: boxes as rectangles, every
 * character where the web view put it. An SVG with HTML inside
 * (`foreignObject`) would be shorter, but WebKit does not let a canvas it was
 * drawn on be read.
 *
 * The picture holds the text too; what goes over it unseen, to be searched and
 * copied, is decided by the picture (textLayer.ts): a label nobody can read on
 * the chart stays out of the PDF.
 */
import {
  clusters,
  findVisibleGlyphs,
  linesOf,
  readSvgGlyphs,
  type SvgGlyph,
  type TextLine,
} from '../../shared/textLayer'
import { drawSvgOn, pixelsOf } from '../../shared/svgCanvas'

const SVG = 'http://www.w3.org/2000/svg'

/** Picture pixels per sheet px: 288 dots an inch at full size. */
const PICTURE_DOTS = 3
/** What a canvas of a phone's web view can hold. */
const MAX_PICTURE_PIXELS = 16_000_000
/** The picture the text is looked for in. */
const TEXT_DOTS = 2
const MAX_TEXT_PIXELS = 4_000_000

/** Text of one color, in px of the object's box. */
export interface SeenText {
  /** RGB, 0..255. */
  readonly ink: readonly [number, number, number]
  readonly lines: readonly TextLine[]
}

export interface DrawnVisual {
  readonly picture: Blob
  readonly texts: readonly SeenText[]
}

export async function drawVisual(
  top: Element,
  width: number,
  height: number,
): Promise<DrawnVisual> {
  const svg = standaloneSvg(top, width, height)
  const canvas = canvasOf(width, height, PICTURE_DOTS, MAX_PICTURE_PIXELS)
  try {
    await drawSvgOn(canvas, svg, null)
    const picture = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!picture) throw new Error('Failed to encode an object of the sheet')
    return { picture, texts: await textsOf(svg, width, height) }
  } finally {
    canvas.width = canvas.height = 0
  }
}

function canvasOf(width: number, height: number, dots: number, most: number): HTMLCanvasElement {
  const scale = Math.min(dots, Math.sqrt(most / (width * height)))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  return canvas
}

/** Marks a character a space stands before (`readSvgGlyphs` reports no spaces). */
const SPACED = 'data-s'

async function textsOf(svg: string, width: number, height: number): Promise<SeenText[]> {
  const glyphs = readSvgGlyphs(svg, width, height)
  if (glyphs.length === 0) return []
  for (const glyph of glyphs) {
    const start = glyph.spans[0]?.start ?? 0
    glyph.spaceBefore = svg.slice(start, svg.indexOf('>', start)).includes(` ${SPACED}=`)
  }
  const page = canvasOf(width, height, TEXT_DOTS, MAX_TEXT_PIXELS)
  const other = canvasOf(width, height, TEXT_DOTS, MAX_TEXT_PIXELS)
  try {
    const seen = await findVisibleGlyphs(
      svg,
      glyphs,
      pixelsOf(await drawSvgOn(page, svg)),
      { x: page.width / width, y: page.height / height },
      async (rest) => pixelsOf(await drawSvgOn(other, rest)),
    )
    return byInk(seen).map(({ ink, group }) => ({ ink, lines: linesOf(group) }))
  } finally {
    page.width = page.height = 0
    other.width = other.height = 0
  }
}

function byInk(glyphs: readonly SvgGlyph[]): { ink: SeenText['ink']; group: SvgGlyph[] }[] {
  const groups: { ink: SeenText['ink']; group: SvgGlyph[] }[] = []
  for (const glyph of glyphs) {
    // Every text written below says its color; one that does not is not trusted.
    if (!glyph.ink) continue
    const last = groups[groups.length - 1]
    if (last && last.ink.join() === glyph.ink.join()) last.group.push(glyph)
    else groups.push({ ink: glyph.ink, group: [glyph] })
  }
  return groups
}

/** What a style sheet can say about a drawn SVG element, and what goes without saying. */
const PRESENTATION: Readonly<Record<string, string>> = {
  fill: 'rgb(0, 0, 0)',
  'fill-opacity': '1',
  'fill-rule': 'nonzero',
  stroke: 'none',
  'stroke-width': '1px',
  'stroke-opacity': '1',
  'stroke-dasharray': 'none',
  'stroke-dashoffset': '0px',
  'stroke-linecap': 'butt',
  'stroke-linejoin': 'miter',
  'stroke-miterlimit': '4',
  'paint-order': 'normal',
  'vector-effect': 'none',
  'stop-color': 'rgb(0, 0, 0)',
  'stop-opacity': '1',
  opacity: '1',
  visibility: 'visible',
}
/** These come down from the parent: said everywhere, or a child would show its parent's. */
const INHERITED = new Set([
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'paint-order',
  'visibility',
])
const SAID_IN_WORDS = new Set(['title', 'desc', 'style', 'script', 'metadata'])

/** Scripts whose letters join or stack: a word of them is drawn whole. */
const JOINING = /[\u0590-\u08ff\u0900-\u0fff\u1000-\u109f\u1780-\u17ff\ufb1d-\ufdff\ufe70-\ufeff]/

interface Color {
  readonly hex: string
  readonly alpha: number
}

/** A computed color; null for one that paints nothing or is no plain color. */
function colorOf(value: string): Color | null {
  const parts = /^rgba?\(([^)]*)\)$/
    .exec(value.trim())?.[1]
    ?.split(/[\s,/]+/)
    .filter(Boolean)
  if (!parts || parts.length < 3) return null
  const channels = parts.slice(0, 3).map((part) => Math.round(Number(part)))
  const alpha = parts[3] === undefined ? 1 : Number(parts[3])
  if (channels.some((channel) => !(channel >= 0 && channel <= 255)) || !(alpha > 0)) return null
  return {
    hex: `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`,
    alpha,
  }
}

interface Look {
  readonly color: Color
  readonly size: number
  readonly family: string
  readonly weight: string
  readonly italic: boolean
}

/** `top`, laid out in a page, as one SVG of `width` x `height` px without styles. */
export function standaloneSvg(top: Element, width: number, height: number): string {
  const view = top.ownerDocument.defaultView as Window & typeof globalThis
  const out = document.implementation.createDocument(SVG, 'svg', null)
  const root = out.documentElement
  const make = (name: string, attributes: Record<string, string | number>, parent: Element) => {
    const element = out.createElementNS(SVG, name)
    for (const [key, value] of Object.entries(attributes)) {
      element.setAttribute(
        key,
        typeof value === 'number' ? String(Math.round(value * 1000) / 1000) : value,
      )
    }
    parent.appendChild(element)
    return element
  }
  root.setAttribute('width', String(width))
  root.setAttribute('height', String(height))
  root.setAttribute('viewBox', `0 0 ${width} ${height}`)
  const origin = top.getBoundingClientRect()
  const boxOf = (rect: DOMRect) => ({
    x: rect.left - origin.left,
    y: rect.top - origin.top,
    width: rect.width,
    height: rect.height,
  })
  const range = top.ownerDocument.createRange()
  const measure = document.createElement('canvas').getContext('2d')
  let clips = 0

  const letter = (
    text: string,
    x: number,
    y: number,
    look: Look,
    spaced: boolean,
    parent: Element,
    more: Record<string, string> = {},
  ) => {
    const element = make(
      'text',
      {
        x,
        y,
        fill: look.color.hex,
        'font-size': look.size,
        'font-family': look.family,
        ...(look.color.alpha < 1 ? { 'fill-opacity': look.color.alpha } : {}),
        ...(look.weight === '400' ? {} : { 'font-weight': look.weight }),
        ...(look.italic ? { 'font-style': 'italic' } : {}),
        ...(spaced ? { [SPACED]: '1' } : {}),
        ...more,
      },
      parent,
    )
    element.textContent = text
  }

  /** The pieces a text is drawn in: characters, or words of a joining script. */
  const piecesOf = (text: string): { text: string; at: number }[] => {
    const parts = JOINING.test(text) ? (text.match(/\s+|\S+/g) ?? []) : clusters(text)
    let at = 0
    return parts.map((part) => {
      const piece = { text: part, at }
      at += part.length
      return piece
    })
  }

  const writeText = (node: Text, style: CSSStyleDeclaration, parent: Element) => {
    const text = node.data
    const color = colorOf(style.color)
    if (text.trim() === '' || !color || style.visibility !== 'visible') return
    const look: Look = {
      color,
      size: parseFloat(style.fontSize) || 16,
      family: style.fontFamily,
      weight: style.fontWeight,
      italic: style.fontStyle !== 'normal',
    }
    const rectOf = (from: number, to: number) => {
      range.setStart(node, from)
      range.setEnd(node, to)
      return range.getBoundingClientRect()
    }
    // The desktop cuts a long title short with an ellipsis; the document still has all of it.
    const holder = node.parentElement
    let end = Infinity
    if (holder && style.textOverflow === 'ellipsis' && holder.scrollWidth > holder.clientWidth) {
      const inner = holder.getBoundingClientRect().right - (parseFloat(style.paddingRight) || 0)
      end = inner - look.size * 0.8
    }
    let ascent = look.size * 0.9
    let content = look.size * 1.15
    if (measure) {
      measure.font = `${look.italic ? 'italic ' : ''}${look.weight} ${look.size}px ${look.family}`
      const { fontBoundingBoxAscent: above, fontBoundingBoxDescent: below } =
        measure.measureText('x')
      if (above > 0) {
        ascent = above
        content = above + below
      }
    }
    let spaced = true
    for (const piece of piecesOf(text)) {
      if (piece.text.trim() === '') {
        spaced = true
        continue
      }
      const rect = rectOf(piece.at, piece.at + piece.text.length)
      if (rect.width === 0 && rect.height === 0) continue
      const { x, y, height: tall } = boxOf(rect)
      const baseline = y + (tall - content) / 2 + ascent
      if (rect.right > end) {
        letter('…', x, baseline, look, false, parent)
        break
      }
      letter(piece.text, x, baseline, look, spaced, parent)
      spaced = false
    }
  }

  /** Characters of an SVG text where the web view put them; false when they cannot be told. */
  const splitSvgText = (source: SVGTextElement, copy: Element): boolean => {
    const style = view.getComputedStyle(source)
    const color = colorOf(style.fill)
    const text = (source.textContent ?? '').replace(/\s+/g, ' ')
    if (source.getNumberOfChars() !== text.length) return false
    const look = color && {
      color: { hex: color.hex, alpha: color.alpha * (Number(style.fillOpacity) || 0) },
      size: parseFloat(style.fontSize) || 16,
      family: style.fontFamily,
      weight: style.fontWeight,
      italic: style.fontStyle !== 'normal',
    }
    const parent = copy.parentNode as Element
    const more: Record<string, string> = Object.fromEntries(
      ['transform', 'opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'paint-order'].flatMap(
        (name) => {
          const value = copy.getAttribute(name)
          return value === null ? [] : [[name, value]]
        },
      ),
    )
    more['text-anchor'] = 'start'
    const group = out.createElementNS(SVG, 'g')
    if (look && look.color.alpha > 0 && style.visibility === 'visible') {
      let spaced = true
      let line: number | null = null
      for (const piece of piecesOf(text)) {
        if (piece.text.trim() === '') {
          spaced = true
          continue
        }
        const { x, y } = source.getStartPositionOfChar(piece.at)
        letter(piece.text, x, y, look, spaced || y !== line, group, more)
        spaced = false
        line = y
      }
    }
    parent.replaceChild(group, copy)
    return true
  }

  const writeSvg = (source: SVGSVGElement, parent: Element) => {
    const copy = out.importNode(source, true)
    parent.appendChild(copy)
    const sources = [source, ...source.querySelectorAll<SVGElement>('*')]
    const copies = [copy, ...copy.querySelectorAll<SVGElement>('*')]
    sources.forEach((element, index) => {
      const twin = copies[index] as SVGElement
      const style = view.getComputedStyle(element)
      if (SAID_IN_WORDS.has(element.localName) || style.display === 'none') {
        twin.remove()
        return
      }
      for (const { name } of [...twin.attributes]) {
        if (/^(class|style|role|tabindex|data-.*|aria-.*|on.*)$/.test(name)) {
          twin.removeAttribute(name)
        }
      }
      for (const [name, usual] of Object.entries(PRESENTATION)) {
        const value = style.getPropertyValue(name)
        if (value === '') continue
        if (value === usual && !INHERITED.has(name)) twin.removeAttribute(name)
        else twin.setAttribute(name, value)
      }
    })
    sources.forEach((element, index) => {
      if (element.localName !== 'text' || !copies[index]?.parentNode) return
      const twin = copies[index] as SVGElement
      if (splitSvgText(element as SVGTextElement, twin)) return
      const style = view.getComputedStyle(element)
      for (const name of ['font-size', 'font-family', 'font-weight', 'font-style', 'text-anchor']) {
        twin.setAttribute(name, style.getPropertyValue(name))
      }
      const color = colorOf(style.fill)
      if (color) twin.setAttribute('fill', color.hex)
      twin.setAttribute(SPACED, '1')
    })
    const { x, y, width: wide, height: tall } = boxOf(source.getBoundingClientRect())
    copy.setAttribute('x', String(x))
    copy.setAttribute('y', String(y))
    copy.setAttribute('width', String(wide))
    copy.setAttribute('height', String(tall))
  }

  const writeBox = (element: HTMLElement, into: Element) => {
    const style = view.getComputedStyle(element)
    if (style.display === 'none') return
    const box = boxOf(element.getBoundingClientRect())
    const parent =
      Number(style.opacity) < 1 ? make('g', { opacity: Number(style.opacity) }, into) : into
    const edges = {
      top: parseFloat(style.borderTopWidth) || 0,
      right: parseFloat(style.borderRightWidth) || 0,
      bottom: parseFloat(style.borderBottomWidth) || 0,
      left: parseFloat(style.borderLeftWidth) || 0,
    }
    if (style.visibility === 'visible' && box.width > 0 && box.height > 0) {
      const paint = (value: string, x: number, y: number, wide: number, tall: number) => {
        const color = colorOf(value)
        if (!color || wide <= 0 || tall <= 0) return
        make(
          'rect',
          {
            x,
            y,
            width: wide,
            height: tall,
            fill: color.hex,
            ...(color.alpha < 1 ? { 'fill-opacity': color.alpha } : {}),
          },
          parent,
        )
      }
      const { x, y, width: wide, height: tall } = box
      paint(style.backgroundColor, x, y, wide, tall)
      paint(style.borderTopColor, x, y, wide, edges.top)
      paint(style.borderBottomColor, x, y + tall - edges.bottom, wide, edges.bottom)
      paint(style.borderLeftColor, x, y, edges.left, tall)
      paint(style.borderRightColor, x + wide - edges.right, y, edges.right, tall)
    }
    let inside = parent
    if (style.overflowX !== 'visible' && style.display !== 'contents') {
      clips += 1
      const id = `cut${clips}`
      const clip = make('clipPath', { id }, make('defs', {}, parent))
      make(
        'rect',
        {
          x: box.x + edges.left,
          y: box.y + edges.top,
          width: Math.max(0, box.width - edges.left - edges.right),
          height: Math.max(0, box.height - edges.top - edges.bottom),
        },
        clip,
      )
      inside = make('g', { 'clip-path': `url(#${id})` }, parent)
    }
    for (const child of element.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) writeText(child as Text, style, inside)
      else if (child.nodeType !== Node.ELEMENT_NODE) continue
      else if ((child as Element).localName === 'svg') writeSvg(child as SVGSVGElement, inside)
      else writeBox(child as HTMLElement, inside)
    }
  }

  writeBox(top as HTMLElement, root)
  return new XMLSerializer().serializeToString(out)
}
