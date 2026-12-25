/**
 * Lists whose bullets are drawn, not written, as browsers print them. The
 * analysis sees only the words and keeps the entries as the lines of one
 * paragraph.
 */
import type { Rect } from '../../../../../../../../packages/pdf2docx/src/geometry'
import type {
  Line,
  PageBlock,
  RawPath,
  TextBlock,
} from '../../../../../../../../packages/pdf2docx/src/ir'

/** a bullet against the letters beside it: its size, and the gap to them */
const SIZE = [0.12, 0.65] as const
const GAP = [0.15, 2.8] as const
/** its middle above the line the letters stand on */
const HEIGHT = [0.05, 0.65] as const
/** bullets of one list stand under each other, to this many points */
const SAME_COLUMN = 1.5
/** and deeper ones at least this much further in */
const DEEPER = 4

interface Dot extends Rect {
  marker: string
}

function dotsOf(paths: readonly RawPath[]): Dot[] {
  const dots: Dot[] = []
  for (const { subpaths, filled, stroked } of paths) {
    if (!filled && !stroked) continue
    for (const { points, hasCurves } of subpaths) {
      if (points.length < 3) continue
      const xs = points.map((p) => p.x)
      const ys = points.map((p) => p.y)
      const box = {
        x0: Math.min(...xs),
        y0: Math.min(...ys),
        x1: Math.max(...xs),
        y1: Math.max(...ys),
      }
      const [w, h] = [box.x1 - box.x0, box.y1 - box.y0]
      if (w < 1 || w > 12 || Math.abs(w - h) > 0.35 * Math.max(w, h)) continue
      dots.push({ ...box, marker: !filled ? '◦' : hasCurves ? '•' : '▪' })
    }
  }
  // one alone is a mark of another kind, or a speck
  return dots.filter((dot) =>
    dots.some(
      (o) => Math.abs(o.x0 - dot.x0) <= SAME_COLUMN && Math.abs(o.y0 - dot.y0) > o.y1 - o.y0,
    ),
  )
}

const within = (v: number, [low, high]: readonly [number, number]) => v >= low && v <= high

function dotOf(line: Line, dots: readonly Dot[], rtl: boolean): Dot | undefined {
  const size = Math.max(0, ...line.spans.map((s) => s.fontSize))
  if (size === 0) return undefined
  return dots.find(
    (dot) =>
      within((dot.x1 - dot.x0) / size, SIZE) &&
      within((rtl ? dot.x0 - line.box.x1 : line.box.x0 - dot.x1) / size, GAP) &&
      within(((dot.y0 + dot.y1) / 2 - line.baseline) / size, HEIGHT),
  )
}

const textBlock = (from: TextBlock, lines: Line[]): TextBlock => ({
  ...from,
  lines: [{ ...lines[0]!, hardBreakBefore: false }, ...lines.slice(1)],
  box: {
    x0: Math.min(...lines.map((l) => l.box.x0)),
    y0: Math.min(...lines.map((l) => l.box.y0)),
    x1: Math.max(...lines.map((l) => l.box.x1)),
    y1: Math.max(...lines.map((l) => l.box.y1)),
  },
})

/** The blocks with the entries of such lists as list items; `keep` are left as they are */
export function drawnBullets(
  blocks: readonly PageBlock[],
  paths: readonly RawPath[],
  keep: (block: PageBlock) => boolean,
): PageBlock[] {
  const dots = dotsOf(paths)
  if (dots.length === 0) return [...blocks]
  const out: PageBlock[] = []
  /** the entries of the list that is being gone through, with where their bullets stand */
  let list: { item: TextBlock; dot: Dot }[] = []
  const endList = () => {
    if (list.length === 0) return
    const outside = (a: Dot) => (list[0]!.item.dir === 'rtl' ? -a.x0 : a.x0)
    for (const { item, dot } of list) {
      const further = new Set<number>()
      for (const other of list) {
        const at = outside(other.dot)
        if (at < outside(dot) - DEEPER && ![...further].some((x) => Math.abs(x - at) < DEEPER))
          further.add(at)
      }
      item.list!.level = further.size
    }
    list = []
  }
  for (const block of blocks) {
    const found =
      block.kind === 'text' && !block.list && !block.tocEntry && !keep(block)
        ? block.lines.map((line) => dotOf(line, dots, block.dir === 'rtl'))
        : []
    if (block.kind !== 'text' || !found.some(Boolean)) {
      endList()
      out.push(block)
      continue
    }
    const first = found.findIndex(Boolean)
    if (first > 0) {
      endList()
      out.push(textBlock(block, block.lines.slice(0, first)))
    }
    for (let at = first; at < block.lines.length;) {
      let end = at + 1
      while (end < block.lines.length && !found[end]) end++
      const dot = found[at]!
      const item: TextBlock = {
        ...textBlock(block, block.lines.slice(at, end)),
        list: { kind: 'bullet', level: 0, marker: dot.marker },
      }
      list.push({ item, dot })
      out.push(item)
      at = end
    }
  }
  endList()
  return out
}
