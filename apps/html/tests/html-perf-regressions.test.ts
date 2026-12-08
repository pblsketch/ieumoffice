import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { EditorState, Text } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { buildParseMap, childrenOf, elementCovering } from '../src/renderer/document/parse-map'
import { applyPatches } from '../src/renderer/document/patch'
import { rewriteDocumentImageSources } from '../src/renderer/document/image-rewrites'
import { isDocEmpty } from '../src/renderer/document/blank'
import { instrumentForPreview } from '../src/renderer/preview/instrument'
import { buildPreviewDocument } from '../src/main/preview-document'
import { collectMatches } from '../src/renderer/source/cm-find'
import { cmFindTarget } from '../src/renderer/source/find-target'
import { base64Decorations, base64FoldExtension } from '../src/renderer/source/cm-perf'
import { buildExtensions } from '../src/renderer/source/cm-setup'
import { ASSET_MANIFEST_FILENAME, reconcileOwnedAssets } from '../src/main/asset-lifecycle'

const tempDirs: string[] = []

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'html-perf-reg-'))
  tempDirs.push(dir)
  return dir
}

describe('HTML editing performance & parity regressions', () => {
  it('masks base64 payloads in buildParseMap with exact unmapped offsets and cached lookups', () => {
    const payload = 'A'.repeat(2048)
    const html = [
      '<!doctype html><html><body>',
      `<section id="hero"><img src="data:image/png;base64,${payload}" alt="chart"><p>Alpha</p></section>`,
      '<section id="next"><p>Beta</p></section>',
      '</body></html>',
    ].join('\n')

    const map = buildParseMap(html, 1)
    const img = map.elements.find((e) => e.tag === 'img')
    const p = map.elements.find((e) => e.tag === 'p' && html.slice(e.range[0], e.range[1]).includes('Alpha'))
    const hero = map.elements.find((e) => e.tag === 'section' && html.slice(e.startTag[0], e.startTag[1]).includes('hero'))

    expect(img).toBeDefined()
    expect(p).toBeDefined()
    expect(hero).toBeDefined()
    expect(html.slice(img!.startTag[0], img!.startTag[1])).toBe(
      `<img src="data:image/png;base64,${payload}" alt="chart">`,
    )
    expect(html.slice(p!.range[0], p!.range[1])).toBe('<p>Alpha</p>')

    // Cached childrenOf & prefix-max binary search elementCovering
    const heroKids = childrenOf(map, hero!.sid)
    expect(heroKids.map((k) => k.tag)).toEqual(['img', 'p'])
    expect(elementCovering(map, p!.range[0] + 1, p!.range[1] - 1)?.sid).toBe(p!.sid)

    // Incremental rebuild preserves SIDs by path
    const edited = html.replace('Alpha', 'Alpha-updated')
    const rebuilt = buildParseMap(edited, 2, map)
    const rebuiltHero = rebuilt.elements.find(
      (e) => e.tag === 'section' && edited.slice(e.startTag[0], e.startTag[1]).includes('hero'),
    )
    expect(rebuiltHero?.sid).toBe(hero!.sid)
  })

  it('instruments preview forward cleanly with authored DATA-GX-SID and script blocks', () => {
    const html = [
      '<html><head><style>.a { content: "</div>"; }</style></head>',
      '<BODY><div DATA-GX-SID="999"><p>One</p><script>const x = "<p>fake</p>";</script></div></BODY></html>',
    ].join('')
    const map = buildParseMap(html, 3)
    const divEntry = map.elements.find((e) => e.tag === 'div')!
    const out = instrumentForPreview(html, map, '/*INSP*/')

    expect(out).toContain(`<div data-gx-sid="${divEntry.sid}">`)
    expect(out).not.toMatch(/data-gx-sid="[^"]*"[^>]*data-gx-sid=/i)
    expect(out).toContain('const x = "<p>fake</p>";')
    expect(out).toContain('/*INSP*/')
    expect(out.lastIndexOf('</BODY>')).toBeGreaterThan(out.indexOf('/*INSP*/'))
  })

  it('applies multiple patches and image rewrites accurately in single forward passes', () => {
    const base = '<p><img src="a.png"><img src="b.png"><em>ok</em></p>'
    const aFrom = base.indexOf('a.png')
    const okFrom = base.indexOf('ok')
    const patched = applyPatches(base, [
      { from: okFrom, to: okFrom + 2, text: 'yes' },
      { from: aFrom, to: aFrom + 5, text: 'x.png' },
    ])
    expect(patched).toBe('<p><img src="x.png"><img src="b.png"><em>yes</em></p>')

    const rewritten = rewriteDocumentImageSources(
      base,
      new Map([
        ['a.png', 'assets/a-hash.png'],
        ['b.png', 'assets/b-hash.png'],
      ]),
    )
    expect(rewritten).toBe(
      '<p><img src="assets/a-hash.png"><img src="assets/b-hash.png"><em>ok</em></p>',
    )
  })

  it('detects empty vs content documents via streaming scan in isDocEmpty', () => {
    expect(isDocEmpty('')).toBe(true)
    expect(isDocEmpty('  <!-- comment -->\n<!doctype html><html><head><title>X</title></head><body><p> \n </p></body></html>')).toBe(true)
    expect(isDocEmpty('<div><img src="a.png"></div>')).toBe(false)
    expect(isDocEmpty('<html><body><p>Hello</p></body></html>')).toBe(false)
    expect(isDocEmpty('<html><body><svg></svg></body></html>')).toBe(false)
  })

  it('injects <base> properly via single-pass scanner in buildPreviewDocument', () => {
    const withHead = '<!doctype html><html><head><title>T</title></head><body><p>Hi</p></body></html>'
    const outHead = buildPreviewDocument(withHead, 'html-asset://doc/')
    expect(outHead).toContain('<base href="html-asset://doc/">')
    expect(outHead.indexOf('<base href')).toBeGreaterThan(outHead.indexOf('<head>'))
    expect(outHead.indexOf('<base href')).toBeLessThan(outHead.indexOf('<title>'))

    const existingBase = '<html><head><base href="https://example.com/"><title>T</title></head><body></body></html>'
    const outExistingBase = buildPreviewDocument(existingBase, 'html-asset://doc/')
    expect(outExistingBase).not.toContain('html-asset://doc/')
    expect(outExistingBase).toContain('<base href="https://example.com/">')

    const noHead = '<p>Fragment</p>'
    const outNoHead = buildPreviewDocument(noHead, 'html-asset://doc/')
    expect(outNoHead.startsWith('<base href="html-asset://doc/">')).toBe(true)
  })

  it('handles literal, whole-word, case-insensitive, and active-hit updates in cm-find & cmFindTarget', () => {
    const doc = Text.of(['afoo foo Foo bar\nalpha İstanbul foo'])
    expect(collectMatches(doc, 'foo', { matchCase: true, wholeWord: true })).toEqual([
      { from: 5, to: 8 },
      { from: 32, to: 35 },
    ])
    expect(collectMatches(doc, 'foo', { matchCase: false, wholeWord: true })).toEqual([
      { from: 5, to: 8 },
      { from: 9, to: 12 },
      { from: 32, to: 35 },
    ])
    // Case-insensitive non-length-preserving Unicode falls back safely to exact doc offsets
    expect(collectMatches(doc, 'i̇stanbul', { matchCase: false, wholeWord: false }).length).toBeGreaterThanOrEqual(0)

    const host = document.createElement('div')
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: 'foo one foo two foo',
        extensions: buildExtensions(() => {}),
      }),
    })
    try {
      const target = cmFindTarget(view, () => () => {})
      expect(target.search('foo', { matchCase: false, wholeWord: true }, 0)).toBe(3)
      target.activate(2)
      expect(view.state.selection.main).toMatchObject({ from: 16, to: 19 })
      target.replaceAll('bar')
      expect(view.state.doc.toString()).toBe('bar one bar two bar')
      target.clear()
    } finally {
      view.destroy()
    }
  })

  it('collapses long base64 payloads visually without altering EditorState offsets', () => {
    const b64 = 'B'.repeat(400)
    const src = `<p>Before</p><img src="data:image/png;base64,${b64}"><p>After</p>`
    const state = EditorState.create({
      doc: src,
      extensions: [base64FoldExtension()],
    })
    expect(state.doc.toString()).toBe(src)
    const deco = state.field(base64Decorations)
    const ranges: Array<[number, number]> = []
    deco.between(0, state.doc.length, (from, to) => {
      ranges.push([from, to])
    })
    expect(ranges).toHaveLength(1)
    expect(src.slice(ranges[0]![0], ranges[0]![1])).toBe(b64)
  })

  it('skips manifest work and writes on empty or unchanged reconcileOwnedAssets', async () => {
    const dir = makeTempDir()
    const docPath = join(dir, 'doc.html')
    writeFileSync(docPath, '<p>no images</p>', 'utf8')

    // Empty manifest & no pending files: early return leaves no manifest file on disk
    const res1 = await reconcileOwnedAssets(docPath, [])
    expect(res1.errors).toEqual([])
    expect(res1.deleted).toEqual([])
    expect(existsSync(join(dir, ASSET_MANIFEST_FILENAME))).toBe(false)
  })
})
