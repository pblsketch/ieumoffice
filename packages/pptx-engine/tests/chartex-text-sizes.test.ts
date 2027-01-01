/**
 * Text sizes in the charts of the 2014 extension. PowerPoint draws these from the runs, or the end
 * of a paragraph without any, and passes over the paragraph's default run (measured in PowerPoint
 * 16 on all seven kinds).
 */
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import {
  addChart,
  chartTextPartsOf,
  chartTextSizes,
  createBlankPptx,
  editChartElement,
  openPptx,
  parseChartExXml,
  savePptx,
  withChartexTextSizes,
  type ChartElement,
  type ChartTextPart,
  type NewChartKind,
} from '../src/index'

const PARTS: Record<string, ChartTextPart[]> = {
  treemap: ['title', 'legend', 'dataLabels'],
  sunburst: ['title', 'dataLabels'],
  histogram: ['title', 'catAxis', 'valAxis'],
  pareto: ['title', 'catAxis', 'valAxis'],
  boxWhisker: ['title', 'catAxis', 'valAxis'],
  waterfall: ['title', 'catAxis', 'valAxis', 'legend', 'dataLabels'],
  funnel: ['title', 'catAxis', 'dataLabels'],
}

type Opened = Awaited<ReturnType<typeof openPptx>>
const chartOf = (opened: Opened) =>
  opened.deck.slides[0]!.elements.find((e) => e.type === 'chart') as ChartElement

async function reopen(opened: Opened) {
  const bytes = await savePptx(opened)
  const xml = await (await JSZip.loadAsync(bytes)).file('ppt/charts/chartEx1.xml')!.async('string')
  return { xml, opened: await openPptx(bytes) }
}

async function deckWith(kind: string) {
  const opened = await openPptx(await createBlankPptx())
  addChart(opened, 0, {
    kind: kind as NewChartKind,
    title: 'Title',
    categories: ['a', 'b', 'c'],
    series: [{ name: 'S', values: [1, 2, 3] }],
    offset: { x: 0, y: 0, cx: 5486400, cy: 3200400 },
  })
  return opened
}

describe('a chart of the 2014 extension', () => {
  it.each(Object.entries(PARTS))('%s takes a size for each part it shows', async (kind, parts) => {
    const opened = await deckWith(kind)
    expect(chartTextPartsOf(chartOf(opened).chart)).toEqual(parts)
    const sizes = Object.fromEntries(parts.map((part, i) => [part, 21 + i]))
    expect(editChartElement(opened, 0, chartOf(opened).id, { textSizes: sizes })).toBe(true)
    const saved = await reopen(opened)
    expect(chartTextSizes(chartOf(saved.opened).chart)).toEqual(sizes)

    // one more, alone: the others keep theirs
    const again = { textSizes: { title: 40 } }
    expect(editChartElement(saved.opened, 0, chartOf(saved.opened).id, again)).toBe(true)
    const one = await reopen(saved.opened)
    expect(chartTextSizes(chartOf(one.opened).chart)).toEqual({ ...sizes, title: 40 })

    // new data writes the part anew, and keeps them all
    const data = { categories: ['x', 'y'], series: [{ name: 'T', values: [5, 6] }] }
    expect(editChartElement(one.opened, 0, chartOf(one.opened).id, data)).toBe(true)
    const rebuilt = chartOf((await reopen(one.opened)).opened).chart
    expect(rebuilt.categories).toEqual(['x', 'y'])
    expect(chartTextSizes(rebuilt)).toEqual({ ...sizes, title: 40 })
  })

  it('refuses a size for what it does not show', async () => {
    const opened = await deckWith('sunburst')
    const sizes = { textSizes: { catAxis: 20 } }
    expect(editChartElement(opened, 0, chartOf(opened).id, sizes)).toBe(false)
  })
})

describe('withChartexTextSizes', () => {
  const part = (chart: string) =>
    '<cx:chartSpace xmlns:cx="c" xmlns:a="a"><cx:chartData><cx:data id="0"><cx:strDim type="cat">' +
    '<cx:lvl ptCount="1"><cx:pt idx="0">a</cx:pt></cx:lvl></cx:strDim><cx:numDim type="val">' +
    '<cx:lvl ptCount="1"><cx:pt idx="0">1</cx:pt></cx:lvl></cx:numDim></cx:data></cx:chartData>' +
    `<cx:chart>${chart}</cx:chart></cx:chartSpace>`
  const plot = (labels: string, axes: string) =>
    '<cx:plotArea><cx:plotAreaRegion><cx:series layoutId="waterfall">' +
    `${labels}<cx:dataId val="0"/></cx:series></cx:plotAreaRegion>${axes}</cx:plotArea>`

  it('puts a text where the schema has it: before what follows, and not in the axis title', () => {
    const axis =
      '<cx:axis id="0"><cx:catScaling/><cx:title><cx:tx><cx:txData><cx:v>N</cx:v></cx:txData></cx:tx></cx:title>' +
      '<cx:tickLabels/><cx:extLst><cx:ext uri="u"/></cx:extLst></cx:axis>'
    const labels =
      '<cx:dataLabels pos="outEnd"><cx:numFmt formatCode="0"/><cx:visibility value="1"/></cx:dataLabels>'
    const xml = withChartexTextSizes(part(plot(labels, axis)), { catAxis: 20, dataLabels: 30 })
    const text = (sz: number) =>
      `<cx:txPr><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-US" sz="${sz}"/></a:p></cx:txPr>`
    expect(xml).toContain(`<cx:tickLabels/>${text(2000)}<cx:extLst>`)
    expect(xml).toContain(`<cx:numFmt formatCode="0"/>${text(3000)}<cx:visibility value="1"/>`)
    expect(xml).toContain('</cx:tx></cx:title><cx:tickLabels/>')
    const model = parseChartExXml(xml)!
    expect(model.catAxis).toEqual({ title: 'N', labelSizePt: 20 })
    expect(model.dataLabelPt).toBe(30)
  })

  it('sets the title PowerPoint writes, in its runs, and reads it from there', () => {
    const title =
      '<cx:title pos="t"><cx:tx><cx:txData><cx:v>T</cx:v></cx:txData></cx:tx><cx:txPr><a:bodyPr/><a:lstStyle/>' +
      '<a:p><a:pPr><a:defRPr sz="900"/></a:pPr><a:r><a:rPr lang="ko-KR" sz="3100" b="1"/><a:t>T</a:t></a:r></a:p></cx:txPr></cx:title>'
    const before = part(title + plot('', ''))
    expect(parseChartExXml(before)!.titlePt).toBe(31)
    const xml = withChartexTextSizes(before, { title: 12.5 })
    expect(xml).toContain('<a:rPr lang="ko-KR" sz="1250" b="1"/>')
    expect(parseChartExXml(xml)).toMatchObject({ titlePt: 12.5, titleBold: true })
    // the default run alone draws nothing larger
    expect(parseChartExXml(before.replace(' sz="3100"', ''))!.titlePt).toBeUndefined()
  })

  it('leaves the part as it is for a part it does not have', () => {
    const xml = part(plot('', '<cx:axis id="0"><cx:catScaling/><cx:tickLabels/></cx:axis>'))
    expect(withChartexTextSizes(xml, { legend: 20, title: 20, valAxis: 20 })).toBe(xml)
  })
})
