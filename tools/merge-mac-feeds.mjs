#!/usr/bin/env node
/**
 * Joins what the two jobs of mac-build.yml made into the files of one release
 * (decision 0306): the dmgs, zips and blockmaps of both, and one update feed
 * that names both zips, as electron-builder writes it when it packs both CPUs
 * in one run. An installed app picks its own zip out of that feed (decision
 * 0097), so a feed with one of them would leave the other Macs without updates.
 *
 *   node tools/merge-mac-feeds.mjs <x64 folder> <arm64 folder> <out folder>
 *
 * Stops on a missing, foreign or changed file. The checksum of a dmg is not
 * compared: the feed is written before the dmg gets its notarization ticket.
 */
import { createHash } from 'node:crypto'
import { copyFileSync, createReadStream, mkdirSync, readdirSync } from 'node:fs'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** @param {string} text a feed of electron-builder; any other shape is refused */
export function parseFeed(text) {
  const shape =
    /^version: (\S+)\nfiles:\n((?: {2}- url: .+\n(?: {4}\w+: .+\n)+)+)path: (.+)\nsha512: (\S+)\nreleaseDate: '([^']+)'\n?$/
  const found = shape.exec(text.replaceAll('\r\n', '\n'))
  if (!found) throw new Error(`not the update feed that electron-builder writes:\n${text}`)
  const [, version, list, path, sha512, releaseDate] = found
  const files = list.split(/^(?= {2}- url: )/m).map((lines) => {
    const value = (key) => new RegExp(`^ {2}(?:- |  )${key}: (.+)$`, 'm').exec(lines)?.[1]
    return { lines, url: value('url'), sha512: value('sha512'), size: Number(value('size')) }
  })
  return { version, files, path, sha512, releaseDate }
}

/** The names one package has to bring, the zip first. */
export const filesOf = (version, arch) =>
  arch === 'x64'
    ? [`IeumOffice-${version}-mac.zip`, `IeumOffice-${version}-x64.dmg`]
    : [`IeumOffice-${version}-arm64-mac.zip`, `IeumOffice-${version}-arm64.dmg`]

/** One feed out of two, in the order of a run that packs both: zips, then dmgs, x64 first. */
export function mergeFeeds(x64Text, arm64Text) {
  const feeds = { x64: parseFeed(x64Text), arm64: parseFeed(arm64Text) }
  const { version } = feeds.x64
  if (feeds.arm64.version !== version) {
    throw new Error(`the x64 package is ${version}, the arm64 one ${feeds.arm64.version}`)
  }
  const [x64, arm64] = ['x64', 'arm64'].map((arch) => {
    const { files } = feeds[arch]
    const wanted = filesOf(version, arch)
    const named = files.map((file) => file.url)
    if (named.length !== wanted.length || !wanted.every((name) => named.includes(name))) {
      throw new Error(`the ${arch} feed names ${named.join(', ')}, not ${wanted.join(', ')}`)
    }
    return wanted.map((name) => files.find((file) => file.url === name))
  })
  const files = [x64[0], arm64[0], x64[1], arm64[1]]
  const releaseDate = [feeds.x64.releaseDate, feeds.arm64.releaseDate].sort()[1]
  const text =
    `version: ${version}\nfiles:\n${files.map((file) => file.lines).join('')}` +
    `path: ${files[0].url}\nsha512: ${files[0].sha512}\nreleaseDate: '${releaseDate}'\n`
  return { version, files, text }
}

async function sha512Of(file) {
  const hash = createHash('sha512')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('base64')
}

export async function mergeFolders(x64Dir, arm64Dir, outDir) {
  const names = [x64Dir, arm64Dir].map((dir) => {
    const feeds = readdirSync(dir).filter((name) => name.endsWith('-mac.yml'))
    if (feeds.length !== 1) throw new Error(`${dir} holds ${feeds.length} update feeds, not one`)
    return feeds[0]
  })
  if (names[0] !== names[1]) throw new Error(`two channels: ${names.join(' and ')}`)
  const { version, files, text } = mergeFeeds(
    readFileSync(join(x64Dir, names[0]), 'utf8'),
    readFileSync(join(arm64Dir, names[1]), 'utf8'),
  )
  mkdirSync(outDir, { recursive: true })
  for (const [arch, dir] of [
    ['x64', x64Dir],
    ['arm64', arm64Dir],
  ]) {
    const own = filesOf(version, arch)
    const allowed = [names[0], ...own, ...own.map((name) => `${name}.blockmap`)]
    const foreign = readdirSync(dir).filter((name) => !allowed.includes(name))
    if (foreign.length > 0) throw new Error(`${dir} also holds ${foreign.join(', ')}`)
    const zip = files.find((file) => file.url === own[0])
    const path = join(dir, own[0])
    if (statSync(path).size !== zip.size || (await sha512Of(path)) !== zip.sha512) {
      throw new Error(`${own[0]} is not the file its feed describes`)
    }
    for (const name of readdirSync(dir)) {
      if (name !== names[0]) copyFileSync(join(dir, name), join(outDir, name))
    }
    for (const name of own) statSync(join(outDir, name))
  }
  writeFileSync(join(outDir, names[0]), text)
  return text
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [x64Dir, arm64Dir, outDir] = process.argv.slice(2)
  if (!outDir) throw new Error('usage: merge-mac-feeds.mjs <x64 folder> <arm64 folder> <out>')
  console.log(await mergeFolders(x64Dir, arm64Dir, outDir))
}
