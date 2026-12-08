import { SearchQuery } from '@codemirror/search'
import { StateEffect, StateField, type Text } from '@codemirror/state'
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view'
import type { FindOptions } from '@genoffice/ui'

export interface FindRange {
  from: number
  to: number
}

export const setFindHits = StateEffect.define<{ ranges: FindRange[]; active: number }>()
export const setActiveFindHit = StateEffect.define<{
  ranges: FindRange[]
  prev: number
  active: number
}>()

const hit = Decoration.mark({ class: 'search-hit' })
const activeHit = Decoration.mark({ class: 'search-hit search-hit-active' })
const MAX_MATCHES = 20_000
const MAX_DECORATED = 2_000

function decoratedWindow(total: number, active: number): { start: number; end: number } {
  if (total <= MAX_DECORATED) return { start: 0, end: total }
  const half = MAX_DECORATED >> 1
  const start = Math.max(0, Math.min(total - MAX_DECORATED, active - half))
  return { start, end: start + MAX_DECORATED }
}

function decoratedSlice(ranges: FindRange[], active: number): DecorationSet {
  if (ranges.length === 0) return Decoration.none
  const { start, end } = decoratedWindow(ranges.length, active)
  const builder: ReturnType<Decoration['range']>[] = []
  for (let i = start; i < end; i++) {
    const r = ranges[i]!
    builder.push((i === active ? activeHit : hit).range(r.from, r.to))
  }
  return Decoration.set(builder, true)
}

/** find hits painted by the app's own panel (CodeMirror's search panel is not used) */
export const findHighlight = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes)
    for (const e of tr.effects) {
      if (e.is(setFindHits)) {
        deco = decoratedSlice(e.value.ranges, e.value.active)
      } else if (e.is(setActiveFindHit)) {
        const { ranges, prev, active } = e.value
        const prevWin = decoratedWindow(ranges.length, prev)
        const nextWin = decoratedWindow(ranges.length, active)
        if (prevWin.start !== nextWin.start || prevWin.end !== nextWin.end) {
          deco = decoratedSlice(ranges, active)
        } else {
          const prevRange = ranges[prev] ?? null
          const range = ranges[active] ?? null
          const add: ReturnType<Decoration['range']>[] = []
          if (prevRange && prev !== active) add.push(hit.range(prevRange.from, prevRange.to))
          if (range) add.push(activeHit.range(range.from, range.to))
          deco = deco.update({
            filter: (from, to) =>
              !(
                (prevRange && from === prevRange.from && to === prevRange.to) ||
                (range && from === range.from && to === range.to)
              ),
            add,
          })
        }
      }
    }
    return deco
  },
  provide: (f) => EditorView.decorations.from(f),
})

const WORD_CHAR_RE = /[\p{L}\p{N}_]/u

function isAscii(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    if (s.charCodeAt(i) > 0x7f) return false
  }
  return true
}

function isWordCharAt(str: string, pos: number): boolean {
  if (pos < 0 || pos >= str.length) return false
  return WORD_CHAR_RE.test(str[pos]!)
}

export function collectMatches(doc: Text, query: string, opts: FindOptions): FindRange[] {
  if (!query) return []
  const asciiQuery = isAscii(query)
  // Fast line-by-line indexOf scan for single-line literal queries (avoids per-codepoint NFKD in SearchCursor).
  if (!query.includes('\n') && !query.includes('\r') && (opts.matchCase || asciiQuery)) {
    const needle = opts.matchCase ? query : query.toLowerCase()
    const qLen = needle.length
    const out: FindRange[] = []
    let lineOffset = 0
    let fallbackNeeded = false
    const iter = doc.iterLines()
    while (!iter.next().done) {
      const line = iter.value
      const hay = opts.matchCase ? line : line.toLowerCase()
      if (hay.length !== line.length) {
        fallbackNeeded = true
        break
      }
      if (hay.length >= qLen) {
        let pos = 0
        while (pos <= hay.length - qLen) {
          const idx = hay.indexOf(needle, pos)
          if (idx === -1) break
          const to = idx + qLen
          if (!opts.wholeWord || (!isWordCharAt(line, idx - 1) && !isWordCharAt(line, to))) {
            out.push({ from: lineOffset + idx, to: lineOffset + to })
            if (out.length >= MAX_MATCHES) return out
            pos = to
          } else {
            pos = idx + 1
          }
        }
      }
      // +1 skips the '\n' line break in CodeMirror's Text model
      lineOffset += line.length + 1
    }
    if (!fallbackNeeded) return out
  }
  // Fallback to CodeMirror SearchQuery for multi-line or non-length-preserving Unicode case folding.
  const q = new SearchQuery({
    search: query,
    caseSensitive: opts.matchCase,
    wholeWord: opts.wholeWord,
    literal: true,
  })
  const out: FindRange[] = []
  const cursor = q.getCursor(doc)
  for (let m = cursor.next(); !m.done; m = cursor.next()) {
    out.push({ from: m.value.from, to: m.value.to })
    if (out.length >= MAX_MATCHES) break
  }
  return out
}
