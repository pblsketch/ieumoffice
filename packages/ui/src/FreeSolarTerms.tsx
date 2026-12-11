import React, { useEffect, useRef, useState } from 'react'
import type { Lang } from '@genoffice/i18n'
import {
  FREE_PARTNER_NO_DATA_CONSENT,
  type FreePartnerDataConsent,
  type FreeSolarBridge,
} from '@genoffice/ai-provider/browser'
import { aiSubscriptionText, type AiSubscriptionStringKey } from './strings-ai-subscription'
import './ai-subscription.css'

/**
 * Solar Free's notice and optional consents, one part for every screen that
 * starts it (the first-run guide, Settings, the first-send offer) and for
 * Settings once it is on. The wording is the final one, versioned by
 * `FREE_PARTNER_CONSENT_VERSION`; the main process stamps that version with
 * each tick.
 *
 * - The notice (what is collected automatically, by whom, why, how long) is
 *   not a consent: it is shown, never ticked.
 * - The two optional boxes start unticked and starting never needs them. A
 *   tick is saved by the main process at once, the same value Settings shows
 *   later; requests carry the consent header only with both ticked.
 * - The terms line names the start button below it: pressing it accepts
 *   Upstage's terms.
 */

/** The boxes as the main process has them; a tick is saved at once and the answer shown */
export function useFreeSolarDataConsent(bridge: FreeSolarBridge | undefined): {
  readonly consent: FreePartnerDataConsent
  readonly saving: boolean
  readonly save: (next: FreePartnerDataConsent) => void
} {
  const [consent, setConsent] = useState<FreePartnerDataConsent>(FREE_PARTNER_NO_DATA_CONSENT)
  const [saving, setSaving] = useState(false)
  const latest = useRef(0)
  // a window's bridge is a new object on every call: hold the latest, subscribe once
  const held = useRef(bridge)
  held.current = bridge
  const present = bridge !== undefined
  useEffect(() => {
    const bridge = held.current
    if (!bridge) return
    let live = true
    void bridge.status().then((status) => {
      if (live && latest.current === 0)
        setConsent(status.dataConsent ?? FREE_PARTNER_NO_DATA_CONSENT)
    })
    const off = bridge.onChanged((status) => {
      if (live) setConsent(status.dataConsent ?? FREE_PARTNER_NO_DATA_CONSENT)
    })
    return () => {
      live = false
      off()
    }
  }, [present])
  const save = (next: FreePartnerDataConsent) => {
    const bridge = held.current
    if (!bridge) return
    const ticket = ++latest.current
    setConsent(next)
    setSaving(true)
    void bridge.setDataConsent(next).then((status) => {
      if (ticket !== latest.current) return
      setConsent(status.dataConsent ?? FREE_PARTNER_NO_DATA_CONSENT)
      setSaving(false)
    })
  }
  return { consent, saving, save }
}

function lines(text: string): React.JSX.Element {
  return (
    <ul className="ai-sub-terms-list">
      {text.split('\n').map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  )
}

function PageLink({
  bridge,
  page,
  children,
}: {
  readonly bridge: FreeSolarBridge
  readonly page: 'terms' | 'privacy'
  readonly children: React.ReactNode
}): React.JSX.Element {
  return (
    <button
      type="button"
      className="ai-sub-link"
      data-page={page}
      onClick={() => void bridge.openPage(page)}
    >
      {children}
    </button>
  )
}

/** What is collected automatically; folded under its first sentence once Solar Free is on */
export function FreeSolarNotice({
  lang,
  bridge,
  folded = false,
}: {
  readonly lang: Lang
  readonly bridge: FreeSolarBridge
  readonly folded?: boolean | undefined
}): React.JSX.Element {
  const t = (k: AiSubscriptionStringKey) => aiSubscriptionText(lang, k)
  const body = (
    <>
      {lines(t('freeSolarNoticeItems'))}
      <div>
        <PageLink bridge={bridge} page="privacy">
          {t('freeSolarPrivacyPolicy')}
        </PageLink>
      </div>
    </>
  )
  if (folded) {
    return (
      <details className="ai-sub-terms-fold" data-free-solar-notice="">
        <summary>{t('freeSolarNoticeLead')}</summary>
        <div className="ai-sub-terms">
          <p className="ai-sub-terms-head">{t('freeSolarCollector')}</p>
          {body}
        </div>
      </details>
    )
  }
  return (
    <div className="ai-sub-terms" data-free-solar-notice="">
      <p className="ai-sub-terms-head">{t('freeSolarCollector')}</p>
      <p className="ai-sub-terms-text">{t('freeSolarNoticeLead')}</p>
      {body}
    </div>
  )
}

/** The two optional boxes and the box that ticks both; each with its details */
export function FreeSolarConsent({
  lang,
  bridge,
  disabled = false,
}: {
  readonly lang: Lang
  readonly bridge: FreeSolarBridge
  readonly disabled?: boolean | undefined
}): React.JSX.Element {
  const t = (k: AiSubscriptionStringKey) => aiSubscriptionText(lang, k)
  const { consent, saving, save } = useFreeSolarDataConsent(bridge)
  const both = consent.personal && consent.use
  const off = disabled || saving
  const item = (
    which: keyof FreePartnerDataConsent,
    label: AiSubscriptionStringKey,
    detail: AiSubscriptionStringKey,
    link: React.ReactNode,
  ) => (
    <div className="ai-sub-consent-item" data-consent={which}>
      <label className="ai-sub-check">
        <input
          type="checkbox"
          checked={consent[which]}
          disabled={off}
          onChange={(e) => save({ ...consent, [which]: e.target.checked })}
        />
        <span>{t(label)}</span>
      </label>
      <details className="ai-sub-terms-fold">
        <summary>{t('freeSolarDataDetails')}</summary>
        <div className="ai-sub-terms">
          {lines(t(detail))}
          <div>{link}</div>
        </div>
      </details>
    </div>
  )
  return (
    <div className="ai-sub-terms" data-free-solar-consent="">
      <p className="ai-sub-terms-head">{t('freeSolarCollector')}</p>
      <p className="ai-sub-terms-text">{t('freeSolarDataLead')}</p>
      <label className="ai-sub-check" data-consent="all">
        <input
          type="checkbox"
          checked={both}
          disabled={off}
          onChange={(e) => save({ personal: e.target.checked, use: e.target.checked })}
        />
        <span>{t('freeSolarDataAll')}</span>
      </label>
      {item(
        'use',
        'freeSolarDataUse',
        'freeSolarDataUseDetail',
        <PageLink bridge={bridge} page="terms">
          {t('freeSolarDataUseTerms')}
        </PageLink>,
      )}
      {item(
        'personal',
        'freeSolarDataPersonal',
        'freeSolarDataPersonalDetail',
        <PageLink bridge={bridge} page="privacy">
          {t('freeSolarPrivacyPolicy')}
        </PageLink>,
      )}
      <p className="ai-sub-terms-text">{t('freeSolarDataWithdraw')}</p>
    </div>
  )
}

/** "Pressing [button] accepts Upstage's terms", with the terms as a link; right above that button */
export function FreeSolarTermsLine({
  lang,
  bridge,
  button,
}: {
  readonly lang: Lang
  readonly bridge: FreeSolarBridge
  /** the start button's own label, as it reads below */
  readonly button: string
}): React.JSX.Element {
  const [before, after = ''] = aiSubscriptionText(lang, 'freeSolarTermsPress', {
    button,
    terms: '{terms}',
  }).split('{terms}')
  return (
    <p className="ai-sub-terms-text" data-free-solar-terms="">
      {before}
      <PageLink bridge={bridge} page="terms">
        {aiSubscriptionText(lang, 'freeSolarTermsName')}
      </PageLink>
      {after}
    </p>
  )
}

/**
 * Everything a start screen shows above its start button: the notice, the
 * optional boxes and the terms line naming that button.
 */
export function FreeSolarStartTerms({
  lang,
  bridge,
  button,
  disabled,
}: {
  readonly lang: Lang
  readonly bridge: FreeSolarBridge
  readonly button: string
  readonly disabled?: boolean | undefined
}): React.JSX.Element {
  return (
    <div className="ai-sub-start-terms" data-free-solar-start="">
      <FreeSolarNotice lang={lang} bridge={bridge} />
      <FreeSolarConsent lang={lang} bridge={bridge} disabled={disabled} />
      <FreeSolarTermsLine lang={lang} bridge={bridge} button={button} />
    </div>
  )
}
