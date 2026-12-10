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
 */
import { ipcMain, webContents } from 'electron'
import { aiFeaturesOn } from '@genoffice/electron-utils/app-choice'
import {
  FREE_PARTNER_IPC_CHANNELS,
  FREE_PARTNER_OFF_STATUS,
  freePartnerOn,
} from '@genoffice/ai-provider/browser'
import type {
  AiSettings,
  FreePartnerEnableResult,
  FreePartnerStatus,
} from '@genoffice/ai-provider/browser'
import {
  FreePartnerClient,
  createFreePartnerTokenFileStore,
  setFreePartnerClient,
} from '@genoffice/ai-provider/free-partner'

export interface FreeSolarIpcDeps {
  /** the app's data folder: the token file lives there */
  dataDir: string
  readSettings: () => AiSettings
  /** saves the switch (and the selection with it) and tells every window */
  setOn: (on: boolean) => void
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

  // the switch as the file has it; the first quota look waits for the app to be up
  const startOn = freePartnerOn(deps.readSettings())
  void client.setEnabled(startOn).then(() => {
    if (startOn && aiFeaturesOn()) void client.refreshQuota().catch(() => undefined)
  })

  let pending: AbortController | null = null

  ipcMain.handle(FREE_PARTNER_IPC_CHANNELS.enable, async (): Promise<FreePartnerEnableResult> => {
    // nothing is asked for while AI features are off (editor choice spec 8.3)
    if (!aiFeaturesOn()) return { ok: false, code: 'unavailable', status: client.status() }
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

  ipcMain.handle(
    FREE_PARTNER_IPC_CHANNELS.status,
    async (_event, input: unknown): Promise<FreePartnerStatus> => {
      if (!aiFeaturesOn()) return FREE_PARTNER_OFF_STATUS
      const refresh = (input as { refresh?: unknown } | null)?.refresh === true
      if (refresh && client.isEnabled()) await client.refreshQuota().catch(() => undefined)
      return client.status()
    },
  )

  return client
}
