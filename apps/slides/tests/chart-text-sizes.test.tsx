/** @vitest-environment jsdom */
/** The sizes of a chart's text: the panel of the Chart Design tab, and the assistant's edit_chart. */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChartTextSizes } from '@genoffice/pptx-engine'
import type { RenderSlide } from '@genoffice/pptx-render'
import { createSlidesSkill, type DeckAccess } from '../src/renderer/ai/slides-skill'
import {
  ChartTextSizesPanel,
  steppedSizes,
  typedSize,
} from '../src/renderer/components/ChartTextSizes'
import { t } from '../src/renderer/i18n/locale'

const SIZES = { title: 18, catAxis: 10, legend: 11.5 }

describe('the panel', () => {
  let container: HTMLDivElement
  let root: Root
  const onChange = vi.fn<(sizes: ChartTextSizes) => void>()

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    onChange.mockClear()
    container = document.body.appendChild(document.createElement('div'))
    root = createRoot(container)
    act(() => root.render(<ChartTextSizesPanel sizes={SIZES} onChange={onChange} />))
  })
  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  const fields = () => [...container.querySelectorAll('input')]
  const type = (field: HTMLInputElement, text: string) =>
    act(() => {
      field.focus()
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, text)
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
  const key = (field: HTMLInputElement, name: string) =>
    act(() => field.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true })))

  it('has a field for each part the chart shows, in order, with its size', () => {
    expect([...container.querySelectorAll('label')].map((l) => l.textContent)).toEqual([
      t('ribbonChartTitle'),
      t('ribbonCatAxisText'),
      t('ribbonLegend'),
    ])
    expect(fields().map((f) => f.value)).toEqual(['18', '10', '11.5'])
  })

  it('sets one part on Enter and once only, and nothing for the same size or no number', () => {
    const [title, axis] = fields()
    type(title!, '32')
    key(title!, 'Enter')
    act(() => title!.blur())
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ title: 32 })
    for (const text of ['10', '', 'big']) {
      type(axis!, text)
      key(axis!, 'Enter')
    }
    expect(onChange).toHaveBeenCalledOnce()
    expect(axis!.value).toBe('10')
  })

  it('keeps what was typed when a press elsewhere closes it, and drops it on Escape', () => {
    const [title] = fields()
    type(title!, '40')
    key(title!, 'Escape')
    act(() => title!.blur())
    expect(onChange).not.toHaveBeenCalled()
    type(title!, '28')
    // the tab closes the panel on the same press, before the field would lose the focus
    const close = () => root.render(null)
    document.addEventListener('mousedown', close, { once: true })
    act(() => document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })))
    expect(container.querySelector('input')).toBeNull()
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ title: 28 })
  })

  it('takes every size a step up or down the ladder', () => {
    const [up, down] = container.querySelectorAll('button')
    act(() => up!.click())
    expect(onChange).toHaveBeenLastCalledWith({ title: 20, catAxis: 10.5, legend: 12 })
    act(() => down!.click())
    expect(onChange).toHaveBeenLastCalledWith({ title: 16, catAxis: 9, legend: 11 })
  })
})

it('keeps sizes inside what a chart can hold', () => {
  expect(steppedSizes({ title: 400, legend: 1 }, 1)).toEqual({ title: 400, legend: 2 })
  expect(steppedSizes({ title: 400, legend: 1 }, -1)).toEqual({ title: 392, legend: 1 })
  expect(['10,5', '12.34', '0', '999', 'x'].map(typedSize)).toEqual([10.5, 12.3, 1, 400, null])
})

describe('edit_chart textSizes', () => {
  const editChart = vi.fn(async () => ({ slide: { nodes: [] }, sourceId: 'c1' }))
  beforeEach(() => {
    editChart.mockClear()
    Object.assign(window, { slidesApi: { editChart } })
  })
  const run = (input: Record<string, unknown>, textSizes: ChartTextSizes | undefined = SIZES) => {
    const slides = [
      { nodes: [{ id: 'r', type: 'chart', sourceId: 'c1', styleInfo: { textSizes } }] },
    ] as unknown as RenderSlide[]
    const access = {
      getSlides: () => slides,
      getCurrent: () => 0,
      getSelectedIds: () => [],
      applySlide: () => {},
      applyDeck: () => {},
      fetchImageByUrl: async () => null,
      insertImageData: async () => {},
      generateImage: async () => ({ images: [], text: '' }),
    } as unknown as DeckAccess
    return createSlidesSkill(access).executeTool!({
      id: 't',
      name: 'edit_chart',
      input: { slideIndex: 0, sourceId: 'c1', ...input },
    })
  }

  it('passes the sizes on', async () => {
    expect((await run({ textSizes: { legend: 16 } })).isError).toBeUndefined()
    expect(editChart).toHaveBeenCalledExactlyOnceWith({
      slideIndex: 0,
      sourceId: 'c1',
      textSizes: { legend: 16 },
    })
  })

  it('refuses a part the chart does not show, an unknown one and a wrong size, and tells what it has', async () => {
    for (const textSizes of [
      { dataLabels: 12 },
      { heading: 12 },
      { title: '12' },
      { title: 0 },
      {},
    ]) {
      const r = await run({ textSizes })
      expect(r.isError).toBe(true)
      expect(r.output).toContain(JSON.stringify(SIZES))
    }
    expect((await run({ textSizes: { title: 12 } }, null as never)).isError).toBe(true)
    expect(editChart).not.toHaveBeenCalled()
    // a title this call adds can be sized with it
    await run({ dataLabels: true, textSizes: { dataLabels: 12 } })
    expect(editChart).toHaveBeenCalledOnce()
  })
})
