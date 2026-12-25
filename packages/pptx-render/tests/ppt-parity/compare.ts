/** Lays the parity decks out with our engine and lists where the result differs from PowerPoint. */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as opentype from 'opentype.js'
import { openPptx } from '@genoffice/pptx-engine'
import {
  buildRenderSlide,
  OpentypeMetrics,
  type FontMetricsProvider,
  type OpentypeFontLike,
  type RenderNode,
  type RenderTextLayout,
  type RunStyle,
} from '../../src/index'
import { buildDeck, FONT_FILES, type ParityDeck } from './decks'

const here = dirname(fileURLToPath(import.meta.url))
const repo = resolve(here, '../../../..')

/** [text, left, top, height, width] in points, measured from the box. PowerPoint's height covers the
 * space around a paragraph; its width is null where it counts more than the ink. */
export type Line = [string, number, number, number, number | null]
export interface BoxAnswer {
  /** Shape height, or the row height for a table cell */
  h: number
  lines: Line[]
}
export interface Expected {
  powerpoint: string
  decks: Record<string, { fingerprint: string; boxes: Record<string, BoxAnswer> }>
}

export const CHECKS = ['lines', 'width', 'left', 'top', 'height'] as const
export type Check = (typeof CHECKS)[number]
/** Box names that differ, per check */
export type Gaps = Record<Check, string[]>

const fonts = new Map<string, OpentypeFontLike>()
function font(style: RunStyle): OpentypeFontLike | undefined {
  const files = FONT_FILES[style.fontFamily]
  if (!files) return undefined
  const file = resolve(repo, style.bold ? files.bold : files.regular)
  let f = fonts.get(file)
  if (!f) {
    const b = readFileSync(file)
    f = opentype.parse(
      b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer,
    ) as unknown as OpentypeFontLike
    fonts.set(file, f)
  }
  return f
}

export const bundledMetrics = (): FontMetricsProvider => new OpentypeMetrics(font)

/** PowerPoint reports the stored characters: ignore spacing and the case an all-caps run shows */
const key = (t: string): string => t.replace(/\s+/g, '').toLowerCase()

function linesOf(text: RenderTextLayout, k: number): Line[] {
  return text.lines.map((l) => {
    const runs = [...l.runs]
      .filter((r) => !r.isBullet)
      .sort((a, b) => (a.logicalOrder ?? 0) - (b.logicalOrder ?? 0))
    const left = Math.min(...runs.map((r) => r.x))
    const right = Math.max(...runs.map((r) => r.x + r.widthPx))
    return [
      runs.map((r) => r.text).join('') + (l.trailingText ?? ''),
      runs.length ? (text.insets.l + left) / k : 0,
      (text.insets.t + l.top) / k,
      l.height / k,
      runs.length ? (right - left) / k : 0,
    ]
  })
}

/** Name -> our answer, in the same shape as PowerPoint's */
export async function layOut(
  deck: ParityDeck,
  metrics: FontMetricsProvider,
): Promise<Map<string, BoxAnswer & { turned: boolean }>> {
  const { deck: model } = await openPptx(await buildDeck(deck))
  const out = new Map<string, BoxAnswer & { turned: boolean }>()
  for (const slide of model.slides) {
    const names = new Map(slide.elements.map((e) => [e.id, e.name ?? '']))
    const rs = buildRenderSlide(slide, model.size, { fitWidthPx: 1920, metrics })
    const k = rs.widthPx / 960
    const visit = (n: RenderNode): void => {
      const name = names.get(n.sourceId)
      if (n.decoration || name === undefined) return
      if (n.type === 'table') {
        for (const c of n.cells)
          out.set(`${name} | ${c.row + 1},${c.col + 1}`, {
            h: c.h / k,
            lines: c.text ? linesOf(c.text, k) : [],
            turned: false,
          })
      } else if ((n.type === 'shape' || n.type === 'text') && n.text) {
        out.set(name, { h: n.box.h / k, lines: linesOf(n.text, k), turned: !!n.text.vert })
      }
    }
    rs.nodes.forEach(visit)
  }
  return out
}

const near = (a: number, b: number, tolerance: number): boolean => Math.abs(a - b) <= tolerance

export function differences(
  expected: Record<string, BoxAnswer>,
  ours: Map<string, BoxAnswer & { turned: boolean }>,
): Gaps {
  const gaps: Gaps = { lines: [], width: [], left: [], top: [], height: [] }
  for (const [name, want] of Object.entries(expected)) {
    const got = ours.get(name)
    const w = want.lines.filter((l) => key(l[0]))
    const g = (got?.lines ?? []).filter((l) => key(l[0]))
    if (w.map((l) => key(l[0])).join('\n') !== g.map((l) => key(l[0])).join('\n')) {
      gaps.lines.push(name)
      continue // positions of different lines say nothing
    }
    if (got!.turned || !w.length) continue
    const cell = / \| \d+,\d+$/.test(name)
    if (!w.every((l, i) => l[4] === null || near(l[4], g[i]![4]!, Math.max(0.8, l[4] * 0.006))))
      gaps.width.push(name)
    if (!cell && !w.every((l, i) => near(l[1], g[i]![1], 1))) gaps.left.push(name)
    // Cell bounds leave the top inset out, so only the pitch of a cell's lines can be compared
    const [dw, dg] = cell ? [w[0]![2], g[0]![2]] : [0, 0]
    // Our line sits inside PowerPoint's, which also holds the paragraph's space before and after
    // (and drops the extra leading under the last line of the box)
    const inside = (l: Line, m: Line, last: boolean): boolean =>
      m[2] - dg >= l[2] - dw - 0.8 && (last || m[2] - dg + m[3] <= l[2] - dw + l[3] + 0.8)
    if (!w.every((l, i) => inside(l, g[i]!, i === w.length - 1))) gaps.top.push(name)
    if (cell && !near(want.h, got!.h, 0.8)) gaps.height.push(name)
  }
  return gaps
}
