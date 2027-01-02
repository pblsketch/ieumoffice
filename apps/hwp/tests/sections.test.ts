/**
 * Sections from the menu and the keyboard (studio-plugin/sections.mjs) and the formulas of a table
 * that follow its cells (studio-plugin/table-formulas.mjs, issue 1638). Runs the studio's own
 * Backspace and Delete, history and bridge, with the build's patches, on the vendored engine.
 */
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import ts from 'typescript'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'
import { STUDIO_PATCHES, applyPatch, patchTargets } from '../scripts/rhwp-patches.mjs'
import * as cellEdits from '../studio-plugin/cell-edits.mjs'
import { HANCOM_KEYS_MODULE } from '../studio-plugin/hancom-keys.mjs'
import * as headerFooterCells from '../studio-plugin/header-footer-cells.mjs'
import * as sections from '../studio-plugin/sections.mjs'
import { watchTableFormulas } from '../studio-plugin/table-formulas.mjs'

const require = createRequire(import.meta.url)
const core = JSON.parse(
  readFileSync(join(__dirname, '..', '..', '..', 'vendor', 'rhwp-core', 'package.json'), 'utf8'),
) as { rhwp: { tag: string } }
const studio = join(
  __dirname,
  '../node_modules/.cache/rhwp-studio',
  core.rhwp.tag,
  'rhwp-studio/src',
)

/** The app's modules the keys go through; the rest answers nothing. */
const OURS: Record<string, object> = {
  [cellEdits.CELL_EDITS_MODULE]: cellEdits,
  [headerFooterCells.HEADER_FOOTER_CELLS_MODULE]: headerFooterCells,
  [HANCOM_KEYS_MODULE]: { joinSectionsAtCaret: sections.joinSectionsAtCaret },
}
const NOT_USED = new Proxy({}, { get: () => () => undefined })

function load(path: string, loaded: Map<string, object>): any {
  const file = join(studio, `${path.replace(/\.ts$/, '')}.ts`)
  const known = loaded.get(file)
  if (known) return known
  if (!existsSync(file)) return NOT_USED
  const module = { exports: {} }
  loaded.set(file, module.exports)
  const source = STUDIO_PATCHES.filter((patch) => patchTargets(patch, file)).reduce(
    (code, patch) => applyPatch(patch, code),
    readFileSync(file, 'utf8'),
  )
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  })
  const body = outputText.replaceAll('import.meta', '({ env: {} })')
  new Function('module', 'exports', 'require', body)(module, module.exports, (id: string) => {
    if (OURS[id]) return OURS[id]
    if (id.startsWith('@/')) return load(id.slice(2), loaded)
    return id.startsWith('.') ? load(join(dirname(path), id), loaded) : NOT_USED
  })
  return module.exports
}

interface Place {
  sectionIndex: number
  paragraphIndex: number
  charOffset: number
  parentParaIndex?: number
  controlIndex?: number
  cellIndex?: number
  cellParaIndex?: number
}

// only where a build has fetched the studio's source
describe.skipIf(!existsSync(studio))('the editor', () => {
  let text: {
    handleBackspace(this: object, pos: Place, inCell: boolean): void
    handleDelete(this: object, pos: Place, inCell: boolean): void
  }
  let commands: Record<string, new (...args: any[]) => any>
  let CommandHistory: new () => any
  let WasmBridge: { prototype: object }
  let doc: HwpDocument
  let ih: any

  const at = (sectionIndex: number, paragraphIndex: number, charOffset: number): Place => ({
    sectionIndex,
    paragraphIndex,
    charOffset,
  })
  const shape = () =>
    Array.from({ length: doc.getSectionCount() }, (_, sec) =>
      Array.from({ length: doc.getParagraphCount(sec) }, (_para, para) =>
        doc.getTextRange(sec, para, 0, doc.getParagraphLength(sec, para)),
      ),
    )
  const services = () => ({ getInputHandler: () => ih })

  beforeAll(async () => {
    await init({
      module_or_path: readFileSync(join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')),
    })
    const loaded = new Map<string, object>()
    commands = load('engine/command', loaded)
    text = load('engine/input-handler-text', loaded)
    CommandHistory = load('engine/history', loaded).CommandHistory
    WasmBridge = load('core/wasm-bridge', loaded).WasmBridge
  })

  /** What the keys and commands use of the studio's input handler, over its real history. */
  function editorOn(open: HwpDocument) {
    doc = open
    const wasm = Object.create(WasmBridge.prototype)
    wasm.doc = doc
    const history = new CommandHistory()
    const handler = {
      wasm,
      history,
      pos: at(0, 0, 0),
      cursor: {
        isInHeaderFooter: () => false,
        isInFootnote: () => false,
      },
      getCursorPosition: () => ({ ...handler.pos }),
      executeOperation(desc: any) {
        const command =
          desc.kind === 'snapshot'
            ? new commands.SnapshotCommand(
                desc.operationType,
                handler.pos,
                handler.pos,
                desc.operation,
              )
            : desc.command
        handler.pos = history.execute(command, wasm)
      },
      undo: () => (handler.pos = history.undo(wasm)),
      redo: () => (handler.pos = history.redo(wasm)),
    }
    ih = handler
    return handler
  }

  describe('sections', () => {
    beforeEach(() => {
      const open = HwpDocument.createEmpty()
      open.createBlankDocument()
      editorOn(open)
      doc.insertText(0, 0, 0, '가나다')
      doc.splitParagraph(0, 0, 3)
      doc.insertText(0, 1, 0, '라마바사')
      return () => doc.free()
    })

    it('starts one at the caret, on a page of its own, and takes it away again', () => {
      ih.pos = at(0, 1, 2)
      expect(sections.splitSectionAtCaret(services())).toBe(true)
      expect(shape()).toEqual([['가나다', '라마'], ['바사']])
      expect(ih.pos).toEqual(at(1, 0, 0))
      expect(doc.pageCount()).toBe(2)
      ih.undo()
      expect(shape()).toEqual([['가나다', '라마바사']])
      ih.redo()
      // 구역 지우기 leaves the two paragraphs
      ih.pos = at(1, 0, 1)
      expect(sections.removeSectionBreak(services())).toBe(true)
      expect(shape()).toEqual([['가나다', '라마', '바사']])
      expect(ih.pos).toEqual(at(0, 2, 1))
      expect(doc.pageCount()).toBe(1)
      // the first section has no break before it
      expect(sections.removeSectionBreak(services())).toBe(false)
    })

    it.each([
      ['Backspace at its start', 'handleBackspace', at(1, 0, 0)],
      ['Delete at the end of the one before', 'handleDelete', at(0, 1, 2)],
    ] as const)('is joined to the one before by %s, as in Hangul 2024', (_name, key, caret) => {
      ih.pos = at(0, 1, 2)
      sections.splitSectionAtCaret(services())
      ih.pos = { ...caret }
      text[key].call(ih, ih.getCursorPosition(), false)
      expect(shape()).toEqual([['가나다', '라마바사']])
      expect(ih.pos).toEqual(at(0, 1, 2))
      ih.undo()
      expect(shape()).toEqual([['가나다', '라마'], ['바사']])
      ih.redo()
      expect(shape()).toEqual([['가나다', '라마바사']])
      // and the file keeps it
      const saved = new HwpDocument(doc.exportHwpx())
      expect([saved.getSectionCount(), saved.getParagraphCount(0)]).toEqual([1, 2])
      saved.free()
    })

    it('leaves the ends of the document alone', () => {
      ih.pos = at(0, 0, 0)
      text.handleBackspace.call(ih, ih.getCursorPosition(), false)
      ih.pos = at(0, 1, 4)
      text.handleDelete.call(ih, ih.getCursorPosition(), false)
      expect(shape()).toEqual([['가나다', '라마바사']])
      expect(ih.history.canUndo()).toBe(false)
    })
  })

  describe("a table's formulas", () => {
    const listeners = new Map<string, ((arg?: unknown) => void)[]>()
    const emit = (name: string, arg?: unknown) =>
      listeners.get(name)?.forEach((listener) => listener(arg))
    let later: (() => void)[]
    let settle: () => boolean
    let control: number

    const cell = (cellIndex: number, charOffset = 0): Place => ({
      ...at(0, 0, charOffset),
      parentParaIndex: 0,
      controlIndex: control,
      cellIndex,
      cellParaIndex: 0,
    })
    const read = (index: number) =>
      doc.getTextInCell(
        0,
        0,
        control,
        index,
        0,
        0,
        doc.getCellParagraphLength(0, 0, control, index, 0),
      )
    const type = (index: number, value: string) => {
      ih.pos = cell(index)
      ih.executeOperation({
        kind: 'command',
        command: new commands.InsertTextCommand(cell(index), value),
      })
      emit('document-mutated', 'input-handler-edit')
    }
    const go = (place: Place) => {
      ih.pos = place
      emit('cursor-rect-updated')
      for (const run of later.splice(0)) run()
    }

    beforeEach(() => {
      const open = HwpDocument.createEmpty()
      open.createBlankDocument()
      const made = JSON.parse(open.createTable(0, 0, 0, 2, 3))
      control = made.controlIdx
      editorOn(open)
      doc.insertTextInCell(0, 0, control, 0, 0, 0, '1')
      doc.insertTextInCell(0, 0, control, 1, 0, 0, '2')
      doc.setTableCellFormula(0, 0, control, 2, '=A1+B1', '%g,')
      later = []
      listeners.clear()
      ;({ settle } = watchTableFormulas(
        {
          on: (name, listener) =>
            void listeners.set(name, [...(listeners.get(name) ?? []), listener]),
        },
        () => ih,
        (run) => void later.push(run),
      ))
      return () => doc.free()
    })

    it('are calculated when the caret leaves the edited cell, in an undo step of their own', () => {
      type(0, '4')
      go(cell(0, 1))
      expect(read(2)).toBe('3')
      go(cell(1))
      expect([read(0), read(2)]).toEqual(['41', '43'])
      ih.undo()
      emit('document-mutated', 'input-handler-edit')
      expect([read(0), read(2)]).toEqual(['41', '3'])
      // the undo stands: walking on does not calculate again, and the redo is still there
      go(cell(3))
      expect(read(2)).toBe('3')
      ih.redo()
      expect(read(2)).toBe('43')
    })

    it('are calculated before a save, the caret still in the cell', () => {
      type(1, '5')
      expect(settle()).toBe(true)
      expect(read(2)).toBe('53')
      expect(JSON.parse(doc.getFieldList())[0]).toMatchObject({ fieldType: 'formula', value: '53' })
      expect(settle()).toBe(false)
    })

    it('leave no undo step where nothing they read changed', () => {
      type(4, '7')
      const steps = ih.history.undoStack?.length
      go(cell(5))
      expect(read(2)).toBe('3')
      expect(ih.history.undoStack?.length).toBe(steps)
    })

    it('wait for the end of a drag and of a composition', () => {
      type(0, '4')
      ih.isDragging = true
      go(cell(1))
      expect(read(2)).toBe('3')
      ih.isDragging = false
      for (const run of later.splice(0)) run()
      expect(read(2)).toBe('43')
    })
  })
})
