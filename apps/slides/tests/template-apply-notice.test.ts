/**
 * AI panel template-selection notice and one-click existing-slide restyle action:
 * - On an empty deck, picking a template shows `aiTplAppliesOnGenerate` without
 *   the existing-slide action button.
 * - On a non-empty deck, picking a template shows `aiTplAppliesToNew` with the
 *   inline `[data-template-apply-existing]` button; clicking it starts an AI run
 *   with `aiTplApplyExistingPrompt` and clears the notice.
 * - Removing the template chip clears the notice in both modes.
 */
import { act, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Lang } from '@genoffice/i18n'
import { listSlideTemplates } from '@genoffice/pipelines/slides/templates'

// react-konva's node entry requires the native 'canvas' package; nothing here draws
vi.mock('react-konva', () => {
  const stub = () => null
  return {
    Stage: stub,
    Layer: stub,
    Rect: stub,
    Group: stub,
    Transformer: stub,
    Line: stub,
    Arrow: stub,
    Text: stub,
    Ellipse: stub,
    Image: stub,
    Path: stub,
    Circle: stub,
    Arc: stub,
  }
})

import { LocaleProvider } from '../src/renderer/i18n/locale'
import { strings } from '../src/renderer/i18n/strings'
import { clearTemplateCoverCache } from '../src/renderer/ai/template-cover'
import {
  normalizeTemplateSelection,
  type TemplateSelection,
} from '../src/shared/template-selection'
import { AiPanel } from '../src/renderer/ai/AiPanel'
import {
  AI_PROVIDERS,
  type AiSettings,
  type AiStreamChunk,
  type AiStreamRequest,
} from '../src/shared/ipc'

const TEMPLATES = listSlideTemplates()
type Dict = (typeof strings)['en']
const str = (lang: Lang, key: keyof Dict): string => (strings[lang] as Dict)[key] as string

interface FakeSlidesApi {
  api: Record<string, ReturnType<typeof vi.fn>>
  streamRequests: AiStreamRequest[]
}

let fake: FakeSlidesApi

function installSlidesApi(): FakeSlidesApi {
  let stored: TemplateSelection | null = null
  let clock = 1
  const streamListeners = new Set<(chunk: AiStreamChunk) => void>()
  const streamRequests: AiStreamRequest[] = []

  const api: Record<string, ReturnType<typeof vi.fn>> = {
    getTemplateSelection: vi.fn(async () => stored),
    setTemplateSelection: vi.fn(async (input: unknown) => {
      stored =
        input === null
          ? null
          : (normalizeTemplateSelection(
              input as Parameters<typeof normalizeTemplateSelection>[0],
              ++clock,
            ) ?? stored)
      return stored
    }),
    loadStyleTemplate: vi.fn(async () => ({ ok: false })),
    listStyleTemplates: vi.fn(async () => []),
    renderTemplatePreview: vi.fn(async () => null),
    openTemplateFontsFolder: vi.fn(async () => true),
    privateFontFaces: vi.fn(async () => []),
    privateFontData: vi.fn(async () => null),
    onLanguageChanged: vi.fn(() => () => {}),
    onFontsChanged: vi.fn(() => () => {}),
    getAiDefaultFonts: vi.fn(async () => null),
    beginHistoryBatch: vi.fn(async () => false),
    endHistoryBatch: vi.fn(async () => null),
    aiLogRunFailure: vi.fn(async () => undefined),
    onAiStream: vi.fn((handler: (chunk: AiStreamChunk) => void) => {
      streamListeners.add(handler)
      return () => streamListeners.delete(handler)
    }),
    aiStream: vi.fn(async (req: AiStreamRequest) => {
      streamRequests.push(req)
      queueMicrotask(() => {
        for (const listener of streamListeners) {
          listener({ requestId: req.requestId, type: 'delta', text: 'Done.' })
          listener({ requestId: req.requestId, type: 'done', stopReason: 'end_turn' })
        }
      })
    }),
    aiStreamCancel: vi.fn(async () => undefined),
  }

  Object.defineProperty(window, 'slidesApi', { configurable: true, value: api })
  return { api, streamRequests }
}

const mounted: Array<{ root: Root; container: HTMLElement }> = []

function mount(element: ReactElement, lang: Lang = 'en'): HTMLElement {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => root.render(createElement(LocaleProvider, { initial: lang, children: element })))
  mounted.push({ root, container })
  return container
}

async function flush(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve()
    await new Promise((r) => setTimeout(r, 0))
  })
}

async function click(el: Element | null | undefined): Promise<void> {
  expect(el).toBeTruthy()
  await act(async () => {
    ;(el as HTMLElement).click()
  })
  await flush()
}

const configuredSettings: AiSettings = {
  provider: 'anthropic',
  providers: Object.fromEntries(
    AI_PROVIDERS.map((p) => [
      p.id,
      { apiKey: p.id === 'anthropic' ? 'test-key' : '', model: p.defaultModel },
    ]),
  ) as AiSettings['providers'],
}

function panelProps(overrides: Record<string, unknown> = {}) {
  return {
    slides: [],
    current: 0,
    selectedIds: [],
    images: new Map<string, HTMLImageElement>(),
    applySlide: vi.fn(),
    applyDeck: vi.fn(),
    fitWidthPx: 960,
    settings: configuredSettings,
    open: true,
    onExpand: () => {},
    onCollapse: () => {},
    ...overrides,
  }
}

const gallery = () => document.querySelector<HTMLElement>('[role="dialog"]')
const builtinCards = (root: ParentNode) => [
  ...root.querySelectorAll<HTMLButtonElement>('.ai-tpl-group-builtin .ai-tpl-card'),
]
const applyButton = (root: ParentNode) =>
  root.querySelector<HTMLButtonElement>('[data-template-apply]')
const chip = (root: ParentNode) => root.querySelector<HTMLButtonElement>('.ai-tpl-chip-main')
const notice = (root: ParentNode) => root.querySelector<HTMLElement>('.ai-tpl-notice')
const applyExistingButton = (root: ParentNode) =>
  root.querySelector<HTMLButtonElement>('[data-template-apply-existing]')

beforeAll(() => {
  Element.prototype.scrollTo ??= () => {}
  Element.prototype.scrollIntoView ??= () => {}
})

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  clearTemplateCoverCache()
  fake = installSlidesApi()
  Object.defineProperty(window, 'projectApi', { configurable: true, value: undefined })
  Object.defineProperty(window, 'desktop', {
    configurable: true,
    value: { readAttachmentImage: vi.fn(async () => ({ ok: false })) },
  })
})

afterEach(() => {
  for (const { root, container } of mounted.splice(0)) {
    act(() => root.unmount())
    container.remove()
  }
  vi.unstubAllGlobals()
})

describe('AI template apply notice and existing-slide apply button', () => {
  it('shows generation guidance on an empty deck without the existing-slides action or deck mutation', async () => {
    const props = panelProps({ deckEmpty: true })
    const root = mount(createElement(AiPanel, props))
    await flush()

    await click(chip(root))
    const modal = gallery()!
    await click(builtinCards(modal)[2])
    await click(applyButton(modal))

    expect(gallery()).toBeNull()
    expect(chip(root)?.textContent).toBe(TEMPLATES[2]!.name)
    expect(notice(root)?.textContent).toContain(str('en', 'aiTplAppliesOnGenerate'))
    expect(applyExistingButton(root)).toBeNull()
    expect(props.applyDeck).not.toHaveBeenCalled()
    expect(props.applySlide).not.toHaveBeenCalled()
  })

  it('shows existing-slide notice with one-click apply button on a non-empty deck without mutating before click', async () => {
    const props = panelProps({ deckEmpty: false })
    const root = mount(createElement(AiPanel, props))
    await flush()

    await click(chip(root))
    const modal = gallery()!
    await click(builtinCards(modal)[3])
    await click(applyButton(modal))

    expect(gallery()).toBeNull()
    expect(chip(root)?.textContent).toBe(TEMPLATES[3]!.name)
    expect(notice(root)?.textContent).toContain(str('en', 'aiTplAppliesToNew'))
    const btn = applyExistingButton(root)
    expect(btn).toBeTruthy()
    expect(btn?.textContent).toBe(str('en', 'aiTplApplyToExisting'))
    expect(props.applyDeck).not.toHaveBeenCalled()
    expect(props.applySlide).not.toHaveBeenCalled()
  })

  it('starts an AI run with the apply-existing prompt and clears the notice when clicked', async () => {
    const props = panelProps({ deckEmpty: false })
    const root = mount(createElement(AiPanel, props))
    await flush()

    await click(chip(root))
    const modal = gallery()!
    await click(builtinCards(modal)[1])
    await click(applyButton(modal))

    const btn = applyExistingButton(root)
    expect(btn).toBeTruthy()
    await click(btn)

    expect(notice(root)).toBeNull()
    await vi.waitFor(() => expect(fake.streamRequests).toHaveLength(1))
    const userMessage = fake.streamRequests[0]!.messages.find((m) => m.role === 'user')
    expect(userMessage?.text).toContain(str('en', 'aiTplApplyExistingPrompt'))
    expect(userMessage?.text).toContain('<design-template>')
  })

  it.each([true, false])(
    'clears the notice when the template chip is removed (deckEmpty=%s)',
    async (deckEmpty) => {
      const root = mount(createElement(AiPanel, panelProps({ deckEmpty })))
      await flush()

      await click(chip(root))
      const modal = gallery()!
      await click(builtinCards(modal)[0])
      await click(applyButton(modal))

      expect(notice(root)).toBeTruthy()
      await click(root.querySelector('[aria-label="' + str('en', 'aiTplChipRemove') + '"]'))
      expect(notice(root)).toBeNull()
    },
  )
})
