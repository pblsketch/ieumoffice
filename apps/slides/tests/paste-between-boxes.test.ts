/**
 * Text copied out of one box and pasted into another. The browser copies the editor's own elements,
 * with the numbers their runs trace back by; in the other box those are the numbers of other runs,
 * and text took the size of whatever run had its number there.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { HeuristicMetrics, layoutText, makeViewport } from '@genoffice/pptx-render'
import type { Paragraph } from '@genoffice/pptx-engine'
import { applyEditParagraphs } from '@genoffice/pptx-ops'
import {
  adoptPasted,
  extractParagraphs,
  nameTraces,
  populateEditorDom,
  selectionMarkup,
} from '../src/renderer/TextEditOverlay'

const vp = makeViewport({ cx: 12192000, cy: 6858000 }, 1280)

/** The editor of a box with this text, as it is opened */
function open(id: string, paragraphs: Paragraph[]): HTMLElement {
  const div = document.createElement('div')
  document.body.appendChild(div)
  const { lines } = layoutText({
    body: { paragraphs, insets: { l: 0, t: 0, r: 0, b: 0 } },
    boxWidthPx: 800,
    boxHeightPx: 400,
    metrics: new HeuristicMetrics(),
    vp,
  })
  populateEditorDom(div, lines)
  nameTraces(div, id)
  return div
}

const source = (): Paragraph[] => [
  {
    runs: [
      { text: 'abc ', fontSize: 18 },
      { text: 'def', fontSize: 24 },
      { text: '2', fontSize: 24, baseline: 30 },
    ],
  },
]
const target = (): Paragraph[] => [
  {
    runs: [
      { text: 'here: ', fontSize: 10.5 },
      { text: 'x', fontSize: 40 },
    ],
  },
]

afterEach(() => document.body.replaceChildren())

describe('text copied from one box to another', () => {
  it('keeps the size it has there', () => {
    const from = open('a', source())
    window.getSelection()!.selectAllChildren(from)
    const { html } = selectionMarkup(from)!
    const to = open('b', target())
    to.firstElementChild!.insertAdjacentHTML('beforeend', html)
    adoptPasted(to)
    const runs = applyEditParagraphs(target(), extractParagraphs(to, 1))[0]!.runs
    expect(runs.map((r) => [r.text, r.fontSize])).toEqual([
      ['here: ', 10.5],
      ['x', 40],
      ['abc ', 18],
      ['def', 24],
      ['2', 24],
    ])
  })

  it('in the box it comes from still is the run it was', () => {
    const div = open('a', source())
    const before = extractParagraphs(div, 1)[0]!.runs
    window.getSelection()!.selectAllChildren(div)
    div.firstElementChild!.insertAdjacentHTML('beforeend', selectionMarkup(div)!.html)
    adoptPasted(div)
    expect(extractParagraphs(div, 1)[0]!.runs).toEqual([...before, ...before])
  })
})

/** What is copied with `from`..`to` of the text node `text` is in selected */
function copyOf(div: HTMLElement, text: string, from = 0, to = text.length) {
  const walker = document.createTreeWalker(div, NodeFilter.SHOW_TEXT)
  let node = walker.nextNode()
  while (node && node.textContent !== text) node = walker.nextNode()
  window.getSelection()!.setBaseAndExtent(node!, from, node!, to)
  return selectionMarkup(div)!
}

describe('what a selection is copied as', () => {
  it('is in points, and holds nothing of the lines it was laid out in', () => {
    const div = open('a', source())
    window.getSelection()!.selectAllChildren(div)
    const { html, text } = selectionMarkup(div)!
    expect(text).toBe('abc def2')
    expect(html.match(/font-size: [^;"]*/g)).toEqual([
      'font-size: 18pt',
      'font-size: 24pt',
      'font-size: 24pt',
    ])
    expect(html).not.toMatch(/line-height|margin-top|position:|width:/)
    expect(div.innerHTML).toContain('line-height')
  })

  it('from inside a run is that run, in its own box and in another', () => {
    const paragraphs: Paragraph[] = [{ runs: [{ text: 'wording', fontSize: 18, bold: true }] }]
    const div = open('a', paragraphs)
    const { html, text } = copyOf(div, 'wording', 0, 4)
    expect(text).toBe('word')
    const to = open('b', target())
    to.firstElementChild!.insertAdjacentHTML('beforeend', html)
    adoptPasted(to)
    expect(extractParagraphs(to, 1)[0]!.runs.at(-1)).toMatchObject({
      text: 'word',
      fontSize: 18,
      bold: true,
    })
    div.firstElementChild!.insertAdjacentHTML('beforeend', html)
    adoptPasted(div)
    const runs = applyEditParagraphs(paragraphs, extractParagraphs(div, 1))[0]!.runs
    expect(runs.map((r) => [r.text, r.fontSize])).toEqual([['wordingword', 18]])
  })
})
