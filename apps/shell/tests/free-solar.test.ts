/**
 * @vitest-environment jsdom
 */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  FREE_PARTNER_ID,
  FREE_SOLAR_BRIDGE_KEY,
  normalizeAiSettings,
} from '@genoffice/ai-provider/browser'
import type {
  AiSettings,
  FreePartnerEnableResult,
  FreePartnerStatus,
} from '@genoffice/ai-provider/browser'
import type { HomeApi } from '../src/shared/home-api'
import { FreeSolarSection } from '../src/renderer/src/FreeSolarSection'
import { freeSolarRowView } from '../src/renderer/src/free-solar'

const OFF: FreePartnerStatus = { on: false, ready: false, busy: false }
const ON: FreePartnerStatus = {
  on: true,
  ready: true,
  busy: false,
  quota: { limit: 100, remaining: 90, resetsAt: 4e12 },
}

const settings = (patch: Partial<AiSettings> = {}): AiSettings => ({
  ...normalizeAiSettings({ providers: {} }),
  ...patch,
})
const freeInUse = () => settings({ provider: FREE_PARTNER_ID, freePartnerOn: true })
const ownKey = () => {
  const s = settings({ provider: 'upstage', freePartnerOn: true })
  s.providers.upstage = { apiKey: 'up_mine', model: 'solar-pro4' }
  return s
}

describe('the Solar Free card', () => {
  it('shows today’s requests only while on and without an own key', () => {
    expect(freeSolarRowView('ko', ON, null, false, freeInUse())).toEqual({
      on: true,
      busy: false,
      ownKey: false,
      inUse: true,
      quota: { remaining: 90, limit: 100 },
    })
    expect(freeSolarRowView('ko', { ...ON, on: false }, null, false).quota).toBeUndefined()
    const keyed = freeSolarRowView('ko', ON, null, false, ownKey())
    expect(keyed).toMatchObject({ ownKey: true, inUse: true })
    expect(keyed.quota).toBeUndefined()
  })

  it('words a failed turn-on and a stop in the screen language', () => {
    expect(freeSolarRowView('ko', OFF, 'region_not_allowed', false).problem).toBe(
      '지금은 해외에서 Solar Free를 새로 시작할 수 없습니다. 잠시 후 다시 시도하세요.',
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
    delete (globalThis as Record<string, unknown>)[FREE_SOLAR_BRIDGE_KEY]
  })

  function install(enable: () => Promise<FreePartnerEnableResult>, first = OFF) {
    const api = {
      getFreeSolarStatus: vi.fn(async () => first),
      onFreeSolarChanged: vi.fn(() => () => {}),
      enableFreeSolar: vi.fn(enable),
      disableFreeSolar: vi.fn(async () => OFF),
      setFreeSolarDataConsent: vi.fn(
        async (consent: { personal: boolean; use: boolean }): Promise<FreePartnerStatus> => ({
          ...ON,
          ...(consent.personal || consent.use ? { dataConsent: consent } : {}),
        }),
      ),
      openFreeSolarTerms: vi.fn(async () => undefined),
    }
    window.aiOffice = api as unknown as HomeApi
    const bridge = {
      status: vi.fn(async () => first),
      onChanged: vi.fn(() => () => undefined),
      connectKey: vi.fn(async () => ({ ok: true })),
      disconnectKey: vi.fn(async () => undefined),
      openKeyPage: vi.fn(async () => undefined),
      openSettings: vi.fn(async () => undefined),
    }
    ;(globalThis as Record<string, unknown>)[FREE_SOLAR_BRIDGE_KEY] = bridge
    return { api, bridge }
  }

  const flush = () => act(async () => await new Promise((r) => setTimeout(r, 0)))
  const card = () => host.querySelector<HTMLElement>('[data-free-solar]')!

  it('asks for the quota when Settings opens and turns on only on a press', async () => {
    const { api } = install(async () => ({ ok: true, status: ON }))
    act(() => root.render(createElement(FreeSolarSection, { lang: 'ko', settings: settings() })))
    await flush()
    expect(api.getFreeSolarStatus).toHaveBeenCalledWith(true)
    expect(api.enableFreeSolar).not.toHaveBeenCalled()
    expect(card().querySelector('.ai-sub-card-status')!.textContent).toBe('연결 안 됨')
    // before the press there is no key row: the free use comes first
    expect(card().querySelector('.ai-sub-key')).toBeNull()
    await act(async () =>
      card().querySelector<HTMLButtonElement>('[data-action="turn-on"]')!.click(),
    )
    await flush()
    expect(api.enableFreeSolar).toHaveBeenCalledTimes(1)
    expect(card().dataset.state).toBe('on')
  })

  it('once on: name, free badge, status at the top right, the count under the name, the key row', async () => {
    install(async () => ({ ok: true, status: ON }), ON)
    act(() => root.render(createElement(FreeSolarSection, { lang: 'ko', settings: freeInUse() })))
    await flush()
    expect(card().querySelector('.ai-sub-card-name')!.textContent).toBe('Solar Free')
    expect(card().querySelector('.ai-sub-guide-badge')!.textContent).toBe('무료')
    expect(card().querySelector('.ai-sub-card-status')!.textContent).toBe('연결됨 · 사용 중')
    expect(card().querySelector('[data-note="quota"]')!.textContent).toBe(
      '오늘 무료 대화 100회 중 90회 남음',
    )
    const source = card().querySelector<HTMLElement>('[data-note="provided-by"]')!
    expect(source.textContent).toBe('Upstage가 제공하는 무료 AI')
    expect(source.previousElementSibling!.getAttribute('data-note')).toBe('quota')
    expect(card().querySelector('.ai-sub-key')!.textContent).toContain('Upstage API 키')
    expect(card().querySelector('[data-action="turn-off"]')).not.toBeNull()
  })

  it('the key field starts folded behind one press, the billing line inside it', async () => {
    install(async () => ({ ok: true, status: ON }), ON)
    act(() => root.render(createElement(FreeSolarSection, { lang: 'ko', settings: freeInUse() })))
    await flush()
    const fold = card().querySelector<HTMLDetailsElement>('details[data-free-solar-key]')!
    expect(fold.open).toBe(false)
    expect(fold.querySelector(':scope > summary')!.textContent).toBe('내 Upstage 키로 쓰기')
    const key = fold.querySelector('.ai-sub-key')!
    expect(key.querySelector('input')).not.toBeNull()
    expect(key.textContent).toContain('내 Upstage 키로 쓰면 Upstage 계정에 요금이 나갑니다.')
    act(() => {
      fold.open = true
    })
    expect(fold.open).toBe(true)
  })

  it('with the own key: the key badge, the billing line, and disconnecting the key', async () => {
    const { bridge } = install(async () => ({ ok: true, status: ON }), ON)
    act(() => root.render(createElement(FreeSolarSection, { lang: 'ko', settings: ownKey() })))
    await flush()
    expect(card().querySelector('.ai-sub-guide-badge')!.textContent).toBe('키 사용')
    expect(card().textContent).toContain(
      '내 Upstage 키 · 하루 한도 없음, Upstage 계정에 요금이 나갑니다',
    )
    expect(card().querySelector('[data-note="quota"]')).toBeNull()
    expect(card().querySelector('details[data-free-solar-key]')).toBeNull()
    expect(card().querySelectorAll('[data-note="provided-by"]')).toHaveLength(1)
    await act(async () =>
      card().querySelector<HTMLButtonElement>('[data-action="disconnect-key"]')!.click(),
    )
    expect(bridge.disconnectKey).toHaveBeenCalledOnce()
  })

  it('names Upstage under the description as a plain note, before the button', async () => {
    const source = () => card().querySelector<HTMLElement>('[data-note="provided-by"]')!
    install(async () => ({ ok: true, status: ON }))
    act(() => root.render(createElement(FreeSolarSection, { lang: 'ko', settings: settings() })))
    await flush()
    expect(source().textContent).toBe('Upstage가 제공하는 무료 AI')
    expect(source().className).toBe('ai-sub-note')
    // right after the description, before the button
    expect(source().previousElementSibling!.textContent).toContain(
      card().querySelector('.ai-sub-note')!.textContent!,
    )
    expect(source().nextElementSibling!.className).toBe('ai-sub-actions')
  })

  it('stays off and says why when turning on failed', async () => {
    install(async () => ({ ok: false, code: 'install_limit', status: OFF }))
    act(() => root.render(createElement(FreeSolarSection, { lang: 'ko', settings: settings() })))
    await flush()
    await act(async () =>
      card().querySelector<HTMLButtonElement>('[data-action="turn-on"]')!.click(),
    )
    await flush()
    expect(card().dataset.state).toBe('off')
    expect(host.querySelector('[role="alert"]')!.textContent).toContain('설치가 너무 많아')
  })

  it('consent to keep requests: folded inside the card only while on, two boxes off by default', async () => {
    const { api } = install(async () => ({ ok: true, status: ON }))
    act(() => root.render(createElement(FreeSolarSection, { lang: 'ko', settings: settings() })))
    await flush()
    // off: no consent part at all
    expect(host.querySelector('[data-free-solar-data]')).toBeNull()
    await act(async () =>
      card().querySelector<HTMLButtonElement>('[data-action="turn-on"]')!.click(),
    )
    await flush()
    const part = card().querySelector<HTMLDetailsElement>('[data-free-solar-data]')!
    expect(part.tagName).toBe('DETAILS')
    expect(part.open).toBe(false)
    expect(part.querySelector('summary')!.textContent).toBe('AI 품질 개선에 내 요청 보태기(선택)')
    const boxes = part.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
    expect(boxes).toHaveLength(2)
    expect([...boxes].map((b) => b.checked)).toEqual([false, false])
    // each box has its own details
    for (const which of ['personal', 'use']) {
      const row = part.querySelector(`[data-consent="${which}"]`)!
      expect(row.querySelector('details summary')!.textContent).toBe('자세히')
      expect(row.querySelector('details')!.textContent).toContain('저장일로부터 1년 뒤 파기')
    }
    expect(api.setFreeSolarDataConsent).not.toHaveBeenCalled()
  })

  it('consent: a tick is saved through the main process and the boxes show its answer', async () => {
    const { api } = install(async () => ({ ok: true, status: ON }), ON)
    act(() => root.render(createElement(FreeSolarSection, { lang: 'en', settings: freeInUse() })))
    await flush()
    const box = (which: string) =>
      card().querySelector<HTMLInputElement>(`[data-consent="${which}"] input`)!
    await act(async () => box('personal').click())
    await flush()
    expect(api.setFreeSolarDataConsent).toHaveBeenLastCalledWith({ personal: true, use: false })
    expect(box('personal').checked).toBe(true)
    expect(box('use').checked).toBe(false)
    await act(async () => box('use').click())
    await flush()
    expect(api.setFreeSolarDataConsent).toHaveBeenLastCalledWith({ personal: true, use: true })
    expect([box('personal').checked, box('use').checked]).toEqual([true, true])
    // unticking is a withdrawal, saved the same way
    await act(async () => box('personal').click())
    await flush()
    expect(api.setFreeSolarDataConsent).toHaveBeenLastCalledWith({ personal: false, use: true })
    expect(box('personal').checked).toBe(false)
    await act(async () => card().querySelector<HTMLButtonElement>('[data-action="terms"]')!.click())
    expect(api.openFreeSolarTerms).toHaveBeenCalledOnce()
    // the terms link sits in its own row, left-aligned, not stretched across the column
    const terms = card().querySelector<HTMLButtonElement>('[data-action="terms"]')!
    expect(terms.parentElement!.className).toBe('ai-sub-actions')
  })

  it('consent: the boxes start as the main process has them', async () => {
    install(async () => ({ ok: true, status: ON }), {
      ...ON,
      dataConsent: { personal: true, use: true },
    })
    act(() => root.render(createElement(FreeSolarSection, { lang: 'ko', settings: freeInUse() })))
    await flush()
    const boxes = card().querySelectorAll<HTMLInputElement>(
      '[data-free-solar-data] input[type="checkbox"]',
    )
    expect([...boxes].map((b) => b.checked)).toEqual([true, true])
  })

  it('never shows a token: the bridge hands none', async () => {
    install(async () => ({ ok: true, status: ON }), ON)
    act(() => root.render(createElement(FreeSolarSection, { lang: 'en', settings: freeInUse() })))
    await flush()
    // the source line is in English too, with Upstage untranslated
    expect(card().querySelector('[data-note="provided-by"]')!.textContent).toBe(
      'Free AI provided by Upstage',
    )
    expect(host.innerHTML).not.toMatch(/ppt1\.|Bearer/)
  })
})
