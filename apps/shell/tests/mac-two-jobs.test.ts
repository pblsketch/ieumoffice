/**
 * The two Mac packages come from two jobs (decision 0306): each packs one CPU,
 * and their update feeds are joined into the one that installed apps read.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const shell = resolve(import.meta.dirname, '..')
const root = resolve(shell, '../..')
const tool = (name: string): Promise<any> => import(join(root, 'tools', name))

/** The packaging config on a Mac whose bundled programs hold these CPUs. */
function configOf(env: Record<string, string>, held = '') {
  const module = { exports: {} as any }
  runInNewContext(readFileSync(join(shell, 'electron-builder.cjs'), 'utf8'), {
    module,
    __dirname: shell,
    process: { platform: 'darwin', arch: 'x64', env, execPath: process.execPath },
    console,
    require: (id: string) => {
      if (id === 'node:fs') return { ...require(id), existsSync: () => true }
      if (id === 'node:child_process') {
        return { ...require(id), execFileSync: (name: string) => (name === 'lipo' ? held : '') }
      }
      return require(id)
    },
  })
  return module.exports
}

describe('one Mac package a run', () => {
  it.each(['arm64', 'x64'])('GENOFFICE_MAC_ARCH=%s packs that CPU only', (arch) => {
    expect(configOf({ GENOFFICE_MAC_ARCH: arch }).mac.target).toEqual([
      { target: 'dmg', arch: [arch] },
      { target: 'zip', arch: [arch] },
    ])
  })

  it('leaves the other two ways of packing as they were', () => {
    const archs = (env: Record<string, string>) => configOf(env).mac.target[0].arch
    expect(archs({})).toEqual(['arm64'])
    expect(archs({ GENOFFICE_MAC_X64: '1' })).toEqual(['arm64', 'x64'])
  })

  it('refuses a CPU it does not know, and one together with both', () => {
    expect(() => configOf({ GENOFFICE_MAC_ARCH: 'x86_64' })).toThrow('must be arm64 or x64')
    expect(() => configOf({ GENOFFICE_MAC_ARCH: 'x64', GENOFFICE_MAC_X64: '1' })).toThrow('set one')
  })

  it('builds the programs for the CPUs of the packages', () => {
    const { macTriples } = require(join(root, 'tools/mac-cpus.cjs'))
    const [x64, arm64] = ['x86_64-apple-darwin', 'aarch64-apple-darwin']
    expect(macTriples({ GENOFFICE_MAC_ARCH: 'arm64' })).toEqual([arm64])
    expect(macTriples({ GENOFFICE_MAC_ARCH: 'x64' })).toEqual([x64])
    expect(macTriples({ GENOFFICE_MAC_X64: '1' })).toEqual([x64, arm64])
    // the npm script on its own has always built both
    expect(macTriples({})).toEqual([x64, arm64])
  })
})

describe('a program of the wrong CPU', () => {
  // the check itself, without the rest of beforePack, which needs a finished build
  const check = (env: Record<string, string>, held: string) => () => {
    const source = readFileSync(join(shell, 'electron-builder.cjs'), 'utf8')
    const body = /^function assertMacSidecars\(\) \{[\s\S]*?^\}$/m.exec(source)![0]
    const { onlyMacArch, lipoNames } = require(join(root, 'tools/mac-cpus.cjs'))
    const only = onlyMacArch(env)
    runInNewContext(`${body}\nassertMacSidecars()`, {
      MAC_XLSX_SIDECAR: 'xlsx-sidecar',
      UNIX_PARSE_SIDECAR: 'ieum-parse-sidecar',
      __dirname: shell,
      join,
      existsSync: () => true,
      execFileSync: () => held,
      macCpus: lipoNames(only ? [only] : ['arm64', 'x64']),
    })
  }

  it('stops the packaging', () => {
    expect(check({ GENOFFICE_MAC_ARCH: 'arm64' }, 'x86_64\n')).toThrow('ships for arm64')
    expect(check({ GENOFFICE_MAC_ARCH: 'x64' }, 'arm64\n')).toThrow('ships for x86_64')
    expect(check({ GENOFFICE_MAC_X64: '1' }, 'x86_64\n')).toThrow('ships for arm64 + x86_64')
  })

  it('and the right one does not', () => {
    expect(check({ GENOFFICE_MAC_ARCH: 'arm64' }, 'arm64\n')).not.toThrow()
    expect(check({ GENOFFICE_MAC_ARCH: 'x64' }, 'x86_64 arm64\n')).not.toThrow()
    expect(check({ GENOFFICE_MAC_X64: '1' }, 'x86_64 arm64\n')).not.toThrow()
  })
})

describe('Build apps of mac-build.yml', () => {
  const { scripts } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

  it('runs every build of build:all, and each sidecar once for the package', async () => {
    const { macBuildCommands } = await tool('mac-build-commands.mjs')
    const commands: string[] = macBuildCommands(scripts['build:all'])
    const inBoth = scripts['build:all']
      .split(' && ')
      .filter((c: string) => !c.includes('native:build') && !c.endsWith('@genoffice/sheets'))
    expect(commands).toEqual(expect.arrayContaining(inBoth))
    expect(commands.filter((c) => !inBoth.includes(c)).sort()).toEqual([
      'npm run build:web -w @genoffice/sheets',
      'npm run native:build:universal -w @genoffice/file-parse',
      'npm run native:build:universal -w @genoffice/sheets',
    ])
    const sheets = JSON.parse(readFileSync(join(root, 'apps/sheets/package.json'), 'utf8')).scripts
    expect(sheets.build).toBe('npm run native:build && npm run build:web')
  })

  it('stops when build:all changes under it', async () => {
    const { macBuildCommands } = await tool('mac-build-commands.mjs')
    expect(() => macBuildCommands('npm run build -w @genoffice/docs')).toThrow('no longer runs')
  })
})

/** latest-mac.yml of v0.14.4, which one run made for both CPUs. */
const RELEASED = `version: 0.14.4
files:
  - url: IeumOffice-0.14.4-mac.zip
    sha512: Z6U2GxNUW8KPPZzgyHh09Nw9A1xK91GYiIEBxDZzMrgaoH6i6yLy70dK1xua7S/UWneSIVt+y4LGsfo9wRsPNw==
    size: 406301325
  - url: IeumOffice-0.14.4-arm64-mac.zip
    sha512: 1lNKcmbysdmw+Nwgnk5p0E8jRS3oGS51ACEP+oEetuhi87zz065fl3I3jmQKr9NVWCqHietECjf6PCBbbfsczQ==
    size: 396280342
  - url: IeumOffice-0.14.4-x64.dmg
    sha512: DJ+mrIrPw/bUKMOIT4ziOi3aClaPcE/Rr0UAcHe963gw3VygJFbYOJ+DYatf2258Hf+grVUF9DrZWYp7lz7E0g==
    size: 405588912
  - url: IeumOffice-0.14.4-arm64.dmg
    sha512: JPzGBY1TMpeCJrC18mnZadLanmHQ1C7E6p/rXOp/6M+UnzBxsgWYtG+HaIA5s5Ecv4uKOIm+d3XVtpW5vqzqFQ==
    size: 395667495
path: IeumOffice-0.14.4-mac.zip
sha512: Z6U2GxNUW8KPPZzgyHh09Nw9A1xK91GYiIEBxDZzMrgaoH6i6yLy70dK1xua7S/UWneSIVt+y4LGsfo9wRsPNw==
releaseDate: '2026-12-23T04:38:09.939Z'
`

type File = { url: string; sha512: string; size: number }
const feedOf = (version: string, files: File[], date: string) =>
  `version: ${version}\nfiles:\n` +
  files.map((f) => `  - url: ${f.url}\n    sha512: ${f.sha512}\n    size: ${f.size}\n`).join('') +
  `path: ${files[0]!.url}\nsha512: ${files[0]!.sha512}\nreleaseDate: '${date}'\n`

describe('the update feed of a release', () => {
  it('comes out of two feeds as one run writes it', async () => {
    const { mergeFeeds, parseFeed } = await tool('merge-mac-feeds.mjs')
    const { files } = parseFeed(RELEASED)
    const own = (arm: boolean) => files.filter((f: File) => f.url.includes('arm64') === arm)
    const [early, late] = ['2026-12-23T04:20:00.000Z', '2026-12-23T04:38:09.939Z']
    const x64 = feedOf('0.14.4', own(false), late)
    // the order inside a feed follows which target was done first
    const arm64 = feedOf('0.14.4', own(true).reverse(), early)
    expect(mergeFeeds(x64, arm64).text).toBe(RELEASED)
    expect(() => mergeFeeds(x64, arm64.replaceAll('0.14.4', '0.14.5'))).toThrow('0.14.5')
    expect(() => mergeFeeds(x64, x64)).toThrow('the arm64 feed names')
    expect(() => mergeFeeds(x64, '<html>')).toThrow('not the update feed')
  })

  describe('with the files', () => {
    let work = ''
    const dir = (name: string) => join(work, name)
    const write = (arch: 'x64' | 'arm64', change: (files: File[]) => void = () => {}) => {
      const tag = arch === 'arm64' ? 'arm64-' : ''
      const names = [`IeumOffice-1.0.0-${tag}mac.zip`, `IeumOffice-1.0.0-${arch}.dmg`]
      mkdirSync(dir(arch), { recursive: true })
      const files = names.map((url) => {
        const bytes = Buffer.from(`the bytes of ${url}`)
        writeFileSync(join(dir(arch), url), bytes)
        writeFileSync(join(dir(arch), `${url}.blockmap`), 'map')
        const sha512 = createHash('sha512').update(bytes).digest('base64')
        return { url, sha512, size: bytes.length }
      })
      change(files)
      const feed = feedOf('1.0.0', files, '2027-01-01T00:00:00.000Z')
      writeFileSync(join(dir(arch), 'latest-mac.yml'), feed)
    }
    const merge = async () =>
      (await tool('merge-mac-feeds.mjs')).mergeFolders(dir('x64'), dir('arm64'), dir('out'))

    beforeEach(() => {
      work = mkdtempSync(join(tmpdir(), 'mac-feeds-'))
    })
    afterEach(() => rmSync(work, { recursive: true, force: true }))

    it('puts both packages in one folder', async () => {
      write('x64')
      // the ticket is stapled to a dmg after its checksum went into the feed
      write('arm64', (files) => (files[1]!.sha512 = 'before-the-ticket=='))
      await merge()
      const feed = readFileSync(join(dir('out'), 'latest-mac.yml'), 'utf8')
      const urls = [...feed.matchAll(/- url: (.+)/g)].map(([, url]) => url!)
      expect(urls).toEqual([
        'IeumOffice-1.0.0-mac.zip',
        'IeumOffice-1.0.0-arm64-mac.zip',
        'IeumOffice-1.0.0-x64.dmg',
        'IeumOffice-1.0.0-arm64.dmg',
      ])
      for (const url of urls) {
        expect(existsSync(join(dir('out'), url))).toBe(true)
        expect(existsSync(join(dir('out'), `${url}.blockmap`))).toBe(true)
      }
    })

    it('stops on a zip that is not the one of the feed, or a file from elsewhere', async () => {
      write('x64')
      write('arm64', (files) => (files[0]!.sha512 = 'another=='))
      await expect(merge()).rejects.toThrow('is not the file its feed describes')
      write('arm64')
      writeFileSync(join(dir('arm64'), 'IeumOffice-0.9.9-arm64.dmg'), 'old')
      await expect(merge()).rejects.toThrow('also holds IeumOffice-0.9.9-arm64.dmg')
    })
  })
})

describe('a restored Rust cache', () => {
  it('keeps published crates and nothing of ours', async () => {
    const { ownCrates, dropOwnCrates } = await tool('drop-own-crates.mjs')
    const lock = readFileSync(join(root, 'apps/mobile/src-tauri/Cargo.lock'), 'utf8')
    const own: string[] = ownCrates(lock)
    expect(own).toEqual(expect.arrayContaining(['ieumoffice-mobile', 'hwp5-wasm', 'scan-engine']))
    expect(own).not.toContain('serde')
    const target = mkdtempSync(join(tmpdir(), 'own-crates-'))
    try {
      const hash = '0123456789abcdef'
      const at = (kind: string, name: string) =>
        join(target, 'aarch64-apple-ios/release', kind, `${name}-${hash}`)
      for (const name of ['hwp5-wasm', 'serde', 'hwp5-wasm-of-others']) {
        for (const kind of ['.fingerprint', 'build']) mkdirSync(at(kind, name), { recursive: true })
      }
      expect(dropOwnCrates(target, own)).toHaveLength(2)
      expect(existsSync(at('.fingerprint', 'hwp5-wasm'))).toBe(false)
      expect(existsSync(at('.fingerprint', 'serde'))).toBe(true)
      expect(existsSync(at('build', 'hwp5-wasm-of-others'))).toBe(true)
      expect(dropOwnCrates(join(target, 'missing'), own)).toEqual([])
    } finally {
      rmSync(target, { recursive: true, force: true })
    }
  })
})
