import { useEffect, useState } from 'react'
import { FreeSolarKeyRow, aiSubscriptionText } from '@genoffice/ui'
import type { Lang } from '@genoffice/i18n'
import {
  FREE_PARTNER_NO_DATA_CONSENT,
  FREE_PARTNER_OFF_STATUS,
  FREE_SOLAR_NAME,
  freePartnerEnableResultOf,
  freePartnerStatusOf,
  freeSolarBridge,
} from '@genoffice/ai-provider/browser'
import type {
  AiSettings,
  FreePartnerDataConsent,
  FreePartnerStatus,
  FreePartnerStopCode,
} from '@genoffice/ai-provider/browser'
import { freeSolarRowView } from './free-solar'
import './drive.css'

/**
 * Solar Free in Settings → AI (design 2 and 6): the first card of the section,
 * on the subscription cards' own parts. Turned on only by the person's press;
 * the main process asks for the install token then and never hands it here.
 * Once on, the card shows today's free requests and the row for the person's
 * own Upstage key; with that key connected, it says the key bills their
 * account and offers to disconnect it (back to Solar Free). While on, a folded
 * part holds the two consent boxes that let Upstage keep the requests: both
 * off unless the person ticks them.
 */
export function FreeSolarSection({
  lang,
  settings = null,
}: {
  lang: Lang
  /** the AI settings as read, for the own-key state and what is in use; null while loading */
  settings?: AiSettings | null | undefined
}) {
  const [status, setStatus] = useState<FreePartnerStatus>(FREE_PARTNER_OFF_STATUS)
  const [failed, setFailed] = useState<FreePartnerStopCode | null>(null)
  const [pressing, setPressing] = useState(false)
  const bridge = freeSolarBridge()

  useEffect(() => {
    let alive = true
    // opening Settings is one of the two moments the quota is asked for
    // a host without the Solar Free bridge (an older preload) shows it off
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

  const press = async (turnOn: boolean) => {
    setFailed(null)
    setPressing(true)
    try {
      if (!turnOn) {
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

  const view = freeSolarRowView(lang, status, failed, pressing, settings)
  const t = (key: Parameters<typeof aiSubscriptionText>[1], params?: Record<string, number>) =>
    aiSubscriptionText(lang, key, params)
  const connected = view.on || view.ownKey
  const statusText = view.busy
    ? t('freeSolarStarting')
    : connected
      ? t(view.inUse ? 'freeSolarStatusInUse' : 'freeSolarStatusOn')
      : t('freeSolarStatusOff')
  return (
    <>
      <h4 className="set-pane-subtitle set-sub-title">{t('freeSolarSectionTitle')}</h4>
      <div className="set-field-desc set-ai-note">{t('freeSolarSectionBody')}</div>
      <div
        className="ai-sub-card"
        data-free-solar=""
        data-tone={connected && !view.busy ? 'ok' : 'neutral'}
        data-state={view.ownKey ? 'own-key' : view.on ? 'on' : 'off'}
      >
        <div className="ai-sub-card-head">
          <span className="ai-sub-card-name">{FREE_SOLAR_NAME}</span>
          {connected && (
            <span
              className="ai-sub-guide-badge"
              data-badge={view.ownKey ? 'own-key' : 'guideBadgeReady'}
            >
              {t(view.ownKey ? 'freeSolarBadgeKey' : 'freeSolarBadgeFree')}
            </span>
          )}
          <span className="ai-sub-card-status" role="status" data-note="state">
            {statusText}
          </span>
        </div>
        {view.ownKey ? (
          <>
            <p className="ai-sub-note">{t('freeSolarKeyInUse')}</p>
            <p className="ai-sub-note" data-note="provided-by">
              {t('freeSolarProvidedBy')}
            </p>
            {bridge && (
              <div className="ai-sub-actions">
                <button
                  type="button"
                  className="ai-sub-btn"
                  data-action="disconnect-key"
                  onClick={() => void bridge.disconnectKey()}
                >
                  {t('freeSolarKeyDisconnect')}
                </button>
              </div>
            )}
          </>
        ) : view.on ? (
          <>
            {view.quota && (
              <p className="ai-sub-note" data-note="quota">
                {t('freeSolarQuotaLine', view.quota)}
              </p>
            )}
            <p className="ai-sub-note" data-note="provided-by">
              {t('freeSolarProvidedBy')}
            </p>
            <FreeSolarDataConsentPart
              lang={lang}
              consent={status.dataConsent ?? FREE_PARTNER_NO_DATA_CONSENT}
              onStatus={setStatus}
            />
            {bridge && (
              // folded at first: a key bills the person's own account, so the
              // free card leads and the key field waits for a press
              <details className="set-intg-details" data-free-solar-key="">
                <summary>{t('freeSolarKeyOpen')}</summary>
                <FreeSolarKeyRow lang={lang} bridge={bridge} />
              </details>
            )}
            <button
              type="button"
              className="ai-sub-link"
              data-action="turn-off"
              disabled={view.busy}
              onClick={() => void press(false)}
            >
              {t('freeSolarTurnOff')}
            </button>
          </>
        ) : (
          <>
            <p className="ai-sub-note">{t('freeSolarDesc')}</p>
            <p className="ai-sub-note" data-note="provided-by">
              {t('freeSolarProvidedBy')}
            </p>
            <div className="ai-sub-actions">
              <button
                type="button"
                className="ai-sub-btn primary"
                data-action="turn-on"
                aria-busy={view.busy}
                disabled={view.busy}
                onClick={() => void press(true)}
              >
                {t('freeSolarTurnOn')}
              </button>
            </div>
          </>
        )}
      </div>
      {view.problem && (
        <div className="set-sub-failed" role="alert" data-provider="upstage-free">
          {view.problem}
        </div>
      )}
      <div className="set-field-desc set-ai-note" data-free-solar-note="">
        {t('freeSolarPrivacy')}
      </div>
    </>
  )
}

/**
 * The folded part of the Solar Free card (shown only while it is on) with the
 * two consent boxes, each with its details. Both start off. A tick is saved
 * by the main process at once; requests carry the consent header only with
 * both ticked, and unticking stops it from the next request on.
 */
export function FreeSolarDataConsentPart({
  lang,
  consent,
  onStatus,
}: {
  lang: Lang
  consent: FreePartnerDataConsent
  onStatus: (status: FreePartnerStatus) => void
}) {
  const [saving, setSaving] = useState(false)
  const t = (key: Parameters<typeof aiSubscriptionText>[1]) => aiSubscriptionText(lang, key)
  const save = async (next: FreePartnerDataConsent) => {
    if (!window.aiOffice.setFreeSolarDataConsent) return
    setSaving(true)
    try {
      onStatus(freePartnerStatusOf(await window.aiOffice.setFreeSolarDataConsent(next)))
    } catch {
      // the main process keeps what it had; the boxes show its answer on the next status
    } finally {
      setSaving(false)
    }
  }
  const box = (
    which: keyof FreePartnerDataConsent,
    label: 'freeSolarDataPersonal' | 'freeSolarDataUse',
    detail: 'freeSolarDataPersonalDetail' | 'freeSolarDataUseDetail',
  ) => (
    <div data-consent={which}>
      <label className="set-drive-toggle">
        <input
          type="checkbox"
          checked={consent[which]}
          disabled={saving}
          onChange={(e) => void save({ ...consent, [which]: e.target.checked })}
        />
        <span className="set-drive-toggle-title">{t(label)}</span>
      </label>
      <details className="set-intg-details">
        <summary>{t('freeSolarDataDetails')}</summary>
        <ul className="set-field-desc">
          {t(detail)
            .split('\n')
            .map((line) => (
              <li key={line}>{line}</li>
            ))}
        </ul>
      </details>
    </div>
  )
  return (
    <details className="set-intg-details" data-free-solar-data="">
      <summary>{t('freeSolarDataTitle')}</summary>
      <div className="set-field-stack">
        <div className="set-field-desc">{t('freeSolarDataLead')}</div>
        {box('personal', 'freeSolarDataPersonal', 'freeSolarDataPersonalDetail')}
        {box('use', 'freeSolarDataUse', 'freeSolarDataUseDetail')}
        <div className="set-field-desc">{t('freeSolarDataWithdraw')}</div>
        {/* a row of its own, so the link keeps its width at the left instead of stretching */}
        <div className="ai-sub-actions">
          <button
            type="button"
            className="ai-sub-link"
            data-action="terms"
            onClick={() => void window.aiOffice.openFreeSolarTerms?.()}
          >
            {t('freeSolarDataTerms')}
          </button>
        </div>
      </div>
    </details>
  )
}
