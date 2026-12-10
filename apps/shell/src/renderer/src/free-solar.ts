/**
 * What the free Solar row in Settings → AI shows, as a plain function of the
 * status the main process reports and the press under way, so the rules are
 * testable without a DOM. FreeSolarSection.tsx only lays it out.
 */
import { formatAiResetTime, freeSolarStopText } from '@genoffice/ui'
import type { Lang } from '@genoffice/i18n'
import type { FreePartnerStatus, FreePartnerStopCode } from '@genoffice/ai-provider/browser'

export interface FreeSolarRowView {
  /** the switch's position: on only once the main process saved it on */
  readonly on: boolean
  /** a press is under way (the token request): the switch waits */
  readonly busy: boolean
  /** today's conversations, while on and known */
  readonly quota?: { remaining: number; limit: number } | undefined
  /** why it cannot be used now (or why turning on failed), in the screen's language */
  readonly problem?: string | undefined
}

export function freeSolarRowView(
  lang: Lang,
  status: FreePartnerStatus,
  failed: FreePartnerStopCode | null,
  pressing: boolean,
  now: number = Date.now(),
): FreeSolarRowView {
  const busy = pressing || status.busy
  const stop = failed ?? status.stopped?.code
  const until = failed ? undefined : status.stopped?.until
  const time = until !== undefined ? formatAiResetTime(lang, until, now) : undefined
  return {
    on: status.on,
    busy,
    ...(status.on && status.quota
      ? { quota: { remaining: status.quota.remaining, limit: status.quota.limit } }
      : {}),
    ...(stop && !busy ? { problem: freeSolarStopText(lang, stop, time) } : {}),
  }
}
