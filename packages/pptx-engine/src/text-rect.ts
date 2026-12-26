/** The part of a shape's box its text is laid out in: the geometry's own text rectangle. */
import { evalGuides } from './custgeom'
import { PRESET_TEXT_RECTS } from './preset-text-rects'

/** Distances from the sides of the box, in the unit of the size given. */
export interface TextRect {
  l: number
  t: number
  r: number
  b: number
}

interface PresetRect {
  guides: Array<{ name: string; fmla: string }>
  sides: string[]
}
let byPreset: Map<string, PresetRect> | undefined

function presetRects(): Map<string, PresetRect> {
  if (byPreset) return byPreset
  byPreset = new Map()
  for (const [names, guides, sides] of PRESET_TEXT_RECTS) {
    const rect: PresetRect = {
      guides: guides
        .split('|')
        .filter(Boolean)
        .map((g) => {
          const eq = g.indexOf('=')
          return { name: g.slice(0, eq), fmla: g.slice(eq + 1) }
        }),
      sides: sides.split(' '),
    }
    for (const name of names.split(' ')) byPreset.set(name, rect)
  }
  return byPreset
}

/**
 * How far a preset geometry keeps its text from the sides of the box; undefined when the text
 * has the whole box. `adjust` holds the shape's own avLst values, as they stand in the file.
 */
export function presetTextRect(
  preset: string | undefined,
  w: number,
  h: number,
  adjust?: Record<string, number>,
): TextRect | undefined {
  const rect = preset ? presetRects().get(preset) : undefined
  if (!rect || !(w > 0) || !(h > 0)) return undefined
  const env = evalGuides(
    rect.guides.map((g) => {
      const own = g.fmla.startsWith('val ') ? adjust?.[g.name] : undefined
      return own === undefined ? g : { name: g.name, fmla: `val ${own}` }
    }),
    w,
    h,
  )
  const [l, t, r, b] = rect.sides.map((s) => env[s] ?? 0) as [number, number, number, number]
  // an adjustment can turn the rectangle inside out; the box is all there is then
  if (![l, t, r, b].every(Number.isFinite) || r <= l || b <= t) return undefined
  return { l, t, r: w - r, b: h - b }
}
