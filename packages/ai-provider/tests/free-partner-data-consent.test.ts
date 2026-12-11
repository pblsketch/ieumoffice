import { afterEach, describe, expect, it, vi } from 'vitest'
import { chatForProvider } from '../src/chat'
import {
  FREE_PARTNER_CONSENT_VERSION,
  FREE_PARTNER_DATA_HEADER,
  FREE_PARTNER_MODEL_ID,
  FREE_SOLAR_BRIDGE_KEY,
  freePartnerDataAllowed,
  freeSolarBridge,
  nextFreePartnerDataConsent,
  freePartnerDataConsentOf,
  freePartnerStatusOf,
} from '../src/free-partner'
import {
  FreePartnerClient,
  createFreePartnerTokenMemoryStore,
  setFreePartnerClient,
} from '../src/free-partner/index'
import { sanitizeAiSettings } from '../src/ai-settings-guard'
import { withStoredMainFields } from '../src/key-model-refresh'
import { normalizeAiSettings } from '../src/legacy-settings'
import type { AiSettings } from '../src/types'

const BASE = 'https://free.test/ieum-office'
const TOKEN = 'ppt1.ieum-office.1.abcdef.1796480000.macmacmac'

afterEach(() => {
  delete (globalThis as Record<string, unknown>)[FREE_SOLAR_BRIDGE_KEY]
  setFreePartnerClient(null)
  vi.unstubAllGlobals()
})

function sse(text: string): Response {
  const events = [
    `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`,
    'data: [DONE]\n\n',
  ].join('')
  return new Response(events, { status: 200, headers: { 'content-type': 'text/event-stream' } })
}

function quotaBody(): Response {
  return new Response(JSON.stringify({ limit: 100, remaining: 99, resets_at: 4000000000 }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

/** a fake service that answers every chat and quota request and keeps what was sent */
function fakeService() {
  const calls: RequestInit[] = []
  const urls: string[] = []
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    calls.push(init)
    urls.push(url)
    return url.endsWith('/v1/quota') ? quotaBody() : sse('ok')
  })
  return { calls, urls, fetch }
}

/** the header's value on a request, whatever its case; undefined when absent */
function dataHeaderOf(init: RequestInit): string | undefined {
  const headers = new Headers(init.headers as HeadersInit)
  return headers.get(FREE_PARTNER_DATA_HEADER) ?? undefined
}

async function onClient(service: ReturnType<typeof fakeService>) {
  const c = new FreePartnerClient({
    store: createFreePartnerTokenMemoryStore({ baseUrl: BASE, token: TOKEN }),
    baseUrl: BASE,
    fetch: service.fetch,
    sleep: async () => true,
  })
  await c.setEnabled(true)
  return c
}

const chatInit = (headers: Record<string, string> = {}): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify({
    model: FREE_PARTNER_MODEL_ID,
    messages: [{ role: 'user', content: 'x' }],
  }),
})

describe('Solar Free data consent: the request header', () => {
  it('sends no header by default', async () => {
    const service = fakeService()
    const c = await onClient(service)
    await c.chat(chatInit())
    await c.refreshQuota()
    expect(service.calls).toHaveLength(2)
    for (const init of service.calls) expect(dataHeaderOf(init)).toBeUndefined()
    expect(c.status().dataConsent).toBeUndefined()
  })

  it('sends X-Data-Collection: allow on a chat request only with both boxes ticked', async () => {
    const service = fakeService()
    const c = await onClient(service)
    c.setDataConsent({ personal: true, use: true })
    await c.chat(chatInit())
    await c.refreshQuota()
    expect(service.urls).toEqual([`${BASE}/v1/chat/completions`, `${BASE}/v1/quota`])
    expect(dataHeaderOf(service.calls[0]!)).toBe('allow')
    expect(c.status().dataConsent).toEqual({ personal: true, use: true })
  })

  it.each([
    { personal: false, use: false },
    { personal: true, use: false },
    { personal: false, use: true },
    { personal: true, use: true },
  ])('never sends the header with the quota check: %o', async (consent) => {
    const service = fakeService()
    const c = await onClient(service)
    c.setDataConsent(consent)
    await c.refreshQuota()
    expect(service.urls).toEqual([`${BASE}/v1/quota`])
    expect(dataHeaderOf(service.calls[0]!)).toBeUndefined()
    expect(service.calls[0]!.headers).toHaveProperty('Authorization', `Bearer ${TOKEN}`)
  })

  it.each([
    { personal: true, use: false },
    { personal: false, use: true },
  ])('sends no header with one box only: %o', async (consent) => {
    const service = fakeService()
    const c = await onClient(service)
    c.setDataConsent(consent)
    await c.chat(chatInit())
    expect(dataHeaderOf(service.calls[0]!)).toBeUndefined()
    expect(c.status().dataConsent).toEqual(consent)
  })

  it('drops the header from the very next request once a box is unticked', async () => {
    const service = fakeService()
    const c = await onClient(service)
    c.setDataConsent({ personal: true, use: true })
    await c.chat(chatInit())
    c.setDataConsent({ personal: true, use: false })
    await c.chat(chatInit())
    expect(dataHeaderOf(service.calls[0]!)).toBe('allow')
    expect(dataHeaderOf(service.calls[1]!)).toBeUndefined()
  })

  it('never passes on a header the request brought itself, and never another value', async () => {
    const service = fakeService()
    const c = await onClient(service)
    await c.chat(chatInit({ 'x-data-collection': 'allow' }))
    expect(dataHeaderOf(service.calls[0]!)).toBeUndefined()
    c.setDataConsent({ personal: true, use: true })
    await c.chat(chatInit({ 'X-Data-Collection': 'deny' }))
    const headers = service.calls[1]!.headers as Record<string, string>
    const names = Object.keys(headers).filter((n) => n.toLowerCase() === 'x-data-collection')
    expect(names).toHaveLength(1)
    expect(dataHeaderOf(service.calls[1]!)).toBe('allow')
  })

  it("the person's own Upstage key path carries no header, whatever the boxes say", async () => {
    const service = fakeService()
    const c = await onClient(service)
    c.setDataConsent({ personal: true, use: true })
    setFreePartnerClient(c)
    const fetchMock = vi.fn(
      async (_url: string, _init: RequestInit) =>
        new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const result = await chatForProvider(
      'upstage',
      { apiKey: 'up_own_key', model: 'solar-pro2' },
      'sys',
      'hi',
    )
    expect(result.ok).toBe(true)
    expect(fetchMock).toHaveBeenCalled()
    for (const [, init] of fetchMock.mock.calls) expect(dataHeaderOf(init)).toBeUndefined()
    expect(service.fetch).not.toHaveBeenCalled()
  })
})

describe('Solar Free data consent: settings and IPC', () => {
  const base = (): AiSettings => normalizeAiSettings({})

  it('reads absent or malformed consent as both off', () => {
    expect(freePartnerDataConsentOf(undefined)).toEqual({ personal: false, use: false })
    expect(freePartnerDataConsentOf({ personal: 'yes', use: 1 })).toEqual({
      personal: false,
      use: false,
    })
    expect(freePartnerDataAllowed({ personal: true, use: false })).toBe(false)
    expect(freePartnerDataAllowed({ personal: true, use: true })).toBe(true)
    expect(freePartnerDataAllowed(undefined)).toBe(false)
    expect(base().freePartnerDataConsent).toBeUndefined()
  })

  it('keeps the stored boxes from the file, with their time', () => {
    const at = '2026-12-11T00:00:00.000Z'
    expect(
      normalizeAiSettings({ providers: {}, freePartnerDataConsent: { personal: true, use: 1, at } })
        .freePartnerDataConsent,
    ).toEqual({ personal: true, use: false, at })
    expect(
      normalizeAiSettings({ providers: {}, freePartnerDataConsent: 'yes' }).freePartnerDataConsent,
    ).toBeUndefined()
  })

  it('a window cannot tick or untick the boxes by saving settings', () => {
    const consent = { personal: true, use: true, at: '2026-12-11T00:00:00.000Z' }
    const stored = { ...base(), freePartnerDataConsent: consent }
    const sentNone = sanitizeAiSettings({ ...base() })!
    expect(withStoredMainFields(sentNone, stored).freePartnerDataConsent).toEqual(consent)
    const sentOn = sanitizeAiSettings({ ...base(), freePartnerDataConsent: consent })!
    expect(withStoredMainFields(sentOn, base()).freePartnerDataConsent).toBeUndefined()
  })

  it('a status carries the boxes only when either is ticked', () => {
    expect(freePartnerStatusOf({ on: true, dataConsent: { personal: true, use: false } })).toEqual({
      on: true,
      ready: false,
      busy: false,
      dataConsent: { personal: true, use: false },
    })
    expect(
      freePartnerStatusOf({ on: true, dataConsent: { personal: false, use: false } }).dataConsent,
    ).toBeUndefined()
  })
})

describe('Solar Free data consent: from a start screen', () => {
  it('boxes ticked before turning on put the header on the first chat once on', async () => {
    const service = fakeService()
    const c = new FreePartnerClient({
      store: createFreePartnerTokenMemoryStore({ baseUrl: BASE, token: TOKEN }),
      baseUrl: BASE,
      fetch: service.fetch,
      sleep: async () => true,
    })
    // the start screen saves the ticks while Solar Free is still off
    c.setDataConsent({ personal: true, use: true })
    await c.setEnabled(true)
    await c.chat(chatInit())
    expect(dataHeaderOf(service.calls[0]!)).toBe('allow')
  })

  it("the window bridge passes the boxes on as booleans and opens only Upstage's two pages", async () => {
    const raw = {
      status: vi.fn(async () => ({ on: false, ready: false, busy: false })),
      setDataConsent: vi.fn(async (consent: unknown) => ({
        on: false,
        ready: false,
        busy: false,
        dataConsent: consent,
      })),
      openPage: vi.fn(async () => undefined),
    }
    ;(globalThis as Record<string, unknown>)[FREE_SOLAR_BRIDGE_KEY] = raw
    const bridge = freeSolarBridge()!
    const status = await bridge.setDataConsent({ personal: true, use: 'yes' as unknown as boolean })
    expect(raw.setDataConsent).toHaveBeenCalledWith({ personal: true, use: false })
    expect(status.dataConsent).toEqual({ personal: true, use: false })
    await bridge.openPage('privacy')
    await bridge.openPage('https://elsewhere.test/' as 'terms')
    expect(raw.openPage.mock.calls).toEqual([['privacy'], ['terms']])
  })
})

describe('Solar Free data consent: the record', () => {
  const t1 = '2026-12-11T01:00:00.000Z'
  const t2 = '2026-12-12T01:00:00.000Z'
  const t3 = '2026-12-13T01:00:00.000Z'

  it('a tick stamps the wording version and the time; an untick stamps the withdrawal', () => {
    const first = nextFreePartnerDataConsent(undefined, { personal: true, use: true }, t1)
    expect(first).toEqual({
      personal: true,
      use: true,
      at: t1,
      version: FREE_PARTNER_CONSENT_VERSION,
      agreedAt: t1,
    })
    const off = nextFreePartnerDataConsent(first, { personal: true, use: false }, t2)
    expect(off).toEqual({
      personal: true,
      use: false,
      at: t2,
      version: FREE_PARTNER_CONSENT_VERSION,
      agreedAt: t1,
      withdrawnAt: t2,
    })
    const again = nextFreePartnerDataConsent(off, { personal: true, use: true }, t3)
    expect(again).toMatchObject({ agreedAt: t3, withdrawnAt: t2 })
  })

  it('saving the same boxes moves only the time; an old wording version is replaced by a new tick', () => {
    const old = { personal: true, use: false, version: '2026-01-01', agreedAt: t1, at: t1 }
    expect(nextFreePartnerDataConsent(old, { personal: true, use: false }, t2)).toEqual({
      ...old,
      at: t2,
    })
    expect(nextFreePartnerDataConsent(old, { personal: true, use: true }, t2).version).toBe(
      FREE_PARTNER_CONSENT_VERSION,
    )
  })

  it('both off from nothing records no agreement at all', () => {
    expect(nextFreePartnerDataConsent(undefined, { personal: false, use: false }, t1)).toEqual({
      personal: false,
      use: false,
      at: t1,
    })
  })
})
