/** Links of rows a sort or a line change moves on the phone (journal/moved-links.ts). */
import { describe, expect, it } from 'vitest'
import {
  createEditJournal,
  hyperlinkEditAt,
  recordHyperlinkEdit,
  toSaveHyperlinkEdits,
  toSaveStructuralOps,
} from '../../sheets/src/renderer/edit-journal'
import {
  fileHyperlinkAt,
  linksIn,
  putLinks,
  shiftLinks,
  sortLinks,
} from '../src/renderer/editors/sheets/journal/moved-links'
import type { HyperlinkArea } from '../../sheets/src/renderer/univer-state'

const span = (startRow: number, endRow: number, startColumn: number, endColumn = startColumn) => ({
  startRow,
  endRow,
  startColumn,
  endColumn,
})

/** The file has links in A2 (row 1) and C1 (row 0, column 2), and on s2 in A1. */
function book() {
  return {
    editJournal: createEditJournal(),
    hyperlinkTargets: new Map([
      [
        's1',
        new Map([
          ['1:0', 'https://a.example/'],
          ['0:2', 'https://c.example/'],
        ]),
      ],
      ['s2', new Map([['0:0', 'https://other.example/']])],
    ]),
    hyperlinkAreas: new Map<string, Map<string, HyperlinkArea>>(),
  }
}

const linkAt = (state: ReturnType<typeof book>, sheetId: string, row: number, column: number) => {
  const edited = hyperlinkEditAt(state.editJournal, sheetId, row, column)
  return edited === undefined ? fileHyperlinkAt(state, sheetId, row, column) : edited
}
const links = (state: ReturnType<typeof book>, sheetId: string, row: number, column: number) =>
  [0, 1, 2, 3, 4, 5].map((at) => linkAt(state, sheetId, at, column) ?? null)
const ops = (state: ReturnType<typeof book>) => toSaveStructuralOps(state.editJournal)

describe('links of the phone sheet ranges', () => {
  it('list the links of some ranges with what the session made of them', () => {
    const state = book()
    state.editJournal.hyperlinks.set(
      's1',
      new Map([
        ['1:0', null],
        ['2:0', 'https://new.example/'],
      ]),
    )
    expect(linksIn(state, 's1', [span(0, 9, 0)])).toEqual([
      { row: 2, column: 0, target: 'https://new.example/' },
    ])
  })

  it('are no edit when put back as the file has them', () => {
    const state = book()
    const range = span(0, 2, 0, 2)
    const had = linksIn(state, 's1', [range])
    putLinks(state, 's1', [range], [])
    putLinks(state, 's1', [range], had)
    expect(toSaveHyperlinkEdits(state.editJournal)).toEqual([])
  })
})

describe('sorted links on the phone', () => {
  /** Rows 0 and 1 change places, row 2 stays. */
  const swap = (state: ReturnType<typeof book>): void =>
    sortLinks(state, 's1', span(0, 2, 0, 2), [1, 0, 2])

  it('are saved with the cells of the file as one row reorder, not as edits', () => {
    const state = book()
    swap(state)
    expect(linkAt(state, 's1', 0, 0)).toBe('https://a.example/')
    expect(linkAt(state, 's1', 1, 0)).toBeUndefined()
    expect(linkAt(state, 's1', 1, 2)).toBe('https://c.example/')
    expect(toSaveHyperlinkEdits(state.editJournal)).toEqual([])
    expect(ops(state)).toEqual([
      { sheetId: 's1', kind: 'reorder-rows', area: span(0, 2, 0, 2), from: [1, 0, 2] },
    ])
    swap(state)
    expect(linkAt(state, 's1', 1, 0)).toBe('https://a.example/')
    expect(ops(state)).toEqual([])
    expect(toSaveHyperlinkEdits(state.editJournal)).toEqual([])
  })

  it('write nothing when the order leaves every link where the file has it', () => {
    const state = book()
    sortLinks(state, 's1', span(0, 2, 0, 2), [0, 1, 2])
    expect(ops(state)).toEqual([])
    expect(toSaveHyperlinkEdits(state.editJournal)).toEqual([])
    expect(state.hyperlinkTargets.get('s1')).toEqual(
      new Map([
        ['1:0', 'https://a.example/'],
        ['0:2', 'https://c.example/'],
      ]),
    )
  })

  it('carry duplicate addresses of different cells one by one', () => {
    const state = book()
    state.hyperlinkTargets.get('s1')!.set('2:0', 'https://a.example/')
    sortLinks(state, 's1', span(0, 2, 0, 2), [2, 1, 0])
    expect(links(state, 's1', 0, 0).slice(0, 3)).toEqual([
      'https://a.example/',
      'https://a.example/',
      null,
    ])
    expect(toSaveHyperlinkEdits(state.editJournal)).toEqual([])
    // the same order again takes the first reorder back: no reorder and no edit left
    sortLinks(state, 's1', span(0, 2, 0, 2), [2, 1, 0])
    expect(ops(state)).toEqual([])
    expect(toSaveHyperlinkEdits(state.editJournal)).toEqual([])
  })

  it('compose consecutive sorts of the area into one reorder, and an undo back to the start leaves none', () => {
    const state = book()
    // area rows 0..2: first [2,0,1], then [0,2,1] (the rows as they are now)
    sortLinks(state, 's1', span(0, 2, 0, 2), [2, 0, 1])
    sortLinks(state, 's1', span(0, 2, 0, 2), [0, 2, 1])
    expect(ops(state)).toHaveLength(1)
    expect(ops(state)[0]).toMatchObject({ kind: 'reorder-rows', from: [2, 1, 0] })
    // undo of the second sort: its inverse order
    sortLinks(state, 's1', span(0, 2, 0, 2), [0, 2, 1])
    expect(ops(state)[0]).toMatchObject({ kind: 'reorder-rows', from: [2, 0, 1] })
    // undo of the first sort
    sortLinks(state, 's1', span(0, 2, 0, 2), [1, 2, 0])
    expect(ops(state)).toEqual([])
    expect(toSaveHyperlinkEdits(state.editJournal)).toEqual([])
    expect(state.hyperlinkTargets.get('s1')).toEqual(
      new Map([
        ['1:0', 'https://a.example/'],
        ['0:2', 'https://c.example/'],
      ]),
    )
  })

  it('go with each cell of a link that covers a range, and come back as that one link', () => {
    const state = book()
    const target = 'https://range.example/'
    state.hyperlinkTargets.get('s1')!.set('1:0', target).set('0:0', 'https://a.example/')
    state.hyperlinkAreas.set('s1', new Map([['1:0', { ...span(1, 2, 0), target }]]))
    for (let time = 0; time < 2; time += 1) {
      swap(state)
      expect([0, 1, 2].map((row) => linkAt(state, 's1', row, 0))).toEqual([
        target,
        'https://a.example/',
        target,
      ])
      swap(state)
      expect([0, 1, 2].map((row) => linkAt(state, 's1', row, 0))).toEqual([
        'https://a.example/',
        target,
        target,
      ])
      expect(toSaveHyperlinkEdits(state.editJournal)).toEqual([])
    }
  })

  it('that the session added or cleared go along as edits', () => {
    const state = book()
    recordHyperlinkEdit(state.editJournal, 's1', 0, 1, 'https://added.example/')
    recordHyperlinkEdit(state.editJournal, 's1', 1, 0, null)
    swap(state)
    expect([0, 1].map((row) => linkAt(state, 's1', row, 1))).toEqual([
      undefined,
      'https://added.example/',
    ])
    expect(linkAt(state, 's1', 0, 0)).toBeNull()
    expect(toSaveHyperlinkEdits(state.editJournal)).toHaveLength(2)
  })

  it('stay cleared after a sort when the phone took the cleared link out of the file links', () => {
    const state = book()
    // As applyAiHyperlink clears on the phone: a null edit and no file link left.
    recordHyperlinkEdit(state.editJournal, 's1', 1, 0, null)
    state.hyperlinkTargets.get('s1')!.delete('1:0')
    swap(state)
    expect(linkAt(state, 's1', 0, 0)).toBeNull()
    expect(linkAt(state, 's1', 1, 0)).toBeUndefined()
    expect(toSaveHyperlinkEdits(state.editJournal)).toEqual([
      { sheetId: 's1', row: 0, column: 0, target: null },
    ])
    swap(state)
    expect(toSaveHyperlinkEdits(state.editJournal)).toEqual([
      { sheetId: 's1', row: 1, column: 0, target: null },
    ])
  })

  it('leave the cells of a sheet to their entries where the file has no links', () => {
    const state = book()
    state.hyperlinkTargets.delete('s1')
    recordHyperlinkEdit(state.editJournal, 's1', 0, 1, 'https://added.example/')
    swap(state)
    expect(linkAt(state, 's1', 1, 1)).toBe('https://added.example/')
    expect(linkAt(state, 's1', 0, 1)).toBeUndefined()
    expect(ops(state)).toEqual([])
    expect(toSaveHyperlinkEdits(state.editJournal)).toEqual([
      { sheetId: 's1', row: 1, column: 1, target: 'https://added.example/' },
    ])
  })

  it('of 1,500 rows record one row reorder and no per-cell link edits', () => {
    const state = book()
    state.hyperlinkTargets.set(
      's1',
      new Map(Array.from({ length: 1_500 }, (_row, at) => [`${at}:1`, `https://e.example/${at}`])),
    )
    const from = Array.from({ length: 1_500 }, (_row, at) => 1_499 - at)
    sortLinks(state, 's1', span(0, 1_499, 0, 1), from)
    expect(ops(state)).toHaveLength(1)
    expect(ops(state)[0]).toMatchObject({ kind: 'reorder-rows', from })
    expect(toSaveHyperlinkEdits(state.editJournal)).toEqual([])
    expect(linkAt(state, 's1', 0, 1)).toBe('https://e.example/1499')
    expect(linkAt(state, 's1', 1_499, 1)).toBe('https://e.example/0')
  })
})

describe('links of a phone sheet whose lines change', () => {
  const positions = (state: ReturnType<typeof book>) => [
    Object.fromEntries(state.hyperlinkTargets.get('s1')!),
    [...(state.hyperlinkAreas.get('s1')?.values() ?? [])].map(({ target: _target, ...at }) => at),
  ]
  const target = 'https://range.example/'
  function withRange() {
    const state = book()
    state.hyperlinkTargets.get('s1')!.set('4:1', target)
    state.hyperlinkAreas.set('s1', new Map([['4:1', { ...span(4, 6, 1, 2), target }]]))
    return state
  }

  it('are where their cells are, and nothing of it is an edit', () => {
    const state = withRange()
    shiftLinks(state, 's1', { kind: 'insert-rows', index: 1, count: 2 })
    shiftLinks(state, 's1', { kind: 'insert-cols', index: 0, count: 1 })
    expect(positions(state)).toEqual([
      { '3:1': 'https://a.example/', '0:3': 'https://c.example/', '6:2': target },
      [span(6, 8, 2, 3)],
    ])
    shiftLinks(state, 's1', { kind: 'move-rows', index: 3, count: 1, before: 0 })
    expect(positions(state)[0]).toMatchObject({
      '0:1': 'https://a.example/',
      '1:3': expect.anything(),
    })
    expect(toSaveHyperlinkEdits(state.editJournal)).toEqual([])
  })

  it('drop the links of deleted lines and come back when the deletion is undone', () => {
    const state = withRange()
    const before = positions(state)
    const removal = { kind: 'remove-rows', index: 1, count: 4 } as const
    shiftLinks(state, 's1', removal)
    expect(positions(state)).toEqual([{ '0:2': 'https://c.example/' }, [span(1, 2, 1, 2)]])
    shiftLinks(state, 's1', { kind: 'insert-rows', index: 1, count: 4 }, removal)
    expect(positions(state)).toEqual(before)
  })

  it('do nothing to a sheet whose file has no links', () => {
    const state = book()
    state.hyperlinkTargets.delete('s1')
    shiftLinks(state, 's1', { kind: 'insert-rows', index: 0, count: 3 })
    expect(state.hyperlinkTargets.has('s1')).toBe(false)
    expect(state.hyperlinkAreas.has('s1')).toBe(false)
  })
})
