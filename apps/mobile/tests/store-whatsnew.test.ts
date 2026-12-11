import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  APP_STORE_WHATS_NEW_MAX,
  WHATS_NEW_DIR,
  appStoreLocale,
  readWhatsNew,
} from '../scripts/app-store-submit.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const ROOT = join(here, '..', '..', '..')
/** Google Play's limit for the release notes of one language. */
const PLAY_MAX = 500

describe('store release notes (apps/mobile/store/whatsnew)', () => {
  const files = readdirSync(WHATS_NEW_DIR).filter((name) => name.startsWith('whatsnew-'))

  it('has Korean and English notes that both stores accept', () => {
    expect(files.sort()).toEqual(['whatsnew-en-US', 'whatsnew-ko-KR'])
    for (const name of files) {
      const text = readFileSync(join(WHATS_NEW_DIR, name), 'utf8').trim()
      expect(text.length, name).toBeGreaterThan(0)
      // Play counts characters; Korean syllables count as one each.
      expect([...text].length, name).toBeLessThanOrEqual(PLAY_MAX)
      expect(text.length, name).toBeLessThanOrEqual(APP_STORE_WHATS_NEW_MAX)
    }
  })

  it('maps the Play locale names to App Store locales', () => {
    expect(appStoreLocale('ko-KR')).toBe('ko')
    expect(appStoreLocale('en-US')).toBe('en-US')
    expect(Object.keys(readWhatsNew()).sort()).toEqual(['en-US', 'ko'])
  })
})

describe('release jobs', () => {
  const codemagic = readFileSync(join(ROOT, 'codemagic.yaml'), 'utf8')
  const workflow = readFileSync(join(ROOT, '.github', 'workflows', 'mobile-build.yml'), 'utf8')

  it('submits to App Store review only when asked, after the TestFlight upload', () => {
    const upload = codemagic.indexOf('- name: Upload to TestFlight')
    const submit = codemagic.indexOf('- name: Submit to App Store review')
    expect(upload).toBeGreaterThan(0)
    expect(submit).toBeGreaterThan(upload)
    const step = codemagic.slice(submit, codemagic.indexOf('artifacts:', submit))
    expect(step).toContain('if [ "${SUBMIT_APP_STORE:-false}" != "true" ]; then')
    expect(step).toContain('--build "$BUILD_VERSION"')
    expect(codemagic).toContain('SUBMIT_APP_STORE=true needs UPLOAD_TESTFLIGHT=true')
  })

  it('uploads to the chosen Play track with the same release notes', () => {
    expect(workflow).toContain('track: ${{ inputs.play_track }}')
    expect(workflow).toContain('whatsNewDirectory: apps/mobile/store/whatsnew')
  })
})
