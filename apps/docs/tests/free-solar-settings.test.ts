// Free Solar's switch as the settings file keeps it: turning on selects it,
// turning off puts a selection of it back to auto, and nothing else moves.
import { describe, expect, it } from 'vitest'
import { FREE_PARTNER_ID, normalizeAiSettings } from '@genoffice/ai-provider'
import { withFreePartnerOn } from '../src/main/ai-run'

describe('withFreePartnerOn', () => {
  it('turning on stores the switch and makes it the AI in use', () => {
    const next = withFreePartnerOn({ provider: 'openai', providers: {} }, true)
    expect(next.freePartnerOn).toBe(true)
    expect(next.provider).toBe(FREE_PARTNER_ID)
  })

  it('turning off removes the switch and puts its selection back to auto', () => {
    const on = withFreePartnerOn({ providers: {} }, true)
    const off = withFreePartnerOn(on, false)
    expect(off.freePartnerOn).toBeUndefined()
    expect(off.provider).toBe('auto')
    expect(normalizeAiSettings(off).freePartnerOn).toBeUndefined()
  })

  it('turning off leaves another selection alone', () => {
    const off = withFreePartnerOn({ provider: 'openai', providers: {}, freePartnerOn: true }, false)
    expect(off.provider).toBe('openai')
  })

  it('never writes a token into the settings', () => {
    const on = withFreePartnerOn({ providers: {} }, true)
    expect(on.providers[FREE_PARTNER_ID]).toEqual({ apiKey: '', model: 'solar-free' })
  })
})
