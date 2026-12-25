// @vitest-environment node
// The text of a sheet's PDF: the desktop's own print markup, drawn into a PDF by the phone's code in
// a real Chromium and read back with PDFium. What matters most: what the page does not show (white
// letters, the end of a cut text, hidden rows and columns) is not in the PDF. Then that characters
// the bundled fonts lack are drawn and can be read. Skipped without Playwright's Chromium.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  resolveEffectivePageSetup,
  type EffectivePageSetup,
} from '../../sheets/src/renderer/print-settings'
import type { PcPrintHtml, PrintWorksheet } from '../src/renderer/editors/sheets/pdf/pcPrintModules'
import { BASE64, pageScript, pdfReader } from './helpers/pdfInChromium'

// The desktop's print markup alone: pcPrintModules.ts would bring the whole grid along.
const pcPrintHtml = Object.values(
  import.meta.glob<PcPrintHtml>('../../sheets/src/renderer/print-html.ts', { eager: true }),
)[0] as PcPrintHtml

const KEEP = process.env.SHEET_PDF_TEXT_OUT

const ENTRY = `
import { PDFDocument } from 'pdf-lib'
import { drawPrintPage, PrintFrame } from './src/renderer/editors/sheets/pdf/domToPdf'
import { defaultFaceSpecs, loadFace, pdfLibFontkit } from './src/renderer/editors/sheets/pdf/fonts'
import { createSink } from './src/renderer/editors/sheets/pdf/pdfSink'
import { TextLayerWriter } from './src/renderer/editors/shared/textLayerPdf'
${BASE64}
let faces
window.sheetPdf = async (html, paper) => {
  faces ??= await Promise.all((await defaultFaceSpecs()).map(async (spec) =>
    loadFace(spec, new Uint8Array(await (await fetch(spec.url)).arrayBuffer()))))
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(pdfLibFontkit)
  const unseen = new TextLayerWriter(pdf)
  const sink = createSink(pdf, faces, unseen)
  const frame = new PrintFrame(faces)
  try {
    for (const page of await frame.load(html)) await drawPrintPage(frame, page, paper, sink)
  } finally { frame.dispose() }
  unseen.finish()
  return { pdf: base64(await pdf.save()), stats: sink.stats }
}
`

interface Stats {
  readonly missingGlyphs: number
}

declare global {
  interface Window {
    sheetPdf(
      html: string,
      paper: { widthIn: number; heightIn: number },
    ): Promise<{ pdf: string; stats: Stats }>
  }
}

interface Cell {
  readonly v: string | number
  readonly s?: unknown
}

/** A sheet of the given rows; the last arguments hide rows and columns. */
function sheetOf(
  rows: readonly (readonly (Cell | string | number | null)[])[],
  options: { hiddenRows?: number[]; hiddenColumns?: number[]; widths?: number[] } = {},
): PrintWorksheet {
  const columns = Math.max(...rows.map((row) => row.length))
  const at = (row: number, column: number): Cell | null => {
    const cell = rows[row]?.[column] ?? null
    return cell === null || typeof cell === 'object' ? cell : { v: cell }
  }
  const sheet = {
    getLastRow: () => rows.length - 1,
    getLastColumn: () => columns - 1,
    getRowHeight: () => 24,
    getColumnWidth: (column: number) => options.widths?.[column] ?? 90,
    getSheet: () => ({
      getRowVisible: (row: number) => !options.hiddenRows?.includes(row),
      getColVisible: (column: number) => !options.hiddenColumns?.includes(column),
    }),
    getMergedRanges: () => [],
    getRange(row: number, column: number, height?: number, width?: number) {
      if (height === undefined || width === undefined) {
        return { getCellStyleData: () => at(row, column)?.s ?? null }
      }
      const grid = <T>(read: (cell: Cell | null) => T) =>
        Array.from({ length: height }, (_, r) =>
          Array.from({ length: width }, (_, c) => read(at(row + r, column + c))),
        )
      return {
        getDisplayValues: () => grid((cell) => String(cell?.v ?? '')),
        getValues: () => grid((cell) => cell?.v ?? ''),
      }
    },
  }
  return sheet as unknown as PrintWorksheet
}

const squeeze = (text: string) => text.replace(/\s+/gu, '')
const fill = (rgb: string) => ({ bg: { rgb } })
const ink = (rgb: string) => ({ cl: { rgb } })

describe.skipIf(!existsSync(chromium.executablePath()))(
  'the text of a sheet PDF',
  { timeout: 120_000 },
  () => {
    let browser: Browser
    let page: Page
    let read: Awaited<ReturnType<typeof pdfReader>>

    beforeAll(async () => {
      read = await pdfReader()
      const script = await pageScript(ENTRY)
      browser = await chromium.launch()
      page = await browser.newPage()
      await page.addScriptTag({ content: script })
    }, 120_000)

    afterAll(async () => {
      await browser?.close()
    })

    async function exported(
      name: string,
      sheet: PrintWorksheet,
      setup: Partial<EffectivePageSetup> = {},
    ) {
      const document = pcPrintHtml.layoutSheetPrint(
        sheet,
        { ...resolveEffectivePageSetup({}, null, null), ...setup },
        'Book',
        'Sheet1',
      )
      const { html } = pcPrintHtml.assemblePrintHtml([document])
      const { pdf, stats } = await page.evaluate(
        ([markup, paper]) => window.sheetPdf(markup, paper),
        [html, { widthIn: document.paper.widthIn, heightIn: document.paper.heightIn }] as const,
      )
      const bytes = new Uint8Array(Buffer.from(pdf, 'base64'))
      if (KEEP) {
        mkdirSync(KEEP, { recursive: true })
        writeFileSync(join(KEEP, `${name}.pdf`), bytes)
      }
      const result = read(bytes, 2)
      return { ...result, stats, html, all: result.texts.join('\n') }
    }

    it('leaves out letters in the color of their cell', async () => {
      const { all, html } = await exported(
        'same-color',
        sheetOf([
          [{ v: '흰글비밀', s: ink('#ffffff') }, '보이는 글'],
          [{ v: '노란글비밀', s: { ...fill('#ffff00'), ...ink('#ffff00') } }, '다음 줄'],
          [
            { v: '거의비밀', s: ink('#fdfdfd') },
            { v: '회색 글', s: ink('#999999') },
          ],
          [{ v: '흰 제목', s: { ...fill('#1f3864'), ...ink('#ffffff') } }, 12345],
        ]),
      )
      expect(html).toContain('흰글비밀')
      expect(all).not.toMatch(/비밀/)
      for (const text of ['보이는 글', '다음 줄', '회색 글', '흰 제목', '12345'])
        expect(all).toContain(text)
    })

    it('leaves out the part of a text that the next cell cuts off', async () => {
      const { all, html } = await exported(
        'cut',
        sheetOf(
          [
            ['가나다라마바사 뒤는비밀', '옆 칸'],
            [{ v: '아자차카타파하 끝은비밀', s: { ht: 3 } }, '끝'],
            [null, null],
          ],
          { widths: [90, 90] },
        ),
      )
      expect(html).toContain('뒤는비밀')
      expect(all).not.toContain('비밀')
      expect(all).toContain('가나다라')
      // The desktop's print markup cuts right-aligned text at its end too.
      expect(all).toContain('아자차카')
      expect(all).toContain('옆 칸')
    })

    it('leaves out hidden rows and columns', async () => {
      const { all } = await exported(
        'hidden',
        sheetOf(
          [
            ['이름', '주민비밀', '부서'],
            ['숨은행비밀', '비밀', '비밀'],
            ['김하나', '비밀번호', '총무'],
          ],
          { hiddenRows: [1], hiddenColumns: [1] },
        ),
      )
      expect(all).not.toContain('비밀')
      for (const text of ['이름', '부서', '김하나', '총무']) expect(all).toContain(text)
    })

    it('shows a text that runs over the filled empty cells beside it', async () => {
      const { all, pages } = await exported(
        'overflow',
        sheetOf([
          [
            '칸 밖으로 넘치는 긴 제목입니다',
            { v: '', s: fill('#ffe699') },
            { v: '', s: fill('#ffe699') },
          ],
        ]),
      )
      expect(squeeze(all)).toContain('칸밖으로넘치는긴제목입니다')
      // Dark ink on the filled cells: the fill is under the text, not over it.
      const { width, height, pixels } = pages[0]!
      let inkOnFill = 0
      for (let y = 0; y < height; y += 1) {
        for (let x = 1; x < width; x += 1) {
          const pixel = (y * width + x) * 4
          const isFill = (at: number) =>
            Math.abs(pixels[at]! - 0x99) < 6 && Math.abs(pixels[at + 2]! - 0xff) < 6
          if (isFill(pixel - 4) && Math.max(pixels[pixel]!, pixels[pixel + 2]!) < 140)
            inkOnFill += 1
        }
      }
      expect(inkOnFill).toBeGreaterThan(20)
    })

    it('draws rare syllables, Hanja, kana and emoji, and gives them back as text', async () => {
      const { all, stats, painted } = await exported(
        'rare',
        sheetOf(
          [
            ['뷁 쀍 똠방각하 펲시'],
            ['大韓民國 만세'],
            [{ v: '굵은 漢字', s: { bl: 1 } }],
            ['ひらがな カタカナ'],
            ['좋아요 👍 끝'],
            [{ v: '漢字비밀', s: ink('#ffffff') }],
          ],
          { widths: [300] },
        ),
      )
      expect(stats.missingGlyphs).toBe(0)
      for (const text of [
        '뷁 쀍 똠방각하 펲시',
        '大韓民國 만세',
        '굵은 漢字',
        'ひらがな カタカナ',
        '좋아요 👍 끝',
      ])
        expect(all).toContain(text)
      expect(all).not.toContain('비밀')
      expect(all.match(/漢字/g)).toHaveLength(1)
      expect(painted).toBeGreaterThan(2000)
    })

    it('counts what the device cannot draw either, and still draws the rest', async () => {
      const { stats, all } = await exported('missing', sheetOf([['漢\u{0378}字']]))
      expect(stats.missingGlyphs).toBe(1)
      expect(all).toContain('漢')
      expect(all).toContain('字')
    })
  },
)
