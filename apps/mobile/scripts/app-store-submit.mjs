#!/usr/bin/env node
// Sends an uploaded iOS build to App Store review: waits until App Store Connect has processed
// the build, makes (or reuses) the App Store version, writes the "What's New" text from
// apps/mobile/store/whatsnew, attaches the build and submits the version for review.
//
// Usage: node scripts/app-store-submit.mjs --version 1.0.1 --build 112 [--release after-approval|manual]
// Env:   APP_STORE_CONNECT_KEY_ID, APP_STORE_CONNECT_ISSUER_ID, APP_STORE_CONNECT_KEY_P8 (key text)
//
// No npm dependencies on purpose: it runs in the release job next to the App Store Connect key.
import { createPrivateKey, createSign } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const BUNDLE_ID = 'com.ieumoffice.mobile'
export const WHATS_NEW_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'store',
  'whatsnew',
)
/** App Store "What's New" limit per language. */
export const APP_STORE_WHATS_NEW_MAX = 4000

/**
 * App Store Connect locale for a whatsnew file locale. Play uses ko-KR; the App Store lists
 * Korean as plain "ko" and English (U.S.) as "en-US".
 */
export function appStoreLocale(fileLocale) {
  if (fileLocale === 'ko-KR') return 'ko'
  return fileLocale
}

/** Reads apps/mobile/store/whatsnew/whatsnew-<locale> files into { [appStoreLocale]: text }. */
export function readWhatsNew(dir = WHATS_NEW_DIR) {
  const notes = {}
  for (const name of readdirSync(dir)) {
    const m = /^whatsnew-([A-Za-z]{2,3}(?:-[A-Za-z]{2,4})?)$/.exec(name)
    if (!m) continue
    const text = readFileSync(join(dir, name), 'utf8').replace(/\r\n/g, '\n').trim()
    if (text) notes[appStoreLocale(m[1])] = text
  }
  return notes
}

function parseArgs(argv) {
  const out = { release: 'after-approval' }
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i]
    const value = argv[i + 1]
    if (key === '--version') out.version = value
    else if (key === '--build') out.build = value
    else if (key === '--release') out.release = value
    else continue
    i++
  }
  if (!/^\d+\.\d+\.\d+$/.test(out.version ?? '')) throw new Error('--version must look like 1.0.1')
  if (!/^\d+$/.test(out.build ?? '')) throw new Error('--build must be the CFBundleVersion number')
  if (!['after-approval', 'manual'].includes(out.release)) {
    throw new Error('--release must be after-approval or manual')
  }
  return out
}

function makeClient(env) {
  const keyId = env.APP_STORE_CONNECT_KEY_ID
  const issuer = env.APP_STORE_CONNECT_ISSUER_ID
  const pem = env.APP_STORE_CONNECT_KEY_P8
  if (!keyId || !issuer || !pem) throw new Error('App Store Connect key variables are not set')
  const key = createPrivateKey(pem)
  const b64u = (v) => Buffer.from(v).toString('base64url')
  const token = () => {
    const now = Math.floor(Date.now() / 1000)
    const head = b64u(JSON.stringify({ alg: 'ES256', kid: keyId, typ: 'JWT' }))
    const body = b64u(
      JSON.stringify({ iss: issuer, iat: now, exp: now + 1100, aud: 'appstoreconnect-v1' }),
    )
    const sig = createSign('SHA256')
      .update(`${head}.${body}`)
      .sign({ key, dsaEncoding: 'ieee-p1363' })
    return `${head}.${body}.${b64u(sig)}`
  }
  return async function api(method, path, data) {
    const res = await fetch(`https://api.appstoreconnect.apple.com${path}`, {
      method,
      headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
      body: data ? JSON.stringify({ data }) : undefined,
    })
    const text = await res.text()
    const json = text ? JSON.parse(text) : {}
    if (!res.ok) {
      const detail = (json.errors ?? []).map((e) => `${e.code}: ${e.detail ?? e.title}`).join('; ')
      throw new Error(`${method} ${path} -> ${res.status} ${detail}`)
    }
    return json
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const notes = readWhatsNew()
  if (!notes.ko) throw new Error('apps/mobile/store/whatsnew/whatsnew-ko-KR is missing or empty')
  for (const [locale, text] of Object.entries(notes)) {
    if (text.length > APP_STORE_WHATS_NEW_MAX) {
      throw new Error(`What's New for ${locale} is over ${APP_STORE_WHATS_NEW_MAX} characters`)
    }
  }
  const api = makeClient(process.env)

  const apps = await api('GET', `/v1/apps?filter[bundleId]=${BUNDLE_ID}`)
  const appId = apps.data[0]?.id
  if (!appId) throw new Error(`No App Store Connect app for ${BUNDLE_ID}`)

  // 1. Wait for the uploaded build to finish processing (usually a few minutes).
  let build
  for (let i = 0; i < 60; i++) {
    const found = await api(
      'GET',
      `/v1/builds?filter[app]=${appId}&filter[version]=${args.build}&filter[preReleaseVersion.version]=${args.version}`,
    )
    build = found.data[0]
    const state = build?.attributes.processingState
    console.log(`build ${args.version} (${args.build}): ${state ?? 'not listed yet'}`)
    if (state === 'VALID') break
    if (state === 'FAILED' || state === 'INVALID') throw new Error(`Build processing ${state}`)
    await sleep(60_000)
  }
  if (build?.attributes.processingState !== 'VALID')
    throw new Error('Build was not processed in time')
  if (build.attributes.usesNonExemptEncryption == null) {
    // Same answer as ITSAppUsesNonExemptEncryption would give: only exempt (standard) encryption.
    await api('PATCH', `/v1/builds/${build.id}`, {
      type: 'builds',
      id: build.id,
      attributes: { usesNonExemptEncryption: false },
    })
  }

  // 2. The App Store version: reuse one still being prepared, otherwise make it.
  const releaseType = args.release === 'manual' ? 'MANUAL' : 'AFTER_APPROVAL'
  const versions = await api(
    'GET',
    `/v1/apps/${appId}/appStoreVersions?filter[versionString]=${args.version}&filter[platform]=IOS`,
  )
  let version = versions.data[0]
  if (version) {
    const state = version.attributes.appStoreState
    if (
      !['PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED', 'REJECTED', 'METADATA_REJECTED'].includes(
        state,
      )
    ) {
      throw new Error(`App Store version ${args.version} is already ${state}`)
    }
    await api('PATCH', `/v1/appStoreVersions/${version.id}`, {
      type: 'appStoreVersions',
      id: version.id,
      attributes: { releaseType },
    })
  } else {
    version = (
      await api('POST', '/v1/appStoreVersions', {
        type: 'appStoreVersions',
        attributes: { platform: 'IOS', versionString: args.version, releaseType },
        relationships: { app: { data: { type: 'apps', id: appId } } },
      })
    ).data
  }
  console.log(`App Store version ${args.version}: ${version.id} (${releaseType})`)

  // 3. "What's New" for every language the listing has a file for.
  const locs = await api('GET', `/v1/appStoreVersions/${version.id}/appStoreVersionLocalizations`)
  for (const loc of locs.data) {
    const text = notes[loc.attributes.locale] ?? notes.ko
    await api('PATCH', `/v1/appStoreVersionLocalizations/${loc.id}`, {
      type: 'appStoreVersionLocalizations',
      id: loc.id,
      attributes: { whatsNew: text },
    })
    console.log(`What's New set for ${loc.attributes.locale}`)
  }

  // 4. Attach the build and submit.
  await api('PATCH', `/v1/appStoreVersions/${version.id}/relationships/build`, {
    type: 'builds',
    id: build.id,
  })
  const open = await api(
    'GET',
    `/v1/reviewSubmissions?filter[app]=${appId}&filter[platform]=IOS&filter[state]=READY_FOR_REVIEW`,
  )
  const submission =
    open.data[0] ??
    (
      await api('POST', '/v1/reviewSubmissions', {
        type: 'reviewSubmissions',
        attributes: { platform: 'IOS' },
        relationships: { app: { data: { type: 'apps', id: appId } } },
      })
    ).data
  await api('POST', '/v1/reviewSubmissionItems', {
    type: 'reviewSubmissionItems',
    relationships: {
      reviewSubmission: { data: { type: 'reviewSubmissions', id: submission.id } },
      appStoreVersion: { data: { type: 'appStoreVersions', id: version.id } },
    },
  })
  const sent = await api('PATCH', `/v1/reviewSubmissions/${submission.id}`, {
    type: 'reviewSubmissions',
    id: submission.id,
    attributes: { submitted: true },
  })
  console.log(`Submitted for App Store review: ${sent.data.attributes.state}`)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err)
    process.exit(1)
  })
}
