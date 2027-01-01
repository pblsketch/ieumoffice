/**
 * The sizes the style info tells are the ones the chart is drawn at, part by part: those the file
 * states, and the defaults of a chart that states none.
 */
import { describe, expect, it } from 'vitest'
import {
  CHART_TEXT_PARTS,
  addChart,
  createBlankPptx,
  editChartElement,
  openPptx,
  savePptx,
  type ChartTextSizes,
  type NewChartKind,
  type NewChartOptions,
} from '@genoffice/pptx-engine'
import { buildRenderSlide } from '../src/build-slide'
import type { ChartRenderNode } from '../src/render-tree'

const OFF = { x: 0, y: 0, cx: 11000000, cy: 6400000 }
/** A size of its own for each part, none of them a default. */
const SIZES = Object.fromEntries(
  CHART_TEXT_PARTS.map((part, i) => [part, 11 + i * 0.5]),
) as Required<ChartTextSizes>

/** the slide is 960 pt wide and drawn 960 px wide: a point is a pixel */
async function drawn(kind: NewChartKind, sizes?: ChartTextSizes, more?: Partial<NewChartOptions>) {
  const opened = await openPptx(await createBlankPptx())
  addChart(opened, 0, {
    kind,
    categories: ['CatA', 'CatB', 'CatC'],
    series: [
      { name: 'SerOne', values: [7.31, 3.17, 5.23] },
      { name: 'SerTwo', values: [2.19, 6.41, 4.37] },
    ],
    title: 'Heading',
    catAxisTitle: 'AcrossTitle',
    valAxisTitle: 'UpTitle',
    legendPos: 'r',
    dataLabels: true,
    offset: OFF,
    ...more,
  })
  const slide = () => opened.deck.slides[0]!
  const id = () => slide().elements.find((e) => e.type === 'chart')!.id
  if (sizes) expect(editChartElement(opened, 0, id(), { textSizes: sizes })).toBe(true)
  const again = await openPptx(await savePptx(opened))
  return buildRenderSlide(again.deck.slides[0]!, again.deck.size, { fitWidthPx: 960 })
    .nodes[0] as ChartRenderNode
}

const sizeOf = (node: ChartRenderNode, text: string | RegExp) => {
  const found = node.labels.filter((l) =>
    typeof text === 'string' ? l.text === text : text.test(l.text),
  )
  return [...new Set(found.map((l) => Math.round(l.fontSizePx * 10) / 10))]
}
/** Where each part is seen: a text only it draws. */
const seen = (kind: NewChartKind): Partial<Record<keyof ChartTextSizes, string | RegExp>> => {
  const wholeNumber = /^-?\d+(\.0)?$/
  const pie = kind === 'pie' || kind === 'doughnut' || kind === 'pie3D'
  return {
    title: 'Heading',
    legend: pie
      ? 'CatA'
      : kind === 'surface3D' || kind === 'contour'
        ? /^[\d.]+-[\d.]+$/
        : 'SerOne',
    ...(pie
      ? {}
      : {
          // a radar has no axis titles, and a surface's are written to the file and not drawn here
          ...(kind === 'surface3D' || kind === 'contour' || kind === 'radar'
            ? {}
            : { catAxisTitle: 'AcrossTitle', valAxisTitle: 'UpTitle' }),
          ...(kind.startsWith('scatter')
            ? {}
            : { catAxis: 'CatA', ...(kind === 'contour' ? {} : { valAxis: wholeNumber }) }),
        }),
    // a radar's labels are written to the file and not drawn here
    ...(kind === 'surface3D' || kind === 'contour' || kind === 'radar'
      ? {}
      : { dataLabels: /^(7\.31|3\.17|5\.23)$/ }),
  }
}

/** barDir: 'bar' turns a kind on its side */
const KINDS: Array<[NewChartKind, Partial<NewChartOptions>?]> = [
  ['bar'],
  ['barStacked'],
  ['line'],
  ['area'],
  ['pie'],
  ['pie3D'],
  ['doughnut'],
  ['scatter'],
  ['radar'],
  ['surface3D'],
  ['contour'],
  ['bar3D'],
  ['line3D'],
  ['area3D'],
  ['comboBarLine'],
  ['comboAreaColumn'],
  ['bar', { barDir: 'bar' }],
  ['bar3D', { barDir: 'bar' }],
]

describe('the sizes of a chart’s text', () => {
  it.each(KINDS)('%s %o: what the style info tells is what is drawn', async (kind, more) => {
    for (const sizes of [undefined, SIZES]) {
      const node = await drawn(kind, sizes, more)
      const told = node.styleInfo!.textSizes!
      for (const [part, text] of Object.entries(seen(kind)) as Array<
        [keyof ChartTextSizes, string | RegExp]
      >) {
        const at = sizeOf(node, text)
        // a ribbon or area in space names its series along the depth axis too
        if (part === 'legend' && /^(line|area|surface)3D$/.test(kind))
          expect.soft(at).toContain(told[part])
        else expect.soft({ part, at }).toEqual({ part, at: [told[part]] })
        if (sizes) expect.soft(told[part], part).toBe(SIZES[part])
      }
    }
  })

  it('tells only the parts the chart shows, and none for a 2014 kind', async () => {
    const bare = await drawn('bar', undefined, {
      title: '',
      catAxisTitle: '',
      valAxisTitle: '',
      legendPos: 'none',
      dataLabels: false,
    })
    expect(Object.keys(bare.styleInfo!.textSizes!)).toEqual(['catAxis', 'valAxis'])
    const funnel = await drawn('funnel')
    expect(funnel.styleInfo!.textSizes).toBeUndefined()
  })
})
