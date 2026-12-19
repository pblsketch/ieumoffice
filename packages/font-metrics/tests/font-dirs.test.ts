import { describe, expect, it } from 'vitest'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import {
  fontDirs,
  parseFontconfigDirs,
  parseWindowsRegistryFonts,
  systemFontFiles,
  xdgUserFontDir,
} from '../src/sfnt'

const linux = process.platform === 'linux'

describe('xdgUserFontDir', () => {
  it('prefers XDG_DATA_HOME and appends fonts', () => {
    expect(xdgUserFontDir('/tmp/xdg-data')).toBe(join('/tmp/xdg-data', 'fonts'))
  })

  it('falls back to ~/.local/share when XDG_DATA_HOME is unset or empty', () => {
    const fallback = join(homedir(), '.local', 'share', 'fonts')
    expect(xdgUserFontDir('')).toBe(fallback)
    expect(xdgUserFontDir(undefined)).toBe(
      process.env.XDG_DATA_HOME ? join(process.env.XDG_DATA_HOME, 'fonts') : fallback,
    )
  })
})

describe('fontDirs', () => {
  it('scans the per-user XDG font dir on Linux', () => {
    if (!linux) return
    // Regression: dropping this dir left families installed "for the current user" (KDE/
    // GNOME installers, manual copies) unknown to metrics while fontconfig still drew them,
    // so layout fell back to heuristic advances and CJK glyphs overlapped their neighbours.
    const dirs = fontDirs()
    expect(dirs).toContain(xdgUserFontDir())
    // legacy per-user dir stays as well, system dirs come first so bundled same-name faces win
    expect(dirs).toContain(join(homedir(), '.fonts'))
    expect(dirs.indexOf('/usr/share/fonts')).toBeLessThan(dirs.indexOf(xdgUserFontDir()))
  })
})

describe('parseWindowsRegistryFonts', () => {
  const output = [
    '',
    'HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts',
    '    Malgun Gothic (TrueType)    REG_SZ    malgun.ttf',
    '    Batang & Gungsuh (TrueType)    REG_SZ    batang.ttc',
    '    Hancom Batang (TrueType)    REG_SZ    C:\\Program Files\\Hnc\\Shared\\TTF\\HBATANG.TTF',
    '    Network Font (TrueType)    REG_EXPAND_SZ    \\\\server\\fonts\\net.otf',
    '    Duplicate (TrueType)    REG_SZ    MALGUN.TTF',
    '    Not A Font    REG_SZ    readme.txt',
    '    Binary Value    REG_BINARY    0102',
    '',
  ].join('\r\n')

  it('resolves bare file names under the fonts folder and keeps absolute paths', () => {
    expect(parseWindowsRegistryFonts(output, 'C:\\Windows\\Fonts')).toEqual([
      'C:\\Windows\\Fonts\\malgun.ttf',
      'C:\\Windows\\Fonts\\batang.ttc',
      'C:\\Program Files\\Hnc\\Shared\\TTF\\HBATANG.TTF',
      '\\\\server\\fonts\\net.otf',
    ])
  })
})

describe('parseFontconfigDirs', () => {
  const xml = `<?xml version="1.0"?>
<fontconfig>
  <!-- <dir>/commented/out</dir> -->
  <dir>/opt/fonts</dir>
  <dir prefix="xdg">fonts-extra</dir>
  <dir>~/my-fonts</dir>
  <dir prefix="cwd">relative</dir>
  <dir>relative-without-prefix</dir>
</fontconfig>`

  it('lists absolute, xdg and home directories and skips comments and relative ones', () => {
    expect(parseFontconfigDirs(xml, '/home/u', '/data')).toEqual([
      '/opt/fonts',
      join('/data', 'fonts-extra'),
      join('/home/u', 'my-fonts'),
    ])
    expect(parseFontconfigDirs(xml, '/home/u', '')[1]).toBe(
      join('/home/u', '.local', 'share', 'fonts-extra'),
    )
  })
})

describe('systemFontFiles depth', () => {
  it('finds fonts nested deeper than two folders and survives a symlink loop', () => {
    if (!linux) return
    const root = mkdtempSync(join(tmpdir(), 'ieum-font-depth-'))
    const prev = process.env.XDG_DATA_HOME
    try {
      const deep = join(root, 'fonts', 'vendor', 'family', 'static', 'ttf')
      mkdirSync(deep, { recursive: true })
      writeFileSync(join(deep, 'Deep.ttf'), 'x')
      symlinkSync(join(root, 'fonts'), join(root, 'fonts', 'vendor', 'loop'))
      process.env.XDG_DATA_HOME = root
      const files = [...systemFontFiles()]
      expect(files.filter((f) => f.endsWith('Deep.ttf'))).toEqual([join(deep, 'Deep.ttf')])
    } finally {
      if (prev === undefined) delete process.env.XDG_DATA_HOME
      else process.env.XDG_DATA_HOME = prev
      rmSync(root, { recursive: true, force: true })
    }
  })
})
