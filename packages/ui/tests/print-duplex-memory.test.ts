// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createDefaultOptions, type PrintLayoutOptions } from '@genoffice/print-layout/plan'
import {
  connectPrintDuplex,
  quickPrintDuplex,
  rememberedDuplex,
  resetPrintDuplex,
  useDuplexCoupling,
  type PrintLayoutDuplex,
} from '../src/print-layout'

/** What the app keeps for all its windows. */
function appStore(kept: PrintLayoutDuplex | null) {
  const listeners = new Set<(duplex: PrintLayoutDuplex) => void>()
  return {
    getPrintDuplex: vi.fn(async () => kept),
    setPrintDuplex: vi.fn(async () => undefined),
    onPrintDuplexChanged: (listener: (duplex: PrintLayoutDuplex) => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    tell: (duplex: PrintLayoutDuplex) => listeners.forEach((listener) => listener(duplex)),
  }
}

/** Opens a print dialog's duplex field and hands out its handle. */
function dialog() {
  const shown = {} as ReturnType<typeof useDuplexCoupling>
  const root = createRoot(document.createElement('div'))
  const Field = ({ options }: { options: PrintLayoutOptions }) => {
    Object.assign(shown, useDuplexCoupling(options))
    return null
  }
  const draw = (options: PrintLayoutOptions) =>
    act(async () => root.render(createElement(Field, { options })))
  return { shown, draw, close: () => act(async () => root.unmount()) }
}

beforeEach(() => resetPrintDuplex())

describe('the duplex choice made last', () => {
  it('starts one-sided until somebody picks something', async () => {
    connectPrintDuplex(appStore(null))
    await Promise.resolve()
    expect(rememberedDuplex()).toBe('simplex')
    expect(quickPrintDuplex()).toEqual({ duplex: 'simplex' })
  })

  it('opens the next dialog with it, and a quick print follows it', async () => {
    const store = appStore('longEdge')
    connectPrintDuplex(store)
    await vi.waitFor(() => expect(rememberedDuplex()).toBe('longEdge'))
    const first = dialog()
    await first.draw(createDefaultOptions())
    expect(first.shown.duplex).toBe('longEdge')
    await act(async () => first.shown.setDuplex('printer'))
    await first.close()
    expect(store.setPrintDuplex).toHaveBeenCalledExactlyOnceWith('printer')
    const second = dialog()
    await second.draw(createDefaultOptions())
    expect(second.shown.duplex).toBe('printer')
    // the printer's own setting: the job says nothing about duplex
    expect(quickPrintDuplex()).toEqual({})
    await second.close()
  })

  it('does not keep what a booklet forces', async () => {
    const store = appStore(null)
    connectPrintDuplex(store)
    const open = dialog()
    await open.draw(createDefaultOptions())
    await open.draw({ ...createDefaultOptions(), mode: 'booklet' })
    expect(open.shown.duplex).toBe('shortEdge')
    await open.close()
    expect(rememberedDuplex()).toBe('simplex')
    expect(store.setPrintDuplex).not.toHaveBeenCalled()
  })

  it('follows a choice made in another window', async () => {
    const store = appStore('longEdge')
    connectPrintDuplex(store)
    store.tell('shortEdge')
    await store.getPrintDuplex.mock.results[0]!.value
    await Promise.resolve()
    // the answer to the first question came later and is older
    expect(rememberedDuplex()).toBe('shortEdge')
  })
})
