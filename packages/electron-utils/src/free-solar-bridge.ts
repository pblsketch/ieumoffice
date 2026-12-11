/// The preload side of Solar Free: what every window exposes as
/// `window.ieumFreeSolar` (`FREE_SOLAR_BRIDGE_KEY`). The install token never
/// passes here. The answers go on as they came: the screens read them again
/// through `freeSolarBridge()` of `@genoffice/ai-provider/browser`, so a
/// screen only ever sees a well-formed value. Runs in sandboxed preloads:
/// imports only electron.
import { ipcRenderer } from 'electron'

/** The window property; `FREE_SOLAR_BRIDGE_KEY` of ai-provider, kept equal by a test */
export const FREE_SOLAR_BRIDGE_KEY = 'ieumFreeSolar'

/** The channels; `FREE_PARTNER_IPC_CHANNELS` of ai-provider, kept equal by a test */
export const FREE_SOLAR_BRIDGE_CHANNELS = {
  status: 'ai:free-partner-status',
  enable: 'ai:free-partner-enable',
  changed: 'ai:free-partner-changed',
  keyConnect: 'ai:upstage-key-connect',
  keyDisconnect: 'ai:upstage-key-disconnect',
  keyPage: 'ai:upstage-key-page',
  openSettings: 'ai:open-model-settings',
} as const

export interface RawFreeSolarBridge {
  status(refresh?: boolean): Promise<unknown>
  onChanged(listener: (status: unknown) => void): () => void
  enable(): Promise<unknown>
  connectKey(apiKey: string): Promise<unknown>
  disconnectKey(): Promise<void>
  openKeyPage(): Promise<void>
  openSettings(): Promise<void>
}

export function freeSolarBridge(): RawFreeSolarBridge {
  const c = FREE_SOLAR_BRIDGE_CHANNELS
  return {
    status: (refresh) =>
      ipcRenderer.invoke(c.status, { refresh: refresh === true }).catch(() => null),
    onChanged(listener) {
      const handler = (_event: unknown, raw: unknown) => listener(raw)
      ipcRenderer.on(c.changed, handler)
      return () => {
        ipcRenderer.removeListener(c.changed, handler)
      }
    },
    enable: () => ipcRenderer.invoke(c.enable).catch(() => null),
    connectKey: (apiKey) =>
      ipcRenderer.invoke(c.keyConnect, { apiKey: String(apiKey) }).catch(() => null),
    disconnectKey: async () => {
      await ipcRenderer.invoke(c.keyDisconnect).catch(() => undefined)
    },
    openKeyPage: async () => {
      await ipcRenderer.invoke(c.keyPage).catch(() => undefined)
    },
    openSettings: async () => {
      await ipcRenderer.invoke(c.openSettings).catch(() => undefined)
    },
  }
}
