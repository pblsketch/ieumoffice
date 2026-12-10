import { JSDOM } from 'jsdom'
import { afterEach, describe, expect, it } from 'vitest'
import rawInspector from '../src/renderer/preview/inspector.js?raw'

const inspectorSource = rawInspector.replace('__GX_VERSION__', '1')

const PAPER_HTML = `<!doctype html>
<html>
<head>
<style>
.pb { break-before: page; }
</style>
</head>
<body>
<section id="one" data-gx-sid="1"><h1>First</h1></section>
<section id="two" class="pb" data-gx-sid="2"><h2>Second</h2></section>
<section id="three" class="pb" data-gx-sid="3"><h2>Third</h2></section>
</body>
</html>`

const openDoms: JSDOM[] = []
afterEach(() => {
  while (openDoms.length) openDoms.pop()?.window.close()
})

describe('inspector paper breakRules', () => {
  it('detects stylesheet break-before rules even when CSSStyleRule exposes empty cssRules (Chromium 112+ CSS Nesting)', () => {
    const dom = new JSDOM(PAPER_HTML, { runScripts: 'dangerously', url: 'http://localhost/' })
    openDoms.push(dom)
    const win = dom.window as unknown as Window & typeof globalThis

    // Stub ResizeObserver and requestAnimationFrame for JSDOM
    ;(win as unknown as Record<string, unknown>).ResizeObserver = class {
      observe() {}
      disconnect() {}
    }
    ;(win as unknown as Record<string, unknown>).requestAnimationFrame = (cb: () => void) => {
      cb()
      return 1
    }
    ;(win as unknown as Record<string, unknown>).cancelAnimationFrame = () => {}

    // Simulate Chromium 112+ CSS Nesting where every CSSStyleRule has a truthy cssRules list (length 0)
    const sheet = win.document.styleSheets[0]
    expect(sheet).toBeDefined()
    for (const rule of Array.from(sheet!.cssRules)) {
      Object.defineProperty(rule, 'cssRules', { value: [], configurable: true })
    }

    // JSDOM getComputedStyle does not always populate breakBefore from stylesheets; provide it for .pb elements
    const origGetComputedStyle = win.getComputedStyle.bind(win)
    win.getComputedStyle = ((el: Element, pseudo?: string | null) => {
      const style = origGetComputedStyle(el, pseudo)
      if (el.classList?.contains('pb')) {
        return new Proxy(style, {
          get(target, prop) {
            if (prop === 'breakBefore') return 'page'
            const value = Reflect.get(target, prop)
            return typeof value === 'function' ? value.bind(target) : value
          },
        })
      }
      return style
    }) as typeof win.getComputedStyle

    win.eval(inspectorSource)

    // Enable paper layout via gx:setPaged message
    win.dispatchEvent(
      new win.MessageEvent('message', {
        data: {
          type: 'gx:setPaged',
          paper: {
            width: 680,
            height: 1009,
            marginTop: 57,
            marginBottom: 57,
            gap: 24,
            desk: '#e5e5e5',
            ink: '#666666',
          },
        },
      }),
    )

    const css = Array.from(win.document.querySelectorAll('style[data-gx-inspector]'))
      .map((s) => s.textContent ?? '')
      .join('\n')
    expect(css).toContain('[data-gx-sid="2"] { break-before: column !important; }')
    expect(css).toContain('[data-gx-sid="3"] { break-before: column !important; }')
  })
})
