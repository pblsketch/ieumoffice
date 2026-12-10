/**
 * What the Solar Free card in Settings → AI shows, as a plain function of the
 * status the main process reports, the settings and the press under way, so
 * the rules are testable without a DOM. FreeSolarSection.tsx only lays it out.
 */
import { formatAiResetTime, freeSolarStopText } from '@genoffice/ui'
import type { Lang } from '@genoffice/i18n'
import {
  FREE_PARTNER_ID,
  isKeyProviderConfigured,
  providerSelectionOf,
} from '@genoffice/ai-provider/browser'
import type {
  AiSettings,
  FreePartnerStatus,
  FreePartnerStopCode,
} from '@genoffice/ai-provider/browser'

export interface FreeSolarRowView {
  /** Solar Free is on: the main process saved it on (the person's own press) */
  readonly on: boolean
  /** a press is under way (the token request) */
  readonly busy: boolean
  /** the person's own Upstage key is connected: the card says so instead of the free count */
  readonly ownKey: boolean
  /** Solar Free, or the person's own key, is the AI in use */
  readonly inUse: boolean
  /** today's free requests, while on and known */
  readonly quota?: { remaining: number; limit: number } | undefined
  /** why it cannot be used now (or why turning on failed), in the screen's language */
  readonly problem?: string | undefined
}

export function freeSolarRowView(
  lang: Lang,
  status: FreePartnerStatus,
  failed: FreePartnerStopCode | null,
  pressing: boolean,
  settings: Pick<AiSettings, 'provider' | 'providers' | 'freePartnerOn'> | null = null,
  now: number = Date.now(),
): FreeSolarRowView {
  const busy = pressing || status.busy
  const stop = failed ?? status.stopped?.code
  const until = failed ? undefined : status.stopped?.until
  const time = until !== undefined ? formatAiResetTime(lang, until, now) : undefined
  const ownKey = settings ? isKeyProviderConfigured(settings, 'upstage') : false
  const selection = settings ? providerSelectionOf(settings) : undefined
  const inUse = ownKey ? selection === 'upstage' : status.on && selection === FREE_PARTNER_ID
  return {
    on: status.on,
    busy,
    ownKey,
    inUse,
    ...(status.on && !ownKey && status.quota
      ? { quota: { remaining: status.quota.remaining, limit: status.quota.limit } }
      : {}),
    ...(stop && !busy && !ownKey ? { problem: freeSolarStopText(lang, stop, time) } : {}),
  }
}
