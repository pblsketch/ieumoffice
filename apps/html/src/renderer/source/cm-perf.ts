import {
  Compartment,
  RangeSetBuilder,
  StateField,
  type Extension,
  type Text,
} from '@codemirror/state'
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view'
import {
  HighlightStyle,
  bracketMatching,
  foldGutter,
  indentOnInput,
  syntaxHighlighting,
} from '@codemirror/language'
import { highlightSelectionMatches } from '@codemirror/search'
import { html } from '@codemirror/lang-html'

export const CM_LARGE_DOC_BYTES = 300_000

const BASE64_MARKER = ';base64,'
const MIN_BASE64_LINE_LEN = 280
const MIN_BASE64_PAYLOAD_LEN = 256
const MAX_LITE_HIGHLIGHT_LINE_LEN = 4096

function isBase64Code(code: number): boolean {
  return (
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    (code >= 48 && code <= 57) ||
    code === 43 ||
    code === 47 ||
    code === 61
  )
}

function formatByteSize(charCount: number): string {
  const approxBytes = Math.round((charCount * 3) / 4)
  if (approxBytes >= 1024 * 1024) return `${(approxBytes / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(approxBytes / 1024))} KB`
}

class Base64Widget extends WidgetType {
  constructor(readonly len: number) {
    super()
  }

  eq(other: Base64Widget): boolean {
    return other.len === this.len
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span')
    span.className = 'cm-base64-badge'
    const label = formatByteSize(this.len)
    span.title = `Base64 payload (~${label})`
    span.textContent = `[base64 · ${label}]`
    return span
  }

  ignoreEvent(): boolean {
    return false
  }
}

function buildBase64Decorations(doc: Text): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>()
  let offset = 0
  const iter = doc.iterLines()
  while (!iter.next().done) {
    const line = iter.value
    if (line.length >= MIN_BASE64_LINE_LEN) {
      let searchAt = 0
      while (searchAt < line.length) {
        const idx = line.indexOf(BASE64_MARKER, searchAt)
        if (idx === -1) break
        const start = idx + BASE64_MARKER.length
        let end = start
        while (end < line.length && isBase64Code(line.charCodeAt(end))) {
          end++
        }
        const len = end - start
        if (len >= MIN_BASE64_PAYLOAD_LEN) {
          builder.add(
            offset + start,
            offset + end,
            Decoration.replace({ widget: new Base64Widget(len), inclusive: false }),
          )
        }
        searchAt = Math.max(start + 1, end)
      }
    }
    offset += line.length + 1
  }
  return builder.finish()
}

export const base64Decorations = StateField.define<DecorationSet>({
  create: (state) => buildBase64Decorations(state.doc),
  update(deco, tr) {
    if (!tr.docChanged) return deco
    let needsRescan = false
    tr.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
      if (needsRescan) return
      const startLine = tr.newDoc.lineAt(fromB).number
      const endLine = tr.newDoc.lineAt(toB).number
      for (let ln = startLine; ln <= endLine; ln++) {
        const line = tr.newDoc.line(ln)
        if (line.length >= MIN_BASE64_LINE_LEN || line.text.includes(BASE64_MARKER)) {
          needsRescan = true
          break
        }
      }
    })
    if (needsRescan) return buildBase64Decorations(tr.newDoc)
    // Even if only lines were deleted, check whether any existing decoration's line lost or shrank payload
    return deco.map(tr.changes)
  },
  provide: (f) => EditorView.decorations.from(f),
})

export function base64FoldExtension(): Extension {
  return [
    base64Decorations,
    EditorView.atomicRanges.of((view) => view.state.field(base64Decorations)),
  ]
}

const liteCommentDeco = Decoration.mark({ class: 'cm-lite-comment' })
const liteTagDeco = Decoration.mark({ class: 'cm-lite-tag' })
const liteAttrDeco = Decoration.mark({ class: 'cm-lite-attr' })
const liteStrDeco = Decoration.mark({ class: 'cm-lite-str' })

const LITE_COMMENT_RE = /<!--[\s\S]*?-->/g
const LITE_TAG_RE = /<\/?([A-Za-z][A-Za-z0-9:-]*)/g
const LITE_ATTR_RE = /\s([A-Za-z_:][A-Za-z0-9_.:-]*)(?=\s*=|\s|>|\/>)/g
const LITE_STR_RE = /"[^"\n]*"|'[^'\n]*'/g

function buildLiteDecorations(view: EditorView): DecorationSet {
  const { doc } = view.state
  const pending: ReturnType<Decoration['range']>[] = []

  for (const { from, to } of view.visibleRanges) {
    let ln = doc.lineAt(from).number
    const endLn = doc.lineAt(Math.max(from, to)).number
    for (; ln <= endLn; ln++) {
      const line = doc.line(ln)
      if (line.length === 0 || line.length > MAX_LITE_HIGHLIGHT_LINE_LEN) continue
      const text = line.text
      const base = line.from

      LITE_COMMENT_RE.lastIndex = 0
      let cm: RegExpExecArray | null
      const commentSpans: Array<[number, number]> = []
      while ((cm = LITE_COMMENT_RE.exec(text)) !== null) {
        const cFrom = base + cm.index
        const cTo = cFrom + cm[0].length
        commentSpans.push([cm.index, cm.index + cm[0].length])
        pending.push(liteCommentDeco.range(cFrom, cTo))
      }

      const inComment = (pos: number): boolean =>
        commentSpans.some(([s, e]) => pos >= s && pos < e)

      LITE_TAG_RE.lastIndex = 0
      let tm: RegExpExecArray | null
      while ((tm = LITE_TAG_RE.exec(text)) !== null) {
        if (inComment(tm.index)) continue
        pending.push(liteTagDeco.range(base + tm.index, base + tm.index + tm[0].length))
      }

      LITE_ATTR_RE.lastIndex = 0
      let am: RegExpExecArray | null
      while ((am = LITE_ATTR_RE.exec(text)) !== null) {
        const attrStart = am.index + 1
        if (inComment(attrStart)) continue
        // Only highlight attributes inside tags heuristically when preceded by `<` on same line
        const ltBefore = text.lastIndexOf('<', attrStart)
        const gtBefore = text.lastIndexOf('>', attrStart)
        if (ltBefore > gtBefore) {
          pending.push(liteAttrDeco.range(base + attrStart, base + attrStart + am[1]!.length))
        }
      }

      LITE_STR_RE.lastIndex = 0
      let sm: RegExpExecArray | null
      while ((sm = LITE_STR_RE.exec(text)) !== null) {
        if (inComment(sm.index)) continue
        pending.push(liteStrDeco.range(base + sm.index, base + sm.index + sm[0].length))
      }
    }
  }

  return pending.length ? Decoration.set(pending, true) : Decoration.none
}

/** Viewport-only highlighter for >=300 KB HTML files (avoids full-doc CSS/JS parseMixed trees). */
export function liteHtmlHighlight(): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet
      constructor(view: EditorView) {
        this.decorations = buildLiteDecorations(view)
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.viewportChanged) {
          this.decorations = buildLiteDecorations(update.view)
        }
      }
    },
    { decorations: (v) => v.decorations },
  )
}

export interface ModeCompartments {
  language: Compartment
  chrome: Compartment
  highlight: HighlightStyle
  currentVisible: boolean
  currentLarge: boolean
}

export function createModeCompartments(
  highlight: HighlightStyle,
  initialVisible: boolean,
  initialLarge: boolean,
): ModeCompartments {
  return {
    language: new Compartment(),
    chrome: new Compartment(),
    highlight,
    currentVisible: initialVisible,
    currentLarge: initialLarge,
  }
}

export function languageExtensionFor(
  highlight: HighlightStyle,
  visible: boolean,
  large: boolean,
): Extension {
  if (!visible) return []
  return large ? liteHtmlHighlight() : [html(), syntaxHighlighting(highlight)]
}

export function chromeExtensionFor(visible: boolean, large: boolean): Extension {
  if (!visible || large) return []
  return [
    foldGutter(),
    bracketMatching(),
    highlightSelectionMatches(),
    indentOnInput(),
    EditorView.lineWrapping,
  ]
}

export function reconfigureEditorMode(
  view: EditorView,
  compartments: ModeCompartments,
  next: { visible: boolean; large: boolean },
): void {
  const effects = []
  if (next.visible !== compartments.currentVisible || next.large !== compartments.currentLarge) {
    effects.push(
      compartments.language.reconfigure(
        languageExtensionFor(compartments.highlight, next.visible, next.large),
      ),
    )
    effects.push(compartments.chrome.reconfigure(chromeExtensionFor(next.visible, next.large)))
    compartments.currentVisible = next.visible
    compartments.currentLarge = next.large
  }
  if (effects.length > 0) view.dispatch({ effects })
}
