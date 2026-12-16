/**
 * Colors of a slide infographic: the caller's accent palette, light tints of
 * it for card fills, and a text color picked for contrast on every fill.
 */

const HEX6 = /^#[0-9a-f]{6}$/i

/** Used when the caller's palette holds no usable color. */
export const FALLBACK_PALETTE: readonly string[] = [
  '#2563EB',
  '#D97706',
  '#059669',
  '#7C3AED',
  '#DC2626',
  '#0891B2',
]

/** `#RRGGBB` in upper case, or null. */
export function normalizeHex(color: string | undefined): string | null {
  if (typeof color !== 'string') return null
  const trimmed = color.trim()
  return HEX6.test(trimmed) ? trimmed.toUpperCase() : null
}

export function usablePalette(colors: readonly string[] | undefined): string[] {
  const out = (colors ?? []).map(normalizeHex).filter((c): c is string => c !== null)
  return out.length ? out : [...FALLBACK_PALETTE]
}

function channels(hex: string): [number, number, number] {
  return [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as [number, number, number]
}

function toHex(rgb: readonly number[]): string {
  return `#${rgb
    .map((c) =>
      Math.max(0, Math.min(255, Math.round(c)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')
    .toUpperCase()}`
}

/** `color` moved toward `toward` by `amount` (0 keeps the color, 1 gives `toward`). */
export function mix(color: string, toward: string, amount: number): string {
  const a = channels(color)
  const b = channels(toward)
  return toHex(a.map((c, i) => c + (b[i]! - c) * amount))
}

/** WCAG relative luminance. */
function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast ratio of two colors, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/** Contrast that body text needs (WCAG AA). */
export const READABLE_CONTRAST = 4.5

/**
 * `preferred` when it reads on `fill`; otherwise whichever of `dark` and
 * white contrasts more with it.
 */
export function readableOn(fill: string, preferred: string, dark: string): string {
  if (contrastRatio(fill, preferred) >= READABLE_CONTRAST) return preferred
  return contrastRatio(fill, dark) >= contrastRatio(fill, '#FFFFFF') ? dark : '#FFFFFF'
}
