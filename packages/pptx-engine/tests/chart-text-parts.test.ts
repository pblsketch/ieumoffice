/**
 * The size of one part of a chart's text: the title, the axes and their titles, the legend, the
 * data labels, the data table. Only that part of the chart part changes, the size is read back,
 * and a later edit of the chart, which writes the part anew, keeps it.
 */
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import {
  CHART_TEXT_PARTS,
  addChart,
  chartTextPartsOf,
  chartTextSizes,
  createBlankPptx,
  editChartElement,
  openPptx,
  savePptx,
  withChartTextSizes,
  type ChartElement,
  type ChartTextSizes,
  type NewChartKind,
  type NewChartOptions,
} from '../src/index'

const schemaGate = xmllintAvailable() || !!process.env.CI
const ROWS = {
  categories: ['1', '2', '3'],
  series: [
    { name: 'Series 1', values: [1, 2, 3] },
    { name: 'Series 2', values: [3, 2, 1] },
  ],
}
const OFF = { x: 914400, y: 914400, cx: 5486400, cy: 3200400 }
/** A size of its own for each part, none of them a default. */
const SIZES = Object.fromEntries(
  CHART_TEXT_PARTS.map((part, i) => [part, 21 + i]),
) as Required<ChartTextSizes>

type Opened = Awaited<ReturnType<typeof openPptx>>
const chartOf = (opened: Opened) =>
  opened.deck.slides[0]!.elements.find((e) => e.type === 'chart') as ChartElement

async function reopen(opened: Opened) {
  const bytes = await savePptx(opened)
  const zip = await JSZip.loadAsync(bytes)
  const xml = await zip.file('ppt/charts/chart1.xml')!.async('string')
  return { bytes, xml, opened: await openPptx(bytes) }
}

async function deckWith(kind: NewChartKind, more: Partial<NewChartOptions> = {}) {
  const opened = await openPptx(await createBlankPptx())
  expect(
    addChart(opened, 0, {
      kind,
      ...ROWS,
      title: 'Title',
      catAxisTitle: 'X',
      valAxisTitle: 'Y',
      legendPos: 'r',
      dataLabels: true,
      offset: OFF,
      ...more,
    }),
  ).toBeTruthy()
  return reopen(opened)
}

const KINDS: NewChartKind[] = [
  'bar',
  'barStacked',
  'bar3DStacked',
  'line',
  'area',
  'pie',
  'doughnut',
  'scatter',
  'bubble',
  'radar',
  'comboBarLine',
  'stockHLC',
  'surface3D',
]

describe.each([
  ['as PowerPoint looks', true],
  ['plain', false],
])('the text sizes of a chart, %s', (_, officeStyle) => {
  it.each(KINDS)('are set part by part and kept by later edits: %s', async (kind) => {
    const three = { series: [...ROWS.series, { name: 'Series 3', values: [2, 2, 2] }] }
    const more = { officeStyle, ...(kind.startsWith('stock') ? three : {}) }
    const made = await deckWith(kind, more)
    const before = chartOf(made.opened)
    const parts = chartTextPartsOf(before.chart)
    expect(parts).toContain('title')
    expect(editChartElement(made.opened, 0, before.id, { textSizes: SIZES })).toBe(true)
    const sized = await reopen(made.opened)
    const want = Object.fromEntries(parts.map((part) => [part, SIZES[part]]))
    expect(chartTextSizes(chartOf(sized.opened).chart)).toMatchObject(want)
    // nothing but the text properties moved
    const bare = (xml: string) =>
      xml.replace(/<c:txPr>.*?<\/c:txPr>/gs, '').replace(/<a:pPr\/?>.*?(?:<\/a:pPr>)/gs, '')
    expect(bare(sized.xml)).toBe(bare(made.xml))

    const again = chartOf(sized.opened)
    expect(editChartElement(sized.opened, 0, again.id, { title: 'Another' })).toBe(true)
    const kept = await reopen(sized.opened)
    expect(chartOf(kept.opened).chart.title).toBe('Another')
    expect(chartTextSizes(chartOf(kept.opened).chart)).toMatchObject(want)
    if (schemaGate) {
      expect(await validatePptx(sized.bytes)).toEqual([])
      expect(await validatePptx(kept.bytes)).toEqual([])
    }
  })
})

describe('one size', () => {
  it('leaves the other parts alone', async () => {
    const { opened } = await deckWith('bar', { officeStyle: true })
    const before = chartTextSizes(chartOf(opened).chart)
    editChartElement(opened, 0, chartOf(opened).id, { textSizes: { legend: 30 } })
    const after = chartTextSizes(chartOf((await reopen(opened)).opened).chart)
    expect(after).toEqual({ ...before, legend: 30 })
  })

  it('goes along with another edit', async () => {
    const { opened } = await deckWith('bar', { officeStyle: true })
    const patch = { dataTable: true, textSizes: { dataTable: 9, title: 40 } }
    editChartElement(opened, 0, chartOf(opened).id, patch)
    const { chart } = chartOf((await reopen(opened)).opened)
    expect(chartTextSizes(chart)).toMatchObject({ dataTable: 9, title: 40 })
  })

  it('is refused for a part the chart does not have', async () => {
    const { opened } = await deckWith('pie', { legendPos: 'none', dataLabels: false })
    const { id } = chartOf(opened)
    expect(editChartElement(opened, 0, id, { textSizes: { legend: 20, valAxis: 20 } })).toBe(false)
  })

  it('is taken by a chart of another program, which keeps everything else', async () => {
    const made = await deckWith('bar')
    const el = chartOf(made.opened)
    el.descr = 'Sales by quarter'
    expect(editChartElement(made.opened, 0, el.id, { title: 'No' })).toBe(false)
    expect(editChartElement(made.opened, 0, el.id, { textSizes: { title: 33 } })).toBe(true)
    expect(chartOf((await reopen(made.opened)).opened).chart.titlePt).toBe(33)
  })
})

describe('the chart part', () => {
  const part = (chart: string) => `<c:chartSpace><c:chart>${chart}</c:chart></c:chartSpace>`
  const plot = (inner = '') => `<c:plotArea><c:layout/>${inner}</c:plotArea>`

  it('has the size where PowerPoint looks for it: the paragraph, and runs that state their own', () => {
    const rich = (rPr: string) =>
      `<c:title><c:tx><c:rich><a:bodyPr/><a:p><a:pPr algn="ctr"/><a:r>${rPr}<a:t>T</a:t></a:r></a:p></c:rich></c:tx></c:title>`
    const titled = (rPr: string) => withChartTextSizes(part(rich(rPr) + plot()), { title: 20 })
    expect(titled('<a:rPr lang="ko-KR"/>')).toContain(
      '<a:pPr algn="ctr"><a:defRPr sz="2000"/></a:pPr><a:r><a:rPr lang="ko-KR"/>',
    )
    expect(titled('<a:rPr lang="ko-KR" sz="900" b="1"/>')).toContain(
      '<a:rPr lang="ko-KR" sz="2000" b="1"/>',
    )
  })

  it('gets a text of its own where the schema has it', () => {
    const axis = (inner: string) =>
      `<c:catAx><c:axId val="1"/>${inner}<c:crossAx val="2"/><c:crosses val="autoZero"/></c:catAx>`
    const title =
      '<c:title><c:tx><c:rich><a:p><a:r><a:t>$&</a:t></a:r></a:p></c:rich></c:tx></c:title>'
    const sized = withChartTextSizes(part(plot(axis(title))), { catAxis: 12 })
    expect(sized).toContain(`${title}<c:txPr>`)
    expect(sized).toMatch(/<\/c:txPr><c:crossAx val="2"\/><c:crosses/)
    const labels =
      '<c:dLbls><c:numFmt formatCode="0"/><c:dLblPos val="ctr"/><c:showVal val="1"/></c:dLbls>'
    expect(withChartTextSizes(part(plot(labels)), { dataLabels: 12 })).toMatch(
      /<c:numFmt formatCode="0"\/><c:txPr>.*<\/c:txPr><c:dLblPos val="ctr"\/>/,
    )
  })

  it('keeps deleted labels deleted and sizes the labels and entries set apart', () => {
    const off = '<c:dLbls><c:delete val="1"/></c:dLbls>'
    const own = '<c:txPr><a:p><a:pPr><a:defRPr sz="800"/></a:pPr></a:p></c:txPr>'
    const one = `<c:dLbls><c:dLbl><c:idx val="0"/>${own}<c:showVal val="1"/></c:dLbl><c:showVal val="1"/></c:dLbls>`
    const legend = `<c:legend><c:legendPos val="r"/><c:legendEntry><c:idx val="1"/>${own}</c:legendEntry><c:overlay val="0"/></c:legend>`
    const sized = withChartTextSizes(part(plot(off + one) + legend), { dataLabels: 15, legend: 16 })
    expect(sized).toContain(off)
    expect(sized.match(/sz="1500"/g)).toHaveLength(2)
    expect(sized.match(/sz="1600"/g)).toHaveLength(2)
    expect(sized).not.toContain('sz="800"')
    expect(sized).toMatch(/<c:overlay val="0"\/><c:txPr>.*<\/c:txPr><\/c:legend>/)
  })

  it('is read with a title size its paragraph states for a run that only names a language', async () => {
    const { opened } = await deckWith('bar', { officeStyle: true })
    const axis = chartOf(opened).chart.valAxis
    expect(axis?.titleSizePt).toBe(13.3)
  })
})
