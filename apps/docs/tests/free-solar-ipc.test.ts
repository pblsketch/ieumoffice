// Solar Free's IPC under the app's AI switch: with AI features off, a window
// learns it is kept off by policy and turning on asks the service nothing.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FREE_PARTNER_IPC_CHANNELS } from '@genoffice/ai-provider/browser'
import { defaultAiSettings } from '@genoffice/ai-provider'
import { registerFreeSolarIpc } from '../src/main/free-solar-ipc'

const { handle, aiOn, enable } = vi.hoisted(() => ({
  handle: vi.fn(),
  aiOn: { value: true },
  enable: vi.fn(),
}))
vi.mock('electron', () => ({
  ipcMain: { handle },
  shell: { openExternal: vi.fn() },
  webContents: { getAllWebContents: () => [] },
}))
vi.mock('@genoffice/electron-utils', () => ({ safeExternalUrl: vi.fn() }))
vi.mock('@genoffice/electron-utils/app-choice', () => ({ aiFeaturesOn: () => aiOn.value }))
vi.mock('@genoffice/ai-provider/free-partner', () => ({
  FreePartnerClient: class {
    enable = enable
    setEnabled = async () => undefined
    refreshQuota = async () => undefined
    isEnabled = () => false
    disable = () => undefined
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

describe('Solar Free IPC and the AI switch', () => {
  const setOn = vi.fn()
  beforeEach(() => {
    vi.clearAllMocks()
    aiOn.value = true
    enable.mockResolvedValue({ ok: true })
    registerFreeSolarIpc({
      dataDir: 'unused',
      readSettings: () => defaultAiSettings(),
      setOn,
      writeSettings: () => true,
    })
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
