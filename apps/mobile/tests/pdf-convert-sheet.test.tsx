// "Change to another format" from an open PDF: what the sheet asks for, what the converter gets
// (the changes not saved yet, the password, the pages), and what becomes of the file. The document
// and its save code are real; the converter is a stand-in, which has its own tests.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'
import { encryptDocument, permissionsFromP } from '../../pdf/src/main/pdf-crypt'
import type { EditorHost } from '../src/renderer/editors/editorKind'
import { startPdfEditDocument } from '../src/renderer/editors/pdf/edit'
import { setSharedPdfEngine } from '../src/renderer/editors/pdf/engine'
import { setEngineAssetLoader } from '../src/renderer/editors/pdf/engine/assets'
import { createInThreadPdfEngine } from '../src/renderer/editors/pdf/engine/inThread'
import { usePdfConvert } from '../src/renderer/editors/pdf/features/convert/usePdfConvert'
import { setPdfLook } from '../src/renderer/editors/pdf/view/look/lookPrefs'
import type { PdfWorkspaceContext } from '../src/renderer/editors/pdf/view'
import { openPdfModel } from '../src/renderer/editors/pdf/view/openPdf'
import { pcUnlockProbe } from '../src/renderer/editors/pdf/view/pcEngineHooks'
import type { HomeHost } from '../src/renderer/home/homeHost'
import { setHomeRuntime } from '../src/renderer/home/homeRuntime'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { translateMobile, type MobileStringKey } from '../src/renderer/i18n/strings'
import { BackStackProvider } from '../src/renderer/shell/backStack'
import type {
  ConvertOptions,
  ConvertOutcome,
  PdfToolsEngine,
  ToolFile,
} from '../src/renderer/tools/engine/types'
import { PdfToolsEnvProvider } from '../src/renderer/tools/env'
import { bundledFontFile } from './pdf-engine/bundled-fonts'
import type { BundledFontAsset } from '../src/renderer/editors/pdf/engine/fontTable'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const mobileRequire = createRequire(join(resolve(__dirname, '..'), 'package.json'))
const ko = (key: MobileStringKey, params?: Record<string, string | number>) =>
  translateMobile('ko', key, params)
const WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

const session: MobileDocSession = {
  sessionId: 's1',
  docKey: 'k1',
  name: '물의 순환.pdf',
  ext: 'pdf',
  format: 'pdf',
  writable: true,
  ephemeral: false,
}

async function pdf(pages: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (let i = 0; i < pages; i++) {
    doc.addPage([400, 500]).drawText(`Page ${i + 1}`, { x: 40, y: 400, size: 14, font })
  }
  return doc.save({ useObjectStreams: false })
}

interface Call {
  file: ToolFile
  options: ConvertOptions
  progress: (done: number, total: number) => void
  end: (outcome: ConvertOutcome) => void
}

const roots: Root[] = []
const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const tap = (el: Element | null | undefined) => {
  if (!el) throw new Error('nothing to tap')
  return act(async () => void (el as HTMLElement).click())
}
const button = (label: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)
const until = async (ready: () => boolean) => {
  for (let i = 0; i < 200 && !ready(); i++) await act(() => new Promise((r) => setTimeout(r, 10)))
  expect(ready()).toBe(true)
}

async function start(
  bytes: Uint8Array,
  { currentPage = 0, password = null as string | null } = {},
) {
  const calls: Call[] = []
  const zips: string[] = []
  const toasts: string[] = []
  const commands: { command: string; args: Record<string, unknown> }[] = []
  const opened: { format: string; name: string }[] = []
  const recognize = vi.fn()
  const dispose = vi.fn()
  const engine = {
    convert: (file: ToolFile, options: ConvertOptions, progress: Call['progress']) =>
      new Promise<ConvertOutcome>((end) => calls.push({ file, options, progress, end })),
    zip: async (_files: unknown, name: string) => {
      zips.push(name)
      return { name, mime: 'application/zip', bytes: new Uint8Array([1]) }
    },
    stop: vi.fn(),
    dispose,
  } as unknown as PdfToolsEngine
  const client = {
    getAppPrefs: async () => ({ lang: 'ko', tipsSeen: [] }),
    transport: {
      invoke: async (command: string, args: Record<string, unknown>) => {
        commands.push({ command, args })
        return { ok: true, name: 'x' }
      },
      listen: async () => () => {},
    },
  } as unknown as MobileClient
  const host = {
    client,
    markDirty: () => {},
    updateSession: () => {},
    setNotice: () => {},
    showToast: (input: string | { message: string }) =>
      toasts.push(typeof input === 'string' ? input : input.message),
    contentChanged: () => {},
    refreshHome: async () => {},
    openSession: async () => {},
    translate: ko,
    windowClass: () => 'compact',
  } as unknown as EditorHost
  setHomeRuntime({
    client,
    openUntitledCopy: async (copy: { format: string; name: string }) => {
      opened.push(copy)
      return true
    },
  } as unknown as HomeHost)
  const model = await openPdfModel({
    bytes,
    fileName: session.name,
    writable: true,
    isUntitled: false,
    fromRecovery: false,
    askPassword: async () => password,
    unlockProbe: pcUnlockProbe,
  })
  const { editSession } = startPdfEditDocument(host, model, { session, unlockProbe: pcUnlockProbe })
  const ctx = { model, currentPage, t: ko, lang: 'ko' } as unknown as PdfWorkspaceContext
  function Screen() {
    const { moreItems, stageExtras } = usePdfConvert(host, editSession, ctx, recognize)
    return (
      <>
        <button data-testid="row" onClick={moreItems[0]!.onPress}>
          {moreItems[0]!.label}
        </button>
        {stageExtras}
      </>
    )
  }
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  roots.push(root)
  await act(async () =>
    root.render(
      <MobileLocaleProvider lang="ko">
        <BackStackProvider>
          <PdfToolsEnvProvider
            value={{
              createEngine: () => engine,
              editorOpens: (ext) => ['pdf', 'txt', 'docx', 'xlsx'].includes(ext),
            }}
          >
            <Screen />
          </PdfToolsEnvProvider>
        </BackStackProvider>
      </MobileLocaleProvider>,
    ),
  )
  await tap(q('row'))
  return { calls, zips, toasts, commands, opened, recognize, dispose, editSession, model }
}

const word = (pages: ConvertOutcome & { ok: true } extends { pages: infer P } ? P : never) =>
  ({
    ok: true,
    files: [{ name: '물의 순환.docx', mime: WORD, bytes: new Uint8Array([1, 2]) }],
    pageCount: pages.length,
    pages,
    scannedDocument: false,
    warnings: [],
  }) satisfies ConvertOutcome

beforeEach(() => {
  vi.spyOn(window.history, 'back').mockImplementation(() => {
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  const files: Record<string, string> = {
    'pdfium.wasm': '@embedpdf/pdfium/pdfium.wasm',
    'hb-subset.wasm': 'harfbuzzjs/hb-subset.wasm',
  }
  setEngineAssetLoader(async (asset) =>
    files[asset]
      ? new Uint8Array(readFileSync(mobileRequire.resolve(files[asset])))
      : bundledFontFile(asset as BundledFontAsset),
  )
  setSharedPdfEngine(createInThreadPdfEngine())
})
afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
  document.body.replaceChildren()
  setHomeRuntime(null)
  setSharedPdfEngine(null)
  setEngineAssetLoader(null)
  vi.restoreAllMocks()
})

describe('change to another format', () => {
  it('makes a Word file of all pages, shows how far it is, and opens it', async () => {
    const s = await start(await pdf(3))
    expect(q('row')!.textContent).toBe('워드·엑셀·그림으로 바꾸기')
    await tap(button('워드 파일 만들기'))
    await until(() => s.calls.length === 1)
    const { file, options, progress, end } = s.calls[0]!
    expect(options).toEqual({ format: 'docx' })
    expect(file.name).toBe('물의 순환.pdf')
    expect(await file.readBytes()).toEqual(s.model.originalBytes)
    await act(async () => progress(1, 3))
    expect(q('pdf-convert-working')!.textContent).toContain(
      ko('pdfToolsWorkingProgress', { done: 1, total: 3 }),
    )
    await act(async () =>
      end(
        word([
          { page: 1, status: 'ok' },
          { page: 2, status: 'scanned' },
          { page: 3, status: 'degraded', reason: 'low-confidence' },
        ]),
      ),
    )
    expect(q('pdf-tools-result-sheet')!.textContent).toContain('물의 순환.docx')
    expect(q('pdf-tools-result-note')!.textContent).toBe(
      ko('pdfConvertAsPictures', { pages: '2, 3' }),
    )
    await tap(button(ko('pdfToolsOpen')))
    expect(s.opened).toMatchObject([{ format: 'docx', name: '물의 순환.docx' }])
    expect(q('pdf-tools-result-sheet')).toBeNull()
    expect(s.dispose).toHaveBeenCalled()
  })

  it('says of a Word file which pages are pictures in it and which are not in it', async () => {
    const s = await start(await pdf(4))
    await tap(button('워드 파일 만들기'))
    await until(() => s.calls.length === 1)
    await act(async () =>
      s.calls[0]!.end(
        word([
          { page: 1, status: 'ok' },
          { page: 2, status: 'degraded', reason: 'vertical-text' },
          { page: 3, status: 'degraded', reason: 'unreadable' },
          { page: 4, status: 'scanned' },
        ]),
      ),
    )
    const notes = document.querySelectorAll('[data-testid="pdf-tools-result-note"]')
    expect([...notes].map((note) => note.textContent)).toEqual([
      ko('pdfConvertAsPictures', { pages: '2, 4' }),
      ko('pdfConvertLeftOut', { pages: '3' }),
    ])
  })

  it('takes the changes that are not saved yet, and the page as it is numbered with them', async () => {
    const s = await start(await pdf(3), { currentPage: 2 })
    await act(async () => {
      s.editSession.store.dispatch([{ op: 'deletePage', pageIndex: 1 }])
    })
    await tap(button('엑셀'))
    await tap(button('지금 쪽'))
    await tap(button('엑셀 파일 만들기'))
    await until(() => s.calls.length === 1)
    expect(s.calls[0]!.options).toEqual({ format: 'xlsx', pages: '2' })
    const changed = await PDFDocument.load(await s.calls[0]!.file.readBytes())
    expect(changed.getPageCount()).toBe(2)
  })

  it('takes both pages where two stand beside each other', async () => {
    act(() => setPdfLook({ spread: 'cover' }))
    try {
      const s = await start(await pdf(5), { currentPage: 2 })
      await tap(button('지금 쪽'))
      await tap(button('워드 파일 만들기'))
      await until(() => s.calls.length === 1)
      expect(s.calls[0]!.options).toEqual({ format: 'docx', pages: '2-3' })
    } finally {
      act(() => setPdfLook({ spread: 'one' }))
    }
  })

  it('takes a typed list of pages, and says when it is none', async () => {
    const s = await start(await pdf(5))
    await tap(button('고르기'))
    const field = document.querySelector<HTMLInputElement>('.m-pdf-convert input')!
    const type = (value: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
          field,
          value,
        )
        field.dispatchEvent(new Event('input', { bubbles: true }))
      })
    await type('4-9')
    await tap(q('pdf-convert-start'))
    expect(q('pdf-tools-field-error')!.textContent).toBe(ko('pdfToolsErrRange'))
    expect(s.calls).toHaveLength(0)
    await type('1-3, 5')
    expect(q('pdf-tools-field-error')).toBeNull()
    await tap(q('pdf-convert-start'))
    await until(() => s.calls.length === 1)
    expect(s.calls[0]!.options).toEqual({ format: 'docx', pages: '1-3, 5' })
  })

  it('puts pictures of several pages into one ZIP, and keeps it until it is shared or saved', async () => {
    const s = await start(await pdf(2))
    await tap(button('그림'))
    await tap(button('그림 파일 만들기'))
    await until(() => s.calls.length === 1)
    const picture = (n: number) => ({
      name: `${n}.png`,
      mime: 'image/png' as const,
      bytes: new Uint8Array([n]),
    })
    await act(async () =>
      s.calls[0]!.end({
        ...word([
          { page: 1, status: 'ok' },
          { page: 2, status: 'ok' },
        ]),
        files: [picture(1), picture(2)],
      }),
    )
    expect(s.zips).toEqual(['물의 순환.zip'])
    expect(q('pdf-tools-result-sheet')!.textContent).toContain('물의 순환.zip')
    // nothing of the app opens a ZIP
    expect(button(ko('pdfToolsOpen'))).toBeUndefined()
    await tap(q('pdf-tools-result-sheet')!.querySelector('header button'))
    expect(q('pdf-convert-discard')).not.toBeNull()
    await tap(button(ko('pdfToolsCancel')))
    await tap(button(ko('pdfToolsSaveCopy')))
    expect(s.commands.map((c) => c.command)).toContain('mobile_pdf_tools_save_copy')
    await tap(q('pdf-tools-result-sheet')!.querySelector('header button'))
    expect(q('pdf-tools-result-sheet')).toBeNull()
  })

  it('offers to recognize the text of a scan', async () => {
    const s = await start(await pdf(1))
    await tap(q('pdf-convert-start'))
    await until(() => s.calls.length === 1)
    await act(async () => s.calls[0]!.end({ ok: false, reason: 'no-text' }))
    expect(q('pdf-convert-problem')!.textContent).toBe(ko('pdfConvertNoText'))
    await tap(q('pdf-convert-recognize'))
    expect(s.recognize).toHaveBeenCalledOnce()
    expect(q('pdf-convert-sheet')).toBeNull()
  })

  it('stops at once, and what comes later is not shown', async () => {
    const s = await start(await pdf(1))
    await tap(q('pdf-convert-start'))
    await until(() => s.calls.length === 1)
    await tap(q('pdf-convert-stop'))
    expect(s.dispose).toHaveBeenCalled()
    expect(s.toasts).toEqual([ko('pdfToolsStopped')])
    await act(async () => s.calls[0]!.end(word([{ page: 1, status: 'ok' }])))
    expect(q('pdf-tools-result-sheet')).toBeNull()
    expect(q('pdf-convert-start')).not.toBeNull()
  })

  it('opens a protected document with its password, but not one whose content may not be copied', async () => {
    const locked = async (copying: boolean) => {
      const doc = await PDFDocument.load(await pdf(1))
      encryptDocument(doc, {
        userPassword: 'open me',
        ownerPassword: 'owner',
        permissions: { ...permissionsFromP(-1), copying },
      })
      return doc.save({ useObjectStreams: false })
    }
    const free = await start(await locked(true), { password: 'open me' })
    await tap(q('pdf-convert-start'))
    await until(() => free.calls.length === 1)
    expect(free.calls[0]!.options).toEqual({ format: 'docx', password: 'open me' })
    await act(async () => free.calls[0]!.end(word([{ page: 1, status: 'scanned' }])))
    const notes = [...document.querySelectorAll('[data-testid="pdf-tools-result-note"]')]
    expect(notes.map((note) => note.textContent)).toEqual([
      ko('pdfConvertAsPictures', { pages: '1' }),
      ko('pdfConvertNoPassword'),
    ])
    act(() => roots.splice(0).forEach((root) => root.unmount()))

    const denied = await start(await locked(false), { password: 'open me' })
    await until(() => denied.toasts.length > 0)
    expect(denied.toasts).toEqual([ko('pdfConvertDenied')])
    expect(q('pdf-convert-sheet')).toBeNull()
    act(() => roots.splice(0).forEach((root) => root.unmount()))

    // the author's own password allows everything
    await start(await locked(false), { password: 'owner' })
    await until(() => q('pdf-convert-sheet') !== null)
  })
})
