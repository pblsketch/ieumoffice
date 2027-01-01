#!/usr/bin/env node
/**
 * Prints what `Build apps` of mac-build.yml runs, NUL-separated for `xargs -0`:
 * the builds of `build:all`, which run in any order and side by side (ci.yml
 * does the same), but with the bundled programs built once, for the CPU of the
 * package (GENOFFICE_MAC_ARCH), instead of for this computer first.
 * The longest come first, so that none of them is left to run alone at the end.
 */
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const SHEETS = 'npm run build -w @genoffice/sheets'
const PARSE = 'npm run native:build -w @genoffice/file-parse'

/** @param {string} buildAll the script `build:all` of the root package.json */
export function macBuildCommands(buildAll) {
  const all = buildAll.split(' && ')
  for (const known of [SHEETS, PARSE]) {
    if (!all.includes(known)) throw new Error(`build:all no longer runs "${known}"`)
  }
  const apps = all
    .filter((command) => command !== PARSE)
    .map((command) => (command === SHEETS ? 'npm run build:web -w @genoffice/sheets' : command))
  // the shell, the longest of the apps, is the last one of build:all
  return [
    'npm run native:build:universal -w @genoffice/sheets',
    ...apps.reverse(),
    'npm run native:build:universal -w @genoffice/file-parse',
  ]
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { scripts } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  process.stdout.write(macBuildCommands(scripts['build:all']).join('\0'))
}
