/**
 * Free Solar's IPC (Settings → AI): turn it on, turn it off, and where it
 * stands. The install token is asked for and kept here, in the main process:
 * no renderer ever receives it, only `FreePartnerStatus`.
 *
 * - Turning on is the person's press: the token request (and its proof of
 *   work) runs then, and the switch is saved only when a token was had.
 * - Nothing goes to the service while it is off. The quota is asked for when
 *   the app starts with it on, and when Settings asks (`refresh`), never on a
 *   timer.
 * - The two consent boxes (Upstage may keep the requests) are saved here and
 *   handed to the client at once: the next request follows them.
 */
import { ipcMain, shell, webContents } from 'electron'
import { safeExternalUrl } from '@genoffice/electron-utils'
import { aiFeaturesOn } from '@genoffice/electron-utils/app-choice'
import {
  AI_PROVIDERS,
  FREE_PARTNER_IPC_CHANNELS,
  FREE_PARTNER_OFF_STATUS,
  UPSTAGE_KEY_PAGE,
  UPSTAGE_PRIVACY_URL,
  UPSTAGE_TERMS_URL,
  freePartnerDataConsentOf,
  freePartnerOn,
  withUpstageKey,
  withoutUpstageKey,
} from '@genoffice/ai-provider/browser'
import type {
  AiSettings,
  FreePartnerDataConsent,
  FreePartnerEnableResult,
  FreePartnerStatus,
  UpstageKeyResult,
} from '@genoffice/ai-provider/browser'
import {
  FreePartnerClient,
  checkUpstageKey,
  createFreePartnerTokenFileStore,
  setFreePartnerClient,
} from '@genoffice/ai-provider/free-partner'

export interface FreeSolarIpcDeps {
  /** the app's data folder: the token file lives there */
  dataDir: string
  readSettings: () => AiSettings
  /** saves the switch (and the selection with it) and tells every window */
  setOn: (on: boolean) => void
  /** saves the two consent boxes (with the time) and tells every window */
  setDataConsent: (consent: FreePartnerDataConsent) => void
  /** checks, writes and announces new settings; false when they were refused */
  writeSettings: (settings: AiSettings) => boolean
  /** checks a pasted Upstage key; the real check unless a test hands in its own */
  checkKey?: ((apiKey: unknown) => Promise<UpstageKeyResult>) | undefined
}

function broadcast(status: FreePartnerStatus): void {
  for (const wc of webContents.getAllWebContents()) {
    if (!wc.isDestroyed()) wc.send(FREE_PARTNER_IPC_CHANNELS.changed, status)
  }
}

export function registerFreeSolarIpc(deps: FreeSolarIpcDeps): FreePartnerClient {
  const client = new FreePartnerClient({
    store: createFreePartnerTokenFileStore(deps.dataDir),
    onChange: broadcast,
  })
  setFreePartnerClient(client)

  // the switch and the consent boxes as the file has them; the first quota look waits for the app to be up
  const startSettings = deps.readSettings()
  client.setDataConsent(freePartnerDataConsentOf(startSettings.freePartnerDataConsent))
  const startOn = freePartnerOn(startSettings)
  void client.setEnabled(startOn).then(() => {
    if (startOn && aiFeaturesOn()) void client.refreshQuota().catch(() => undefined)
  })

  let pending: AbortController | null = null
  /** what a window learns while a policy keeps it from starting: off, and why */
  const policyOffStatus = (): FreePartnerStatus => ({ ...FREE_PARTNER_OFF_STATUS, policyOff: true })

  ipcMain.handle(FREE_PARTNER_IPC_CHANNELS.enable, async (): Promise<FreePartnerEnableResult> => {
    // nothing is asked for while AI features are off (editor choice spec 8.3)
    if (!aiFeaturesOn()) return { ok: false, code: 'unavailable', status: policyOffStatus() }
    pending?.abort()
    const attempt = new AbortController()
    pending = attempt
    try {
      const result = await client.enable(attempt.signal)
      if (result.ok) deps.setOn(true)
      return result.ok ? { ...result, status: client.status() } : result
    } finally {
      if (pending === attempt) pending = null
    }
  })

  ipcMain.handle(FREE_PARTNER_IPC_CHANNELS.disable, (): FreePartnerStatus => {
    pending?.abort()
    pending = null
    client.disable()
    deps.setOn(false)
    return client.status()
  })

  // the person's own ticks: saved, and the client follows them from the next request on
  ipcMain.handle(
    FREE_PARTNER_IPC_CHANNELS.dataConsent,
    (_event, input: unknown): FreePartnerStatus => {
      const consent = freePartnerDataConsentOf(input)
      deps.setDataConsent(consent)
      client.setDataConsent(consent)
      return client.status()
    },
  )

  ipcMain.handle(
    FREE_PARTNER_IPC_CHANNELS.status,
    async (_event, input: unknown): Promise<FreePartnerStatus> => {
      if (!aiFeaturesOn()) return policyOffStatus()
      const refresh = (input as { refresh?: unknown } | null)?.refresh === true
      if (refresh && client.isEnabled()) await client.refreshQuota().catch(() => undefined)
      return client.status()
    },
  )

  // the person's own Upstage key: pasted and connected by them, so the paid provider is their pick
  ipcMain.handle(
    FREE_PARTNER_IPC_CHANNELS.keyConnect,
    async (_event, input: unknown): Promise<UpstageKeyResult> => {
      if (!aiFeaturesOn()) return { ok: false, reason: 'network' }
      const apiKey = (input as { apiKey?: unknown } | null)?.apiKey
      const result = await (deps.checkKey ?? checkUpstageKey)(apiKey)
      if (!result.ok) return result
      const model = AI_PROVIDERS.find((meta) => meta.id === 'upstage')?.defaultModel ?? ''
      const written = deps.writeSettings(
        withUpstageKey(deps.readSettings(), String(apiKey).trim(), model),
      )
      return written ? { ok: true } : { ok: false, reason: 'network' }
    },
  )

  ipcMain.handle(FREE_PARTNER_IPC_CHANNELS.keyDisconnect, () => {
    deps.writeSettings(withoutUpstageKey(deps.readSettings()))
  })

  ipcMain.handle(FREE_PARTNER_IPC_CHANNELS.keyPage, async () => {
    const target = safeExternalUrl(UPSTAGE_KEY_PAGE)
    if (target) await shell.openExternal(target).catch(() => undefined)
  })

  // `{ page: 'privacy' }` opens the privacy policy; anything else the terms
  ipcMain.handle(FREE_PARTNER_IPC_CHANNELS.termsPage, async (_event, input: unknown) => {
    const page = (input as { page?: unknown } | null)?.page
    const target = safeExternalUrl(page === 'privacy' ? UPSTAGE_PRIVACY_URL : UPSTAGE_TERMS_URL)
    if (target) await shell.openExternal(target).catch(() => undefined)
  })

  return client
}
