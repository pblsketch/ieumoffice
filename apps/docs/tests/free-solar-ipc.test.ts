// Solar Free's IPC under the app's AI switch: with AI features off, a window
// learns it is kept off by policy and turning on asks the service nothing.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  FREE_PARTNER_IPC_CHANNELS,
  UPSTAGE_PRIVACY_URL,
  UPSTAGE_TERMS_URL,
} from '@genoffice/ai-provider/browser'
import { defaultAiSettings } from '@genoffice/ai-provider'
import { registerFreeSolarIpc } from '../src/main/free-solar-ipc'

const { handle, aiOn, enable, setDataConsent } = vi.hoisted(() => ({
  handle: vi.fn(),
  aiOn: { value: true },
  enable: vi.fn(),
  setDataConsent: vi.fn(),
}))
const { openExternal } = vi.hoisted(() => ({
  openExternal: vi.fn(async (_url: string) => undefined),
}))
vi.mock('electron', () => ({
  ipcMain: { handle },
  shell: { openExternal },
  webContents: { getAllWebContents: () => [] },
}))
vi.mock('@genoffice/electron-utils', () => ({ safeExternalUrl: (url: string) => url }))
vi.mock('@genoffice/electron-utils/app-choice', () => ({ aiFeaturesOn: () => aiOn.value }))
vi.mock('@genoffice/ai-provider/free-partner', () => ({
  FreePartnerClient: class {
    enable = enable
    setEnabled = async () => undefined
    refreshQuota = async () => undefined
    isEnabled = () => false
    disable = () => undefined
    setDataConsent = setDataConsent
    status = () => ({ on: false, ready: false, busy: false })
  },
  checkUpstageKey: vi.fn(),
  createFreePartnerTokenFileStore: () => ({}),
  setFreePartnerClient: () => undefined,
}))

const call = (channel: string, input?: unknown) => {
  const found = handle.mock.calls.find(([name]) => name === channel)
  return found![1]({ sender: {} }, input)
}

const setOn = vi.fn()
const saveConsent = vi.fn()
let stored = defaultAiSettings()

function register() {
  registerFreeSolarIpc({
    dataDir: 'unused',
    readSettings: () => stored,
    setOn,
    setDataConsent: saveConsent,
    writeSettings: () => true,
  })
}

describe('Solar Free IPC and the AI switch', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    aiOn.value = true
    stored = defaultAiSettings()
    enable.mockResolvedValue({ ok: true })
    register()
  })

  it('with AI features off: the status says policy, and turning on asks the service nothing', async () => {
    aiOn.value = false
    await expect(call(FREE_PARTNER_IPC_CHANNELS.status, { refresh: false })).resolves.toEqual({
      on: false,
      ready: false,
      busy: false,
      policyOff: true,
    })
    const result = await call(FREE_PARTNER_IPC_CHANNELS.enable)
    expect(result).toMatchObject({ ok: false, code: 'unavailable', status: { policyOff: true } })
    expect(enable).not.toHaveBeenCalled()
    expect(setOn).not.toHaveBeenCalled()
  })

  it('with AI features on: no policy flag, and turning on stores the switch', async () => {
    const status = await call(FREE_PARTNER_IPC_CHANNELS.status, { refresh: false })
    expect(status).not.toHaveProperty('policyOff')
    const result = await call(FREE_PARTNER_IPC_CHANNELS.enable)
    expect(result.ok).toBe(true)
    expect(enable).toHaveBeenCalledOnce()
    expect(setOn).toHaveBeenCalledWith(true)
  })
})

describe('Solar Free IPC and the consent boxes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    handle.mockReset()
    aiOn.value = true
    stored = defaultAiSettings()
  })

  it('starts with both off when the file has none, and with the stored boxes otherwise', () => {
    register()
    expect(setDataConsent).toHaveBeenLastCalledWith({ personal: false, use: false })
    handle.mockReset()
    stored = {
      ...defaultAiSettings(),
      freePartnerDataConsent: { personal: true, use: true, at: '2026-12-11T00:00:00.000Z' },
    }
    register()
    expect(setDataConsent).toHaveBeenLastCalledWith({ personal: true, use: true })
  })

  it('saves the ticks and hands them to the client at once; anything odd reads as off', () => {
    register()
    call(FREE_PARTNER_IPC_CHANNELS.dataConsent, { personal: true, use: true })
    expect(saveConsent).toHaveBeenLastCalledWith({ personal: true, use: true })
    expect(setDataConsent).toHaveBeenLastCalledWith({ personal: true, use: true })
    call(FREE_PARTNER_IPC_CHANNELS.dataConsent, { personal: 'yes', use: true })
    expect(saveConsent).toHaveBeenLastCalledWith({ personal: false, use: true })
    expect(setDataConsent).toHaveBeenLastCalledWith({ personal: false, use: true })
  })

  it("opens Upstage's terms, or its privacy policy when asked, and nothing else", async () => {
    register()
    await call(FREE_PARTNER_IPC_CHANNELS.termsPage)
    await call(FREE_PARTNER_IPC_CHANNELS.termsPage, { page: 'privacy' })
    await call(FREE_PARTNER_IPC_CHANNELS.termsPage, { page: 'https://elsewhere.test/' })
    expect(openExternal.mock.calls.map(([url]) => url)).toEqual([
      UPSTAGE_TERMS_URL,
      UPSTAGE_PRIVACY_URL,
      UPSTAGE_TERMS_URL,
    ])
  })
})
