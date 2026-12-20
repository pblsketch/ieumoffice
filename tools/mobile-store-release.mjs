#!/usr/bin/env node
// Starts a mobile store release from main in one go:
//   - Android: GitHub Actions "Mobile Build" with publish_play=true. The signed AAB goes to the
//     chosen Play track and is sent for review (released when approved).
//   - iOS: Codemagic "ios-testflight" with UPLOAD_TESTFLIGHT=true and SUBMIT_APP_STORE=true.
//     The build goes to TestFlight and the App Store version is submitted for review.
// Both read the version from apps/mobile/src-tauri and the notes from apps/mobile/store/whatsnew
// on main, so merge the version bump first. Steps: docs/mobile-store-release.md.
//
// Usage: node tools/mobile-store-release.mjs [--android-only | --ios-only] [--track alpha]
//                                            [--ios-release after-approval|manual] [--yes]
// Needs: gh signed in to the repository; CODEMAGIC_API_TOKEN (or --codemagic-token-file <path>).
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'

const REPO = 'pblsketch/ieumoffice'
const CODEMAGIC_APP_ID = '6b10ca83301ce6206029d4e9'
const CODEMAGIC_WORKFLOW = 'ios-testflight'

function parseArgs(argv) {
  const out = { android: true, ios: true, track: 'alpha', iosRelease: 'after-approval', yes: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--android-only') out.ios = false
    else if (a === '--ios-only') out.android = false
    else if (a === '--track') out.track = argv[++i]
    else if (a === '--ios-release') out.iosRelease = argv[++i]
    else if (a === '--codemagic-token-file') out.tokenFile = argv[++i]
    else if (a === '--yes') out.yes = true
    else throw new Error(`Unknown option ${a}`)
  }
  if (!out.android && !out.ios)
    throw new Error('--android-only and --ios-only together leave nothing to do')
  if (!['internal', 'alpha', 'beta', 'production'].includes(out.track)) {
    throw new Error('--track must be internal, alpha, beta or production')
  }
  if (!['after-approval', 'manual'].includes(out.iosRelease)) {
    throw new Error('--ios-release must be after-approval or manual')
  }
  return out
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const showMain = (path) => git('show', `origin/main:${path}`)

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  git('fetch', '--quiet', 'origin', 'main')
  const version = JSON.parse(showMain('apps/mobile/src-tauri/tauri.conf.json')).version
  let iosVersion = version
  try {
    iosVersion =
      JSON.parse(showMain('apps/mobile/src-tauri/tauri.ios.conf.json')).version ?? version
  } catch {
    // no iOS override: same version
  }
  const notes = showMain('apps/mobile/store/whatsnew/whatsnew-ko-KR')
  console.log(`main ${git('rev-parse', '--short', 'origin/main')}`)
  if (opts.android) console.log(`Android ${version} → Play track "${opts.track}", sent for review`)
  if (opts.ios)
    console.log(`iOS ${iosVersion} → TestFlight, then App Store review (${opts.iosRelease})`)
  if (opts.android && opts.ios && version !== iosVersion) {
    console.log(`Note: Android and iOS versions differ (${version} / ${iosVersion})`)
  }
  console.log(`\nRelease notes (ko-KR):\n${notes}\n`)

  if (!opts.yes) {
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    const answer = await rl.question('Start these store releases? (y/N) ')
    rl.close()
    if (answer.trim().toLowerCase() !== 'y') {
      console.log('Nothing started.')
      return
    }
  }

  if (opts.android) {
    execFileSync(
      'gh',
      [
        'workflow',
        'run',
        'mobile-build.yml',
        '--repo',
        REPO,
        '--ref',
        'main',
        '-f',
        'publish_play=true',
        '-f',
        `play_track=${opts.track}`,
        '-f',
        'release_status=completed',
      ],
      { stdio: 'inherit' },
    )
    console.log('Android: Mobile Build started (gh run list --workflow mobile-build.yml)')
  }

  if (opts.ios) {
    const token = (
      opts.tokenFile
        ? readFileSync(opts.tokenFile, 'utf8')
        : (process.env.CODEMAGIC_API_TOKEN ?? '')
    ).trim()
    if (!token) throw new Error('Set CODEMAGIC_API_TOKEN or pass --codemagic-token-file')
    const res = await fetch('https://api.codemagic.io/builds', {
      method: 'POST',
      headers: { 'x-auth-token': token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        appId: CODEMAGIC_APP_ID,
        workflowId: CODEMAGIC_WORKFLOW,
        branch: 'main',
        environment: {
          variables: {
            UPLOAD_TESTFLIGHT: 'true',
            SUBMIT_APP_STORE: 'true',
            APP_STORE_RELEASE: opts.iosRelease,
          },
        },
      }),
    })
    if (!res.ok) throw new Error(`Codemagic refused the build: ${res.status} ${await res.text()}`)
    const { buildId } = await res.json()
    console.log(
      `iOS: Codemagic build ${buildId} (https://codemagic.io/app/${CODEMAGIC_APP_ID}/build/${buildId})`,
    )
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
