/**
 * Links of a sorted table on the phone, end to end: the phone's toolbar sort
 * on a real Univer, the phone's edit journal, the save request the desktop's
 * save flow builds from it (parsed with the same schema the phone checks),
 * and the xlsx the phone's save path writes through the gateway and the
 * stand-in engine. The saved file's `<hyperlink>` elements are read back.
 */
import { ICommandService, RedoCommand, UndoCommand } from '@univerjs/core'
import { SetSheetsFilterCriteriaCommand } from '@univerjs/sheets-filter'
import { afterEach, describe, expect, it } from 'vitest'
import {
  hyperlinkEditAt,
  recordHyperlinkEdit,
  toSaveHyperlinkEdits,
  toSaveStructuralOps,
} from '../../sheets/src/renderer/edit-journal'
import {
  workbookSaveRequestSchema,
  type WorkbookSaveRequest,
} from '../../sheets/src/shared/desktop-api'
import { journalSuppression } from '../../sheets/src/renderer/univer-state'
import {
  createMobileDesktopApi,
  MobileWorkbookSessions,
} from '../src/renderer/editors/sheets/desktop-api'
import { WORK_ROOT } from './helpers/sheetsFakeDevice'
import {
  linkWorkbook,
  savedColumnValues,
  savedHyperlinkElements,
  savedLinks,
  type LinkCell,
  type LinkSpec,
} from './helpers/sheetsLinkWorkbook'
import { createSaveDevice } from './helpers/sheetsSaveDevice'
import { boot, saveRequest, settle } from './helpers/sheetsToolbarBoot'

const SHEET_ID = 'sheet-1'
const SHEET_NAME = 'Sheet1'
const DOC = 'doc-1'
const U = (n: number | string): string => `https://example.com/${n}`

const opened: ReturnType<typeof boot>[] = []
afterEach(() => {
  for (const app of opened.splice(0)) {
    app.uninstall()
    app.univer.dispose()
  }
})

interface BookSpec {
  readonly cells: Record<string, LinkCell>
  readonly links?: readonly LinkSpec[]
  readonly rows?: number
}

function parseCell(address: string): { row: number; column: number } {
  const match = /^([A-Z]+)(\d+)$/.exec(address)!
  let column = 0
  for (const letter of match[1]!) column = column * 26 + letter.charCodeAt(0) - 64
  return { row: Number(match[2]!) - 1, column: column - 1 }
}

/** A workbook: the phone's grid with the file's cells and links, and its real .xlsx. */
async function openBook(spec: BookSpec) {
  const app = boot()
  opened.push(app)
  const { state, sheet, workbook, runtime, univer, toolbar } = app
  const sheetId = sheet.getSheetId()
  const rowCount = spec.rows ?? 20
  if (rowCount !== state.file.sheets[0]!.rowCount) {
    Object.assign(state.file.sheets[0]!, { rowCount, columnCount: 3 })
    runtime.univerAPI.syncExecuteCommand('sheet.mutation.set-worksheet-row-count', {
      unitId: workbook.getId(),
      subUnitId: sheetId,
      rowCount,
    })
  }
  // The streamed file's cells are in the grid, and none of it is an edit.
  const maxRow = Math.max(...Object.keys(spec.cells).map((address) => parseCell(address).row))
  const maxColumn = Math.max(...Object.keys(spec.cells).map((address) => parseCell(address).column))
  const matrix = Array.from({ length: maxRow + 1 }, () =>
    Array.from({ length: maxColumn + 1 }, (): { v: LinkCell | null } => ({ v: null })),
  )
  for (const [address, value] of Object.entries(spec.cells)) {
    const { row, column } = parseCell(address)
    matrix[row]![column] = { v: value }
  }
  journalSuppression.active = true
  try {
    sheet.getRange(0, 0, maxRow + 1, maxColumn + 1).setValues(matrix)
  } finally {
    journalSuppression.active = false
  }
  // The links the file has, as the phone's range read records them.
  const links = spec.links ?? []
  if (links.length > 0) {
    const targets = new Map<string, string>()
    const areas = new Map<
      string,
      { startRow: number; endRow: number; startColumn: number; endColumn: number; target: string }
    >()
    for (const link of links) {
      const [start, end] = link.ref.split(':')
      const anchor = parseCell(start!)
      targets.set(`${anchor.row}:${anchor.column}`, link.target)
      if (end !== undefined) {
        const far = parseCell(end)
        areas.set(`${anchor.row}:${anchor.column}`, {
          startRow: anchor.row,
          endRow: far.row,
          startColumn: anchor.column,
          endColumn: far.column,
          target: link.target,
        })
      }
    }
    state.hyperlinkTargets.set(sheetId, targets)
    if (areas.size > 0) state.hyperlinkAreas.set(sheetId, areas)
  }
  const xlsx = await linkWorkbook(spec.cells, links)
  const commands = univer.__getInjector().get(ICommandService)

  /** What a tap on a cell would open now: the session's edit, else the file's link. */
  const linkAt = (row: number, column: number): string | null | undefined => {
    const edited = hyperlinkEditAt(state.editJournal, sheetId, row, column)
    if (edited !== undefined) return edited
    const own = state.hyperlinkTargets.get(sheetId)?.get(`${row}:${column}`)
    if (own !== undefined) return own
    for (const area of state.hyperlinkAreas.get(sheetId)?.values() ?? []) {
      if (
        row >= area.startRow &&
        row <= area.endRow &&
        column >= area.startColumn &&
        column <= area.endColumn
      ) {
        return area.target
      }
    }
    return undefined
  }

  const sortWith = async (command: 'sort:asc' | 'sort:desc', range: string) => {
    workbook.setActiveRange(sheet.getRange(range))
    toolbar.run(command)
    await settle()
  }
  const reorder = async (
    range: { startRow: number; endRow: number; startColumn: number; endColumn: number },
    order: Record<number, number>,
  ) => {
    const result = await commands.executeCommand('sheet.command.reorder-range', {
      unitId: workbook.getId(),
      subUnitId: sheetId,
      range,
      order,
    })
    expect(result).toBe(true)
    await settle()
  }
  const undo = async () => {
    expect(await commands.executeCommand(UndoCommand.id)).toBe(true)
    await settle()
  }
  const redo = async () => {
    expect(await commands.executeCommand(RedoCommand.id)).toBe(true)
    await settle()
  }
  const setLink = (row: number, column: number, target: string | null) =>
    recordHyperlinkEdit(state.editJournal, sheetId, row, column, target)
  const request = (): Promise<WorkbookSaveRequest> => saveRequest(runtime, app.lazyWorkbookRef)
  const columnValues = (column: number, rows: readonly number[]) =>
    rows.map((row) => sheet.getRange(row, column).getValue() ?? null)

  return {
    ...app,
    sheetId,
    xlsx,
    commands,
    linkAt,
    sortWith,
    reorder,
    undo,
    redo,
    setLink,
    request,
    columnValues,
  }
}

/**
 * Saves `request` through the phone's own save API, gateway planning and the
 * stand-in phone (whose engine answers the archive steps with JSZip). The
 * request is parsed with the phone's schema first: a payload the phone would
 * refuse (more than 1,000 link edits) fails here.
 */
async function saveThroughPhone(request: WorkbookSaveRequest, xlsx: Uint8Array) {
  const parsed = workbookSaveRequestSchema.parse(request)
  const device = createSaveDevice()
  device.originals.set(DOC, xlsx.slice())
  const snapshotPath = `${WORK_ROOT}/snapshot.xlsx`
  device.files.set(snapshotPath, xlsx.slice())
  const sessions = new MobileWorkbookSessions()
  sessions.add({
    sessionId: parsed.sessionId,
    snapshotPath,
    sheetNames: new Map([[SHEET_ID, SHEET_NAME]]),
    document: {
      sessionId: DOC,
      name: 'book.xlsx',
      docKey: 'key-1',
      writable: true,
      converted: false,
    },
  })
  const api = createMobileDesktopApi(device.client, sessions, { locale: () => 'ko' })
  const outcome = await api.saveWorkbookEdits(parsed)
  expect(outcome.canceled).toBe(false)
  const saved = device.originals.get(DOC)
  if (saved === undefined) throw new Error('the save wrote no original')
  return { parsed, saved, device }
}

const GOOGLE = 'https://www.google.com/'
const GITHUB = 'https://github.com/'
const IEUM = 'https://ieumoffice.com/'

/** The reported table: A = 1, 2, 3 under a header; links on B2..B4. */
const REPORTED: BookSpec = {
  cells: { A1: 'num', B1: 'address', A2: 1, B2: 'google', A3: 2, B3: 'github', A4: 3, B4: 'ieum' },
  links: [
    { ref: 'B2', target: GOOGLE },
    { ref: 'B3', target: GITHUB },
    { ref: 'B4', target: IEUM },
  ],
}

describe('links of a table sorted on the phone', { timeout: 120_000 }, () => {
  it('descending: each link follows its cell into the save request and the saved file', async () => {
    const book = await openBook(REPORTED)
    await book.sortWith('sort:desc', 'A1:B4')
    expect(book.columnValues(0, [1, 2, 3])).toEqual([3, 2, 1])
    expect(book.columnValues(1, [1, 2, 3])).toEqual(['ieum', 'github', 'google'])
    expect([0, 1, 2, 3].map((row) => book.linkAt(row, 1) ?? null)).toEqual([
      null,
      IEUM,
      GITHUB,
      GOOGLE,
    ])
    // No per-cell link edit: the file's links move as one reorder of rows.
    expect(toSaveHyperlinkEdits(book.state.editJournal)).toEqual([])
    expect(toSaveStructuralOps(book.state.editJournal)).toEqual([
      {
        sheetId: SHEET_ID,
        kind: 'reorder-rows',
        area: { startRow: 0, endRow: 3, startColumn: 0, endColumn: 1 },
        from: [0, 3, 2, 1],
      },
    ])
    const request = await book.request()
    expect(request.hyperlinkEdits).toEqual([])
    const { saved } = await saveThroughPhone(request, book.xlsx)
    expect(await savedLinks(saved)).toEqual({ B2: IEUM, B3: GITHUB, B4: GOOGLE })
    expect(await savedColumnValues(saved, 'A')).toMatchObject({ 1: 'num', 2: '3', 3: '2', 4: '1' })
  })

  it('ascending: each link follows its cell, in memory and in the saved file', async () => {
    const book = await openBook({
      cells: {
        A1: 'num',
        B1: 'address',
        A2: 3,
        B2: 'google',
        A3: 1,
        B3: 'example',
        A4: 2,
        B4: 'ieum',
      },
      links: [
        { ref: 'B2', target: GOOGLE },
        { ref: 'B3', target: U('example') },
        { ref: 'B4', target: IEUM },
      ],
    })
    await book.sortWith('sort:asc', 'A1:B4')
    expect(book.columnValues(0, [1, 2, 3])).toEqual([1, 2, 3])
    expect([1, 2, 3].map((row) => book.linkAt(row, 1) ?? null)).toEqual([
      U('example'),
      IEUM,
      GOOGLE,
    ])
    expect(toSaveHyperlinkEdits(book.state.editJournal)).toEqual([])
    const { saved } = await saveThroughPhone(await book.request(), book.xlsx)
    expect(await savedLinks(saved)).toEqual({ B2: U('example'), B3: IEUM, B4: GOOGLE })
  })

  it('a sort that leaves the rows as they are writes no reorder and no link edit', async () => {
    const book = await openBook({
      cells: {
        A1: 'num',
        B1: 'address',
        A2: 1,
        B2: 'example',
        A3: 2,
        B3: 'ieum',
        A4: 3,
        B4: 'google',
      },
      links: [
        { ref: 'B2', target: U('example') },
        { ref: 'B3', target: IEUM },
        { ref: 'B4', target: GOOGLE },
      ],
    })
    await book.sortWith('sort:asc', 'A1:B4')
    expect(book.columnValues(0, [1, 2, 3])).toEqual([1, 2, 3])
    expect(toSaveHyperlinkEdits(book.state.editJournal)).toEqual([])
    expect(toSaveStructuralOps(book.state.editJournal)).toEqual([])
    expect([1, 2, 3].map((row) => book.linkAt(row, 1) ?? null)).toEqual([
      U('example'),
      IEUM,
      GOOGLE,
    ])
    const request = await book.request()
    expect(request.hyperlinkEdits).toEqual([])
    expect(request.structuralOps).toEqual([])
    const { saved } = await saveThroughPhone(request, book.xlsx)
    expect(await savedLinks(saved)).toEqual({ B2: U('example'), B3: IEUM, B4: GOOGLE })
  })

  it('undo and redo move the links back and forth; an undone sort leaves nothing to save', async () => {
    const book = await openBook(REPORTED)
    await book.sortWith('sort:desc', 'A1:B4')
    await book.undo()
    expect(book.columnValues(0, [1, 2, 3])).toEqual([1, 2, 3])
    expect([0, 1, 2, 3].map((row) => book.linkAt(row, 1) ?? null)).toEqual([
      null,
      GOOGLE,
      GITHUB,
      IEUM,
    ])
    expect(toSaveHyperlinkEdits(book.state.editJournal)).toEqual([])
    expect(toSaveStructuralOps(book.state.editJournal)).toEqual([])
    // The grid and the journal are as the file was: the phone has nothing to save.
    const undone = await book.request()
    expect(undone.edits).toEqual([])
    expect(undone.structuralOps).toEqual([])
    expect(undone.hyperlinkEdits).toEqual([])
    expect(await savedLinks(book.xlsx)).toEqual({ B2: GOOGLE, B3: GITHUB, B4: IEUM })

    await book.redo()
    expect(book.columnValues(0, [1, 2, 3])).toEqual([3, 2, 1])
    expect([1, 2, 3].map((row) => book.linkAt(row, 1) ?? null)).toEqual([IEUM, GITHUB, GOOGLE])
    expect(toSaveStructuralOps(book.state.editJournal)).toHaveLength(1)
    const redone = await saveThroughPhone(await book.request(), book.xlsx)
    expect(await savedLinks(redone.saved)).toEqual({ B2: IEUM, B3: GITHUB, B4: GOOGLE })
  })

  it('three sorts in a row are taken back one by one, with the links each step had', async () => {
    const spec: BookSpec = {
      cells: {
        A1: 'num',
        B1: 'address',
        A2: 3,
        B2: 'three',
        A3: 1,
        B3: 'one',
        A4: 4,
        B4: 'four',
        A5: 2,
        B5: 'two',
      },
      links: [
        { ref: 'B2', target: U(3) },
        { ref: 'B3', target: U(1) },
        { ref: 'B4', target: U(4) },
        { ref: 'B5', target: U(2) },
      ],
    }
    const book = await openBook(spec)
    const followsValues = () => {
      const values = book.columnValues(0, [1, 2, 3, 4]) as number[]
      for (let at = 0; at < 4; at += 1) {
        expect(book.linkAt(at + 1, 1) ?? null, `row ${at + 1}`).toBe(U(values[at]!))
      }
      return values
    }
    await book.sortWith('sort:desc', 'A1:B5')
    expect(followsValues()).toEqual([4, 3, 2, 1])
    await book.sortWith('sort:asc', 'A1:B5')
    expect(followsValues()).toEqual([1, 2, 3, 4])
    await book.sortWith('sort:desc', 'A1:B5')
    expect(followsValues()).toEqual([4, 3, 2, 1])
    expect(toSaveStructuralOps(book.state.editJournal)).toHaveLength(1)
    expect(toSaveHyperlinkEdits(book.state.editJournal)).toEqual([])

    await book.undo()
    expect(followsValues()).toEqual([1, 2, 3, 4])
    await book.undo()
    expect(followsValues()).toEqual([4, 3, 2, 1])
    await book.undo()
    expect(followsValues()).toEqual([3, 1, 4, 2])
    expect(toSaveStructuralOps(book.state.editJournal)).toEqual([])
    expect(toSaveHyperlinkEdits(book.state.editJournal)).toEqual([])
    // Back to what the file holds: nothing to save.
    const undone = await book.request()
    expect(undone.edits).toEqual([])
    expect(undone.structuralOps).toEqual([])
    expect(undone.hyperlinkEdits).toEqual([])
    expect(await savedLinks(book.xlsx)).toEqual({
      B2: U(3),
      B3: U(1),
      B4: U(4),
      B5: U(2),
    })

    await book.redo()
    expect(followsValues()).toEqual([4, 3, 2, 1])
    const redone = await saveThroughPhone(await book.request(), book.xlsx)
    const savedA = await savedColumnValues(redone.saved, 'A')
    for (let row = 2; row <= 5; row += 1) {
      expect((await savedLinks(redone.saved))[`B${row}`]).toBe(U(savedA[row]!))
    }
  })

  it('a hidden row keeps its place and its link while the visible rows sort around it', async () => {
    const book = await openBook({
      cells: {
        A1: 'num',
        B1: 'address',
        A2: 1,
        B2: 'one',
        A3: 2,
        B3: 'two',
        A4: 3,
        B4: 'three',
        A5: 4,
        B5: 'four',
      },
      links: [
        { ref: 'B2', target: U(1) },
        { ref: 'B3', target: U(2) },
        { ref: 'B4', target: U(3) },
        { ref: 'B5', target: U(4) },
      ],
    })
    book.sheet.hideRow(book.sheet.getRange('A3'))
    await settle()
    expect(book.sheet.getSheet().getRowVisible(2)).toBe(false)
    await book.sortWith('sort:desc', 'A1:B5')
    const values = book.columnValues(0, [1, 2, 3, 4]) as number[]
    expect(values).toEqual([4, 2, 3, 1])
    for (let at = 0; at < 4; at += 1) {
      expect(book.linkAt(at + 1, 1) ?? null, `row ${at + 1}`).toBe(U(values[at]!))
    }
    expect(toSaveStructuralOps(book.state.editJournal)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'reorder-rows', from: [0, 4, 2, 3, 1] }),
      ]),
    )
    const { saved } = await saveThroughPhone(await book.request(), book.xlsx)
    expect(await savedLinks(saved)).toEqual({ B2: U(4), B3: U(2), B4: U(3), B5: U(1) })
  })

  it('rows a filter hides keep their own cells and links while the shown rows sort', async () => {
    const book = await openBook({
      cells: {
        A1: 'Team',
        B1: 'Score',
        C1: 'Link',
        A2: 'Blue',
        B2: 10,
        C2: 'ten',
        A3: 'Red',
        B3: 40,
        C3: 'forty',
        A4: 'Blue',
        B4: 30,
        C4: 'thirty',
        A5: 'Red',
        B5: 20,
        C5: 'twenty',
      },
      links: [
        { ref: 'C2', target: U(10) },
        { ref: 'C3', target: U(40) },
        { ref: 'C4', target: U(30) },
        { ref: 'C5', target: U(20) },
      ],
    })
    book.workbook.setActiveRange(book.sheet.getRange('A1:C5'))
    book.toolbar.run('filter-toggle')
    await settle()
    const filtered = await book.commands.executeCommand(SetSheetsFilterCriteriaCommand.id, {
      unitId: book.workbook.getId(),
      subUnitId: book.sheetId,
      col: 0,
      criteria: { colId: 0, filters: { filters: ['Blue'] } },
    })
    expect(filtered).toBe(true)
    await settle()
    expect([1, 2, 3, 4].filter((row) => book.sheet.getSheet().getRowVisible(row))).toEqual([1, 3])

    await book.sortWith('sort:desc', 'B1:C5')
    expect(book.columnValues(1, [1, 2, 3, 4])).toEqual([30, 40, 10, 20])
    expect([1, 2, 3, 4].map((row) => book.linkAt(row, 2) ?? null)).toEqual([
      U(30),
      U(40),
      U(10),
      U(20),
    ])
    expect(toSaveStructuralOps(book.state.editJournal)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'reorder-rows', from: [0, 3, 2, 1, 4] }),
      ]),
    )
    const request = await book.request()
    expect(request.filterStates.flatMap((state) => state.hiddenRows)).toEqual(
      expect.arrayContaining([2, 4]),
    )
    const { saved } = await saveThroughPhone(request, book.xlsx)
    expect(await savedLinks(saved)).toEqual({
      C2: U(30),
      C3: U(40),
      C4: U(10),
      C5: U(20),
    })
  })

  it('moves links past empty keys and linkless cells, and keeps duplicate addresses on both rows', async () => {
    const book = await openBook({
      cells: {
        A1: 'num',
        B1: 'addr',
        A2: 3,
        B2: 'google-a',
        B3: 'no link',
        A4: 1,
        B4: 'ieum',
        A5: 3,
        B5: 'google-b',
        A6: 2,
        B6: 'plain',
      },
      links: [
        { ref: 'B2', target: GOOGLE },
        { ref: 'B4', target: IEUM },
        { ref: 'B5', target: GOOGLE },
      ],
    })
    await book.sortWith('sort:desc', 'A1:B6')
    const values = book.columnValues(0, [1, 2, 3, 4, 5]) as (number | null)[]
    const expected = (value: number | null): string | undefined =>
      value === 3 ? GOOGLE : value === 1 ? IEUM : undefined
    expect(values.filter((value) => value === 3)).toHaveLength(2)
    expect(values.filter((value) => value === 1)).toHaveLength(1)
    for (let at = 0; at < 5; at += 1) {
      expect(book.linkAt(at + 1, 1), `row ${at + 1}`).toBe(expected(values[at] ?? null))
    }
    expect(toSaveHyperlinkEdits(book.state.editJournal)).toEqual([])
    const { saved } = await saveThroughPhone(await book.request(), book.xlsx)
    const savedA = await savedColumnValues(saved, 'A')
    const links = await savedLinks(saved)
    expect(Object.keys(links)).toHaveLength(3)
    for (let row = 2; row <= 6; row += 1) {
      const value = savedA[row] === undefined ? null : Number(savedA[row])
      expect(links[`B${row}`], `saved row ${row}`).toBe(expected(value))
    }
  })

  it('a link the session cleared stays cleared after a sort and after the undo', async () => {
    const book = await openBook(REPORTED)
    // As the phone clears a link: a null edit, and the file's link no longer on the sheet.
    book.setLink(1, 1, null)
    book.state.hyperlinkTargets.get(SHEET_ID)!.delete('1:1')

    await book.sortWith('sort:desc', 'A1:B4')
    expect([0, 1, 2, 3].map((row) => book.linkAt(row, 1))).toEqual([undefined, IEUM, GITHUB, null])
    expect(toSaveHyperlinkEdits(book.state.editJournal)).toEqual([
      { sheetId: SHEET_ID, row: 3, column: 1, target: null },
    ])
    const sorted = await saveThroughPhone(await book.request(), book.xlsx)
    expect(await savedLinks(sorted.saved)).toEqual({ B2: IEUM, B3: GITHUB })

    await book.undo()
    expect([0, 1, 2, 3].map((row) => book.linkAt(row, 1))).toEqual([undefined, null, GITHUB, IEUM])
    expect(toSaveHyperlinkEdits(book.state.editJournal)).toEqual([
      { sheetId: SHEET_ID, row: 1, column: 1, target: null },
    ])
    const undone = await saveThroughPhone(await book.request(), book.xlsx)
    expect(await savedLinks(undone.saved)).toEqual({ B3: GITHUB, B4: IEUM })
  })

  it('a link the session added moves with its cell beside the links the file has', async () => {
    const book = await openBook({
      cells: {
        A1: 'num',
        B1: 'address',
        A2: 1,
        B2: 'google',
        A3: 2,
        B3: 'plain',
        A4: 3,
        B4: 'ieum',
      },
      links: [
        { ref: 'B2', target: GOOGLE },
        { ref: 'B4', target: IEUM },
      ],
    })
    const added = U('added')
    book.setLink(2, 1, added)
    await book.sortWith('sort:desc', 'A1:B4')
    expect(book.columnValues(0, [1, 2, 3])).toEqual([3, 2, 1])
    expect([1, 2, 3].map((row) => book.linkAt(row, 1))).toEqual([IEUM, added, GOOGLE])
    expect(toSaveHyperlinkEdits(book.state.editJournal)).toEqual([
      { sheetId: SHEET_ID, row: 2, column: 1, target: added },
    ])
    const { saved } = await saveThroughPhone(await book.request(), book.xlsx)
    expect(await savedLinks(saved)).toEqual({ B2: IEUM, B3: added, B4: GOOGLE })
  })

  it('a link the session added where the file has no links goes along, and comes back with the undo', async () => {
    const book = await openBook({
      cells: { A1: 'num', B1: 'address', A2: 1, B2: 'one', A3: 2, B3: 'two', A4: 3, B4: 'three' },
    })
    const added = U('added')
    book.setLink(1, 1, added)
    await book.sortWith('sort:desc', 'A1:B4')
    expect(book.columnValues(0, [1, 2, 3])).toEqual([3, 2, 1])
    expect([0, 1, 2, 3].map((row) => book.linkAt(row, 1))).toEqual([
      undefined,
      undefined,
      undefined,
      added,
    ])
    expect(toSaveStructuralOps(book.state.editJournal)).toEqual([])
    expect(toSaveHyperlinkEdits(book.state.editJournal)).toEqual([
      { sheetId: SHEET_ID, row: 3, column: 1, target: added },
    ])
    const sorted = await saveThroughPhone(await book.request(), book.xlsx)
    expect(await savedLinks(sorted.saved)).toEqual({ B4: added })

    await book.undo()
    expect([0, 1, 2, 3].map((row) => book.linkAt(row, 1))).toEqual([
      undefined,
      added,
      undefined,
      undefined,
    ])
    const undone = await saveThroughPhone(await book.request(), book.xlsx)
    expect(await savedLinks(undone.saved)).toEqual({ B2: added })
  })

  it('keeps anchor addresses, tooltips and display text exactly as the file had them', async () => {
    const book = await openBook({
      cells: {
        A1: 1,
        B1: 'in',
        A2: 2,
        B2: 'mail',
        A3: 3,
        B3: 'none',
        A4: 4,
        B4: 'web',
      },
      links: [
        { ref: 'B1', target: "#'My Sheet'!B2", extra: ' display="go"' },
        { ref: 'B2', target: 'mailto:a@b.example?subject=x&cc=y' },
        { ref: 'B4', target: GOOGLE, extra: ' location="gid=0" tooltip="Search" display="Google"' },
      ],
    })
    await book.sortWith('sort:desc', 'A1:B4')
    expect(book.columnValues(0, [0, 1, 2, 3])).toEqual([4, 3, 2, 1])
    expect([0, 1, 2, 3].map((row) => book.linkAt(row, 1))).toEqual([
      GOOGLE,
      undefined,
      'mailto:a@b.example?subject=x&cc=y',
      "#'My Sheet'!B2",
    ])
    const { saved } = await saveThroughPhone(await book.request(), book.xlsx)
    expect(await savedLinks(saved)).toEqual({
      B1: GOOGLE,
      B3: 'mailto:a@b.example?subject=x&cc=y',
      B4: "#'My Sheet'!B2",
    })
    const elements = await savedHyperlinkElements(saved)
    expect(elements).toContain(
      '<hyperlink ref="B1" r:id="rId2" location="gid=0" tooltip="Search" display="Google"/>',
    )
    expect(elements).toContain('<hyperlink ref="B4" location="\'My Sheet\'!B2" display="go"/>')
  })

  it('a link that covers a range goes with each of its cells', async () => {
    const book = await openBook({
      cells: { A1: 1, B1: 'x', A2: 2, B2: 'x', A3: 3, B3: 'y', A4: 4, B4: 'z' },
      links: [
        { ref: 'B1:B2', target: GOOGLE },
        { ref: 'B4', target: IEUM },
      ],
    })
    await book.sortWith('sort:desc', 'A1:B4')
    expect([0, 1, 2, 3].map((row) => book.linkAt(row, 1) ?? null)).toEqual([
      IEUM,
      null,
      GOOGLE,
      GOOGLE,
    ])
    const { saved } = await saveThroughPhone(await book.request(), book.xlsx)
    expect(await savedLinks(saved)).toEqual({ B1: IEUM, B3: GOOGLE, B4: GOOGLE })
  })

  it('rows inserted above leave the links with their cells, before and after a sort', async () => {
    const book = await openBook({
      cells: { A1: 'num', B1: 'addr', A2: 1, B2: 'google', A3: 2, B3: 'github', A4: 3, B4: 'ieum' },
      links: [
        { ref: 'B2', target: GOOGLE },
        { ref: 'B3', target: GITHUB },
        { ref: 'B4', target: IEUM },
      ],
    })
    book.sheet.insertRowBefore(3)
    await settle()
    expect([0, 1, 2, 3, 4].map((row) => book.linkAt(row, 1))).toEqual([
      undefined,
      GOOGLE,
      GITHUB,
      undefined,
      IEUM,
    ])
    // The inserted row is blank; sort the four data rows under the header.
    await book.sortWith('sort:desc', 'A1:B5')
    const expectedByValue: Record<string, string> = { '1': GOOGLE, '2': GITHUB, '3': IEUM }
    const values = book.columnValues(0, [1, 2, 3, 4])
    for (let at = 0; at < 4; at += 1) {
      const value = values[at]
      const expected =
        value === null || value === undefined ? undefined : expectedByValue[String(value)]
      expect(book.linkAt(at + 1, 1), `row ${at + 1}`).toBe(expected)
    }
    const { saved } = await saveThroughPhone(await book.request(), book.xlsx)
    const savedA = await savedColumnValues(saved, 'A')
    const links = await savedLinks(saved)
    for (let row = 2; row <= 5; row += 1) {
      const value = savedA[row]
      expect(links[`B${row}`], `saved row ${row}`).toBe(
        value === undefined ? undefined : expectedByValue[value],
      )
    }
  })

  it('a deleted row takes its link; undo brings it back and a sort then moves it as before', async () => {
    const book = await openBook(REPORTED)
    book.sheet.deleteRow(1)
    await settle()
    expect([0, 1, 2, 3].map((row) => book.linkAt(row, 1))).toEqual([
      undefined,
      GITHUB,
      IEUM,
      undefined,
    ])
    await book.undo()
    expect([0, 1, 2, 3].map((row) => book.linkAt(row, 1))).toEqual([
      undefined,
      GOOGLE,
      GITHUB,
      IEUM,
    ])
    await book.sortWith('sort:desc', 'A1:B4')
    expect([1, 2, 3].map((row) => book.linkAt(row, 1) ?? null)).toEqual([IEUM, GITHUB, GOOGLE])
    const { saved } = await saveThroughPhone(await book.request(), book.xlsx)
    expect(await savedLinks(saved)).toEqual({ B2: IEUM, B3: GITHUB, B4: GOOGLE })
  })

  it('1,500 links: one row reorder, no per-cell link edits, and the phone saves it whole', async () => {
    const ROWS = 1_500
    const cells: Record<string, LinkCell> = {}
    const links: LinkSpec[] = []
    for (let at = 0; at < ROWS; at += 1) {
      cells[`A${at + 1}`] = at
      cells[`B${at + 1}`] = `link ${at}`
      links.push({ ref: `B${at + 1}`, target: U(at) })
    }
    const book = await openBook({ cells, links, rows: ROWS + 1 })
    expect(book.sheet.getSheet().getRowCount()).toBeGreaterThanOrEqual(ROWS)
    const from = Array.from({ length: ROWS }, (_row, at) => ROWS - 1 - at)
    const order = Object.fromEntries(from.map((source, target) => [target, source]))
    await book.reorder({ startRow: 0, endRow: ROWS - 1, startColumn: 0, endColumn: 1 }, order)
    expect(book.linkAt(0, 1)).toBe(U(ROWS - 1))
    expect(book.linkAt(ROWS - 1, 1)).toBe(U(0))
    expect(toSaveHyperlinkEdits(book.state.editJournal)).toEqual([])
    const ops = toSaveStructuralOps(book.state.editJournal)
    expect(ops).toHaveLength(1)
    expect(ops[0]).toMatchObject({ kind: 'reorder-rows', from })
    const request = await book.request()
    expect(request.hyperlinkEdits).toEqual([])
    expect(request.structuralOps).toHaveLength(1)
    const { parsed, saved } = await saveThroughPhone(request, book.xlsx)
    expect(parsed.hyperlinkEdits).toHaveLength(0)
    const linksSaved = await savedLinks(saved)
    expect(Object.keys(linksSaved)).toHaveLength(ROWS)
    expect(linksSaved['B1']).toBe(U(ROWS - 1))
    expect(linksSaved[`B${ROWS}`]).toBe(U(0))
    expect(linksSaved['B2']).toBe(U(ROWS - 2))
    expect(linksSaved[`B${ROWS - 1}`]).toBe(U(1))
    const savedA = await savedColumnValues(saved, 'A')
    expect(savedA[1]).toBe(String(ROWS - 1))
    expect(savedA[ROWS]).toBe('0')
  })
})
