import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HeuristicMetrics, layoutText, makeViewport } from '@genoffice/pptx-render'
import type { Paragraph } from '@genoffice/pptx-engine'
import { populateEditorDom } from '../src/renderer/TextEditOverlay'
import { refitLines, respace } from '../src/renderer/edit-lines'

const vp = makeViewport({ cx: 12192000, cy: 6858000 }, 1280)
const layout = (paragraphs: Paragraph[]) =>
  layoutText({
    body: { paragraphs, insets: { l: 0, t: 0, r: 0, b: 0 } },
    boxWidthPx: 800,
    boxHeightPx: 400,
    metrics: new HeuristicMetrics(),
    vp,
  })

let div: HTMLElement
const open = (paragraphs: Paragraph[]) => {
  div = document.createElement('div')
  div.dataset.norm = '1'
  document.body.appendChild(div)
  populateEditorDom(div, layout(paragraphs).lines)
  return [...div.children] as HTMLElement[]
}
const heights = (p: HTMLElement) =>
  [p, ...p.querySelectorAll<HTMLElement>('span')]
    .map((el) => parseFloat(el.style.lineHeight))
    .filter((h) => h > 0)
/** the size of all or part of a paragraph, as the size box of the ribbon sets it */
const resize = (p: HTMLElement, px: number) => {
  const run = p.querySelector<HTMLElement>('[data-run-container]')!
  const sized = document.createElement('span')
  sized.style.fontSize = `${px}px`
  sized.append(...run.childNodes)
  run.appendChild(sized)
  refitLines(p)
}

beforeEach(() => {
  // jsdom hands no font size down from an element to what is in it
  vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => {
    let from: HTMLElement | null = el as HTMLElement
    while (from && !from.style.fontSize) from = from.parentElement
    return { fontSize: from?.style.fontSize ?? '' } as CSSStyleDeclaration
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  div.remove()
})

describe('the lines of text that is being edited', () => {
  const text = (value: string, more: Partial<Paragraph> = {}): Paragraph => ({
    runs: [{ text: value, fontSize: 18 }],
    ...more,
  })

  it('are as high as the layout makes them once the text is larger or smaller', () => {
    for (const fontSize of [40, 10]) {
      const [p] = open([text('one', { lineHeight: 150 })])
      resize(p!, (fontSize * 96) / 72)
      const [line] = layout([{ runs: [{ text: 'one', fontSize }], lineHeight: 150 }]).lines
      expect(Math.max(...heights(p!))).toBeCloseTo(line!.height, 1)
    }
  })

  it('rise only where larger text is among smaller', () => {
    const [p] = open([
      {
        runs: [
          { text: 'small ', fontSize: 18 },
          { text: 'large', fontSize: 18 },
        ],
      },
    ])
    const before = parseFloat(p!.style.lineHeight)
    const large = p!.querySelectorAll<HTMLElement>('[data-run-container]')[1]!
    large.style.fontSize = '48px'
    refitLines(p!)
    expect(parseFloat(p!.style.lineHeight)).toBeCloseTo(before, 3)
    expect(Math.max(...heights(p!))).toBeCloseTo(before * 2, 1)
  })

  it('follow a new line spacing', () => {
    const [p] = open([text('one')])
    const before = parseFloat(p!.style.lineHeight)
    p!.dataset.lineSpacingPct = '200'
    refitLines(p!)
    expect(parseFloat(p!.style.lineHeight)).toBeCloseTo(before * 2, 1)
    p!.dataset.lineSpacingPt = '30'
    refitLines(p!)
    expect(p!.style.lineHeight).toBe('40px')
  })

  it('make room for a space before or after the paragraph', () => {
    const [first, second] = open([text('one'), text('two', { spaceBefore: 6 })])
    expect(parseFloat(second!.style.marginTop)).toBeCloseTo(8, 1)
    respace(second!, 'before', 12)
    expect(parseFloat(second!.style.marginTop)).toBeCloseTo(16, 1)
    respace(first!, 'after', 6)
    expect(parseFloat(second!.style.marginTop)).toBeCloseTo(24, 1)
    respace(first!, 'before', 30)
    expect(first!.style.marginTop).toBe('')
  })
})
