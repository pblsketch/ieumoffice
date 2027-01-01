#!/usr/bin/env node
/**
 * After a Rust cache is restored: takes everything of this repository's own
 * crates out of it, so that cargo compiles them from the checkout and only
 * published crates are reused. Swatinem/rust-cache leaves out the crates below
 * a workspace, but keeps those beside it (packages/hwp5-wasm for the mobile
 * app), and a signed app must hold nothing of ours from an earlier commit.
 *
 *   node tools/drop-own-crates.mjs <crate folder>[=<target folder>] ...
 *
 * The crates are those that Cargo.lock names without a source.
 */
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** @param {string} lock the text of a Cargo.lock */
export function ownCrates(lock) {
  return lock
    .replaceAll('\r\n', '\n')
    .split('[[package]]\n')
    .slice(1)
    .filter((block) => !/^source = /m.test(block))
    .map((block) => /^name = "([^"]+)"$/m.exec(block)[1])
}

/** Without its fingerprint cargo compiles a crate again, whatever else is there. */
export function dropOwnCrates(target, names) {
  const dropped = []
  const visit = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const path = join(dir, entry.name)
      if (entry.name !== '.fingerprint' && entry.name !== 'build') {
        // <target>/<triple>/<profile> is as deep as they lie
        if (entry.name !== 'deps') visit(path)
        continue
      }
      for (const made of readdirSync(path)) {
        if (!names.includes(made.replace(/-[0-9a-f]{16}$/, ''))) continue
        rmSync(join(path, made), { recursive: true, force: true })
        dropped.push(join(path, made))
      }
    }
  }
  if (existsSync(target)) visit(target)
  return dropped
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  for (const pair of process.argv.slice(2)) {
    const [crate, target = join(crate, 'target')] = pair.split('=')
    const names = ownCrates(readFileSync(join(crate, 'Cargo.lock'), 'utf8'))
    const state = existsSync(target) ? 'restored' : 'no cache'
    const dropped = dropOwnCrates(target, names)
    console.log(`${crate}: ${state}; dropped ${dropped.length} of ${names.join(', ')}`)
  }
}
