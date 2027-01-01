/** @vitest-environment jsdom */
/** The sizes of a chart's text: the fields of the format pane, the journal, and the drawing. */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChartVisualState } from '@genoffice/xlsx-gateway/domain/chart-visual'
import { ChartFormatPane } from '../src/renderer/ChartPanels'
import { BarChart, PieChart } from '../src/renderer/WorkbookVisuals'
import { settledBottomAxis, bottomAxisLayout } from '../src/renderer/chart-text-scale'
import { createEditJournal, recordChartEdit, toSaveChartEdits } from '../src/renderer/edit-journal'
import { t } from '../src/renderer/i18n/locale'

const chart: ChartVisualState = {
  chartTypes: ['barChart'],
  barDirection: 'col',
  title: 'Sales',
  titleStyle: { size: 20 },
  legend: 'bottom',
  legendStyle: { size: 11 },
  series: [{ name: 'S', categories: ['a'], values: [1] }],
}

describe('the format pane', () => {
  let container: HTMLDivElement
  let root: Root
  const onEdit = vi.fn()

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    onEdit.mockClear()
    container = document.body.appendChild(document.createElement('div'))
    root = createRoot(container)
    act(() =>
      root.render(
        createElement(ChartFormatPane, { chart, element: null, onEdit, onClose: () => {} }),
      ),
    )
  })
  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  const section = () => container.querySelector('.chart-text-sizes-step')!.parentElement!
  const field = (label: string) =>
    [...section().querySelectorAll('label')]
      .find((entry) => entry.textContent === label)!
      .querySelector('input')!
  const type = (input: HTMLInputElement, text: string) =>
    act(() => {
      input.focus()
      input.value = text
      input.blur()
    })

  it('has a field for each part the chart shows; one with no size of its own says so', () => {
    expect([...section().querySelectorAll('label')].map((label) => label.textContent)).toEqual([
      t('appChartTitleEl'),
      t('appCategoryAxis'),
      t('appValueAxis'),
      t('appLegendEl'),
    ])
    expect(field(t('appChartTitleEl')).value).toBe('20')
    expect(field(t('appValueAxis')).value).toBe('')
    expect(field(t('appValueAxis')).placeholder).toBe(t('appAuto'))
  })

  it('sets one part, held to what a chart can have', () => {
    type(field(t('appLegendEl')), '16')
    expect(onEdit).toHaveBeenLastCalledWith({ textSizes: { legend: 16 } })
    type(field(t('appValueAxis')), '900')
    expect(onEdit).toHaveBeenLastCalledWith({ textSizes: { valAxis: 400 } })
    onEdit.mockClear()
    type(field(t('appChartTitleEl')), '')
    type(field(t('appChartTitleEl')), '20')
    expect(onEdit).not.toHaveBeenCalled()
  })

  it('takes all of them a step up or down, from Excel’s size where there is none', () => {
    const [up, down] = section().querySelectorAll('button')
    act(() => up!.click())
    expect(onEdit).toHaveBeenLastCalledWith({
      textSizes: { title: 24, catAxis: 10, valAxis: 10, legend: 12 },
    })
    act(() => down!.click())
    expect(onEdit).toHaveBeenLastCalledWith({
      textSizes: { title: 18, catAxis: 8, valAxis: 8, legend: 10 },
    })
  })
})

it('sizes set one after another are saved together', () => {
  const journal = createEditJournal()
  const path = 'xl/charts/chart1.xml'
  recordChartEdit(journal, path, { textSizes: { title: 20, legend: 12 } })
  recordChartEdit(journal, path, { textSizes: { legend: 14 } })
  expect(toSaveChartEdits(journal)).toEqual([
    { chartPath: path, textSizes: { title: 20, legend: 14 } },
  ])
})

describe('the drawing', () => {
  const seriesList = [{ name: 'S', categories: ['a', 'b'], values: [1, 2] }]
  const titles = (markup: string) =>
    [...markup.matchAll(/class="axis-title (axis-title-\w+)"[^>]*>([^<]*)</g)].map((m) => [
      m[2],
      m[1],
    ])

  it.each([false, true])(
    'each axis title has its own size (horizontal bars: %s)',
    (isHorizontal) => {
      const markup = renderToStaticMarkup(
        createElement(BarChart, {
          seriesList,
          isHorizontal,
          axisTitles: { category: 'Cat', value: 'Val' },
          categoryAxis: { titleSize: 21 },
          valueAxis: { titleSize: 13 },
        }),
      )
      expect(Object.fromEntries(titles(markup))).toEqual({
        Cat: 'axis-title-cat',
        Val: 'axis-title-val',
      })
      expect(markup).toContain('--chart-cat-title-pt:21')
      expect(markup).toContain('--chart-val-title-pt:13')
    },
  )

  it('a pie’s legend is drawn at its size', () => {
    const pie = (legendStyle?: { size: number }) =>
      renderToStaticMarkup(
        createElement(PieChart, { series: seriesList[0]!, isDoughnut: false, legendStyle }),
      )
    expect(pie({ size: 17 })).toContain('class="chart-legend" style="font-size:17pt"')
    expect(pie()).toContain('class="chart-legend"><span>')
  })

  it('a pie’s labels are points too, whatever its frame', () => {
    const markup = renderToStaticMarkup(
      createElement(PieChart, {
        series: seriesList[0]!,
        isDoughnut: false,
        dataLabels: 'value',
        dataLabelStyle: { size: 16 },
        textBox: { width: 420, height: 160, zoom: 1 },
      }),
    )
    // drawn at half size: a point is two of its pixels
    expect(markup).toContain('--chart-pt:2.667px')
    expect(markup).toContain('font-size:calc(16 * var(--chart-pt, 1px))')
  })

  // a 480 x 230 chart, drawn from a viewBox 600 wide: what stands where, in its units
  const box = { width: 480, height: 230, zoom: 1 }
  const at = (markup: string, text: string) => {
    const tag = [...markup.matchAll(/<text ([^>]*)>(?:<tspan[^>]*>)?([^<]*)</g)].find(
      (m) => m[2] === text,
    )!
    return Number(/ y="([\d.]+)"/.exec(` ${tag[1]}`)![1])
  }
  const draw = (isHorizontal: boolean, pt: number) => {
    const markup = renderToStaticMarkup(
      createElement(BarChart, {
        seriesList,
        isHorizontal,
        textBox: box,
        axisTitles: { category: 'Cat', value: 'Val' },
        categoryAxis: { titleSize: pt, labelSize: pt },
        valueAxis: { titleSize: pt, labelSize: pt },
      }),
    )
    const [, height, unit] = /viewBox="\S+ 0 \S+ ([\d.]+)".*?--chart-pt:([\d.]+)px/.exec(markup)!
    return { markup, height: Number(height), font: pt * Number(unit) }
  }

  it.each([9, 14, 20, 28])(
    'text of %i points under the bars covers neither them nor itself',
    (pt) => {
      const columns = draw(false, pt)
      const label = at(columns.markup, 'a')
      const title = at(columns.markup, 'Cat')
      expect(label - 0.72 * columns.font).toBeGreaterThan(280)
      expect(title - label).toBeGreaterThan(columns.font)
      expect(columns.height).toBeGreaterThan(title + 0.2 * columns.font)
      const bars = draw(true, pt)
      const value = at(bars.markup, '0')
      const under = at(bars.markup, 'Val')
      expect(value - 0.72 * bars.font).toBeGreaterThan(286)
      expect(under - value).toBeGreaterThan(bars.font)
      expect(bars.height).toBeGreaterThan(under + 0.2 * bars.font)
    },
  )

  it('settles for text no frame has room for', () => {
    const bottom = settledBottomAxis(
      (height) => height / 100,
      (unit) => bottomAxisLayout(false, true, false, 400 * unit, 400 * unit),
    )
    expect(Number.isFinite(bottom.viewBoxHeight)).toBe(true)
  })
})
