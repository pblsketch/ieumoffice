import { useEffect, useState } from 'react'
import { aiSubscriptionText } from '@genoffice/ui'
import type { Lang } from '@genoffice/i18n'
import {
  FREE_PARTNER_OFF_STATUS,
  freePartnerEnableResultOf,
  freePartnerStatusOf,
} from '@genoffice/ai-provider/browser'
import type { FreePartnerStatus, FreePartnerStopCode } from '@genoffice/ai-provider/browser'
import { freeSolarRowView } from './free-solar'

/**
 * Free Solar in Settings → AI: one row with a switch, the existing settings
 * row and switch look (DESIGN.md). On only by the person's press; the main
 * process asks for the install token then and never hands it here.
 */
export function FreeSolarSection({ lang }: { lang: Lang }) {
  const [status, setStatus] = useState<FreePartnerStatus>(FREE_PARTNER_OFF_STATUS)
  const [failed, setFailed] = useState<FreePartnerStopCode | null>(null)
  const [pressing, setPressing] = useState(false)

  useEffect(() => {
    let alive = true
    // opening Settings is one of the two moments the quota is asked for
    // a host without the free Solar bridge (an older preload) shows it off
    void window.aiOffice
      .getFreeSolarStatus?.(true)
      ?.then((next) => {
        if (alive) setStatus(freePartnerStatusOf(next))
      })
      .catch(() => {})
    const off = window.aiOffice.onFreeSolarChanged?.((next) => {
      if (alive) setStatus(freePartnerStatusOf(next))
    })
    return () => {
      alive = false
      off?.()
    }
  }, [])

  const toggle = async () => {
    setFailed(null)
    setPressing(true)
    try {
      if (status.on) {
        setStatus(freePartnerStatusOf(await window.aiOffice.disableFreeSolar()))
      } else {
        // read again here: a bridge that answers anything else reads as a failed turn-on
        const result = freePartnerEnableResultOf(await window.aiOffice.enableFreeSolar())
        setStatus(result.status)
        if (!result.ok) setFailed(result.code)
      }
    } catch {
      setFailed('network')
    } finally {
      setPressing(false)
    }
  }

  const view = freeSolarRowView(lang, status, failed, pressing)
  const name = aiSubscriptionText(lang, 'freeSolarName')
  return (
    <>
      <div className="set-field set-field-top" data-free-solar="">
        <div className="set-field-text">
          <div className="set-field-stack">
            <div className="set-field-label">{name}</div>
            <div className="set-field-desc">{aiSubscriptionText(lang, 'freeSolarDesc')}</div>
            {/* where it stands, in the line under the description like the other rows' notes */}
            <div
              className="set-field-desc"
              data-note="state"
              data-state={view.on ? 'on' : 'off'}
              role="status"
            >
              {view.busy
                ? aiSubscriptionText(lang, 'freeSolarStarting')
                : aiSubscriptionText(lang, view.on ? 'freeSolarOn' : 'freeSolarOff')}
              {!view.busy && view.quota && (
                <span data-note="quota">
                  {' · '}
                  {aiSubscriptionText(lang, 'freeSolarQuota', view.quota)}
                </span>
              )}
            </div>
          </div>
        </div>
        <button
          className="set-switch"
          role="switch"
          aria-checked={view.on}
          aria-label={name}
          aria-busy={view.busy}
          disabled={view.busy}
          onClick={() => void toggle()}
        />
      </div>
      {view.problem && (
        <div className="set-sub-failed" role="alert" data-provider="upstage-free">
          {view.problem}
        </div>
      )}
      <div className="set-field-desc set-ai-note" data-free-solar-note="">
        {aiSubscriptionText(lang, 'freeSolarPrivacy')}
      </div>
    </>
  )
}
