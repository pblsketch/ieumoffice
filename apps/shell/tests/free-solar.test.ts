/**
 * @vitest-environment jsdom
 */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FreePartnerEnableResult, FreePartnerStatus } from '@genoffice/ai-provider'
import type { HomeApi } from '../src/shared/home-api'
import { FreeSolarSection } from '../src/renderer/src/FreeSolarSection'
import { freeSolarRowView } from '../src/renderer/src/free-solar'

const OFF: FreePartnerStatus = { on: false, ready: false, busy: false }
const ON: FreePartnerStatus = {
  on: true,
  ready: true,
  busy: false,
  quota: { limit: 100, remaining: 87, resetsAt: 4e12 },
}

describe('the free Solar row', () => {
  it('shows today’s conversations only while on', () => {
    expect(freeSolarRowView('ko', ON, null, false)).toEqual({
      on: true,
      busy: false,
      quota: { remaining: 87, limit: 100 },
    })
    expect(freeSolarRowView('ko', { ...ON, on: false }, null, false).quota).toBeUndefined()
  })

  it('words a failed turn-on and a stop in the screen language', () => {
    expect(freeSolarRowView('ko', OFF, 'region_not_allowed', false).problem).toBe(
      '지금은 해외에서 무료 Solar를 새로 시작할 수 없습니다. 잠시 후 다시 시도하세요.',
    )
    const stopped = freeSolarRowView('en', { ...ON, stopped: { code: 'daily_limit' } }, null, false)
    expect(stopped.problem).toBe(
      "Today's free conversations are used up. They reset at midnight Korea time.",
    )
    // while a press is under way there is nothing to complain about yet
    expect(freeSolarRowView('ko', OFF, 'network', true).problem).toBeUndefined()
  })
})

const actEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

describe('FreeSolarSection', () => {
  let host: HTMLDivElement
  let root: Root
  beforeEach(() => {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
  })

  function install(enable: () => Promise<FreePartnerEnableResult>) {
    const api = {
      getFreeSolarStatus: vi.fn(async () => OFF),
      onFreeSolarChanged: vi.fn(() => () => {}),
      enableFreeSolar: vi.fn(enable),
      disableFreeSolar: vi.fn(async () => OFF),
    }
    window.aiOffice = api as unknown as HomeApi
    return api
  }

  const flush = () => act(async () => await new Promise((r) => setTimeout(r, 0)))

  it('asks for the quota when Settings opens and turns on only on a press', async () => {
    const api = install(async () => ({ ok: true, status: ON }))
    act(() => root.render(createElement(FreeSolarSection, { lang: 'ko' })))
    await flush()
    expect(api.getFreeSolarStatus).toHaveBeenCalledWith(true)
    expect(api.enableFreeSolar).not.toHaveBeenCalled()
    const toggle = host.querySelector<HTMLButtonElement>('[role="switch"]')!
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    await act(async () => toggle.click())
    await flush()
    expect(api.enableFreeSolar).toHaveBeenCalledTimes(1)
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    expect(host.textContent).toContain('오늘 남은 무료 대화: 87/100회')
    // the state sits in the description flow, one line with the quota, not in a value column
    expect(host.querySelector('.set-field-value')).toBeNull()
    const state = host.querySelector('.set-field-stack [data-note="state"]')!
    expect(state.classList.contains('set-field-desc')).toBe(true)
    expect(state.textContent).toBe('켜짐 · 오늘 남은 무료 대화: 87/100회 (한국 시각 자정에 초기화)')
  })

  it('stays off and says why when turning on failed', async () => {
    install(async () => ({ ok: false, code: 'install_limit', status: OFF }))
    act(() => root.render(createElement(FreeSolarSection, { lang: 'ko' })))
    await flush()
    await act(async () => host.querySelector<HTMLButtonElement>('[role="switch"]')!.click())
    await flush()
    expect(host.querySelector('[role="switch"]')!.getAttribute('aria-checked')).toBe('false')
    expect(host.querySelector('[role="alert"]')!.textContent).toContain('설치가 너무 많아')
  })

  it('never shows a token: the bridge hands none', async () => {
    install(async () => ({ ok: true, status: ON }))
    act(() => root.render(createElement(FreeSolarSection, { lang: 'en' })))
    await flush()
    expect(host.innerHTML).not.toMatch(/ppt1\.|Bearer/)
  })
})
