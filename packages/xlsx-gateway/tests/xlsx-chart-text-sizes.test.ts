/** A chart's text sizes: written where Excel has them, kept through edits that write a part anew. */
import { describe, expect, it } from 'vitest'
import { statedChartTextSizes } from '@genoffice/pptx-engine/chart-text-xml'
import {
  applyChartStateEdit,
  chartStateTextParts,
  chartStateTextSizes,
  type ChartVisualState,
} from '../src/domain/chart-visual'
import { applyChartEdit } from '../src/gateway/xlsx-chart'
import { buildChartXml, type ChartAdd } from '../src/gateway/xlsx-drawing-add'
import { workbookChartEditSchema } from '../src/shared/edit-schemas'

const SIZES = {
  title: 24,
  catAxisTitle: 15,
  valAxisTitle: 16,
  catAxis: 17,
  valAxis: 18,
  legend: 19,
  dataLabels: 20,
}
const chartPath = 'xl/charts/chart1.xml'
const added = (more: Partial<ChartAdd> = {}): ChartAdd => ({
  chartType: 'column',
  title: 'Sales',
  series: [{ name: 'S', categories: ['a', 'b'], values: [1, 2] }],
  legend: 'bottom',
  dataLabels: 'value',
  axisTitles: { category: 'X', value: 'Y' },
  ...more,
})

describe('the chart part', () => {
  it.each(['column', 'bar', 'line', 'area', 'combo'] as const)(
    '%s: a new chart and an edited one have the same sizes',
    (chartType) => {
      const series = [1, 2].map((n) => ({ name: `S${n}`, categories: ['a', 'b'], values: [n, 2] }))
      const plain = added({ chartType, series })
      const made = buildChartXml({ ...plain, textSizes: SIZES })
      expect(statedChartTextSizes(made)).toEqual(SIZES)
      expect(applyChartEdit(buildChartXml(plain), { chartPath, textSizes: SIZES })).toBe(made)
    },
  )

  it('changes the sizes it is given and nothing else', () => {
    const before = applyChartEdit(buildChartXml(added()), { chartPath, textSizes: SIZES })
    const after = applyChartEdit(before, { chartPath, textSizes: { legend: 30 } })
    expect(after).toBe(before.replace('sz="1900"', 'sz="3000"'))
  })

  it('keeps the sizes of what another edit writes anew', () => {
    const before = applyChartEdit(buildChartXml(added()), { chartPath, textSizes: SIZES })
    const after = applyChartEdit(before, {
      chartPath,
      title: 'New',
      legend: 'right',
      dataLabels: 'value',
      axisTitles: { category: 'A', value: 'B' },
    })
    expect(after).toContain('<c:legendPos val="r"/>')
    expect(statedChartTextSizes(after)).toEqual(SIZES)
    const gone = applyChartEdit(before, { chartPath, legend: 'none', axisTitles: { value: null } })
    const { legend: _legend, valAxisTitle: _title, ...rest } = SIZES
    expect(statedChartTextSizes(gone)).toEqual(rest)
  })

  it('refuses a part it cannot read rather than pass over the edit', () => {
    const unprefixed = '<chartSpace><chart><plotArea/></chart></chartSpace>'
    expect(() => applyChartEdit(unprefixed, { chartPath, textSizes: { title: 20 } })).toThrow()
    for (const textSizes of [{ title: 0 }, { title: 401 }, { heading: 12 }, {}])
      expect(workbookChartEditSchema.safeParse({ chartPath, textSizes }).success).toBe(false)
  })
})

describe('the chart on screen', () => {
  const state = (more: Partial<ChartVisualState> = {}): ChartVisualState => ({
    chartTypes: ['barChart'],
    barDirection: 'col',
    title: 'T',
    legend: 'bottom',
    dataLabels: 'value',
    axisTitles: { category: 'X', value: 'Y' },
    series: [{ name: 'S', categories: ['a'], values: [1] }],
    ...more,
  })

  it.each(['col', 'bar'])('%s: an edit is read back, axis by axis', (barDirection) => {
    const edited = applyChartStateEdit(state({ barDirection }), { textSizes: SIZES })
    expect(chartStateTextSizes(edited)).toEqual(SIZES)
    // the axes are kept by their side: a horizontal bar has its categories on the left
    expect((barDirection === 'bar' ? edited.yAxis : edited.xAxis)?.labelSize).toBe(SIZES.catAxis)
    const again = applyChartStateEdit(edited, { textSizes: { title: 40 } })
    expect(chartStateTextSizes(again)).toEqual({ ...SIZES, title: 40 })
  })

  it('leaves everything else of the chart, and a chart with no such edit, as it was', () => {
    const chart = state({ titleStyle: { bold: true, color: '#111111' } })
    const edited = applyChartStateEdit(chart, { textSizes: { title: 20 } })
    expect(edited).toEqual({ ...chart, titleStyle: { bold: true, color: '#111111', size: 20 } })
    expect(applyChartStateEdit(chart, { legend: 'top' })).not.toHaveProperty('legendStyle')
  })

  it('offers the parts the chart shows', () => {
    expect(chartStateTextParts(state())).toEqual(Object.keys(SIZES))
    const pie = state({ chartTypes: ['pieChart'], legend: 'none', title: '' })
    expect(chartStateTextParts(pie)).toEqual(['dataLabels'])
  })
})
