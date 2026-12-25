#!/usr/bin/env -S npx tsx
/**
 * Writes the parity decks to a folder so PowerPoint can open them (see README.md).
 * Usage: npx tsx tools/slides-parity/write-decks.mts <folder>
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  buildDeck,
  DECKS,
  fingerprint,
  FONT_FILES,
} from '../../packages/pptx-render/tests/ppt-parity/decks'

const out = resolve(process.argv[2] ?? '')
if (!process.argv[2]) throw new Error('usage: write-decks.mts <folder>')
mkdirSync(out, { recursive: true })
for (const deck of DECKS) writeFileSync(join(out, `${deck.id}.pptx`), await buildDeck(deck))
writeFileSync(
  join(out, 'manifest.json'),
  JSON.stringify(
    {
      decks: DECKS.map((d) => ({ id: d.id, fingerprint: fingerprint(d) })),
      fonts: Object.fromEntries(
        Object.entries(FONT_FILES).map(([family, f]) => [
          family,
          [resolve(f.regular), resolve(f.bold)],
        ]),
      ),
    },
    null,
    1,
  ),
)
console.log(`${DECKS.length} decks -> ${out}`)
