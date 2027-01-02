/**
 * A small real .xlsx for the phone's sorted-link tests: cells written inline
 * (no shared strings) and the sheet's `<hyperlinks>` with their rels, so the
 * gateway's save path (structural replay, then cell edits, then link edits)
 * can be checked on bytes that came back from it.
 */
import JSZip from 'jszip'

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const RELS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships'

export type LinkCell = string | number

export interface LinkSpec {
  /** The cell the link sits on, e.g. `B2`; a range (`B1:B2`) is allowed. */
  readonly ref: string
  /** A URL, `mailto:`…, or `#` and the file's `location` for a link in this workbook. */
  readonly target: string
  /** Further attributes of the `<hyperlink>` element, e.g. ` tooltip="Search"`. */
  readonly extra?: string
}

const escapeText = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const escapeAttribute = (text: string): string => escapeText(text).replace(/"/g, '&quot;')

function parseAddress(address: string): { row: number; column: number } {
  const match = /^([A-Z]+)(\d+)$/.exec(address)!
  let column = 0
  for (const letter of match[1]!) column = column * 26 + letter.charCodeAt(0) - 64
  return { row: Number(match[2]!) - 1, column: column - 1 }
}

function cellXml(address: string, value: LinkCell): string {
  if (typeof value === 'number') return `<c r="${address}"><v>${value}</v></c>`
  return `<c r="${address}" t="inlineStr"><is><t>${escapeText(value)}</t></is></c>`
}

/** Sheet name `Sheet1` (the phone test grid's sheet), single sheet. */
export async function linkWorkbook(
  cells: Record<string, LinkCell>,
  links: readonly LinkSpec[],
): Promise<Uint8Array> {
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '</Types>',
  )
  zip.file(
    '_rels/.rels',
    `${XML}<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${RELS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  )
  zip.file(
    'xl/workbook.xml',
    `${XML}<workbook xmlns="${MAIN}" xmlns:r="${RELS}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `${XML}<Relationships xmlns="${PKG}">` +
      `<Relationship Id="rId1" Type="${RELS}/worksheet" Target="worksheets/sheet1.xml"/>` +
      `<Relationship Id="rId2" Type="${RELS}/styles" Target="styles.xml"/></Relationships>`,
  )
  zip.file(
    'xl/styles.xml',
    `${XML}<styleSheet xmlns="${MAIN}"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>` +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
  )
  const rows = new Map<number, [number, string][]>()
  for (const [address, value] of Object.entries(cells)) {
    const { row, column } = parseAddress(address)
    const list = rows.get(row) ?? []
    list.push([column, cellXml(address, value)])
    rows.set(row, list)
  }
  const elements: string[] = []
  const relationships: string[] = []
  for (const link of links) {
    const extra = link.extra ?? ''
    if (link.target.startsWith('#')) {
      elements.push(
        `<hyperlink ref="${link.ref}" location="${escapeAttribute(link.target.slice(1))}"${extra}/>`,
      )
      continue
    }
    const id = `rId${relationships.length + 1}`
    elements.push(`<hyperlink ref="${link.ref}" r:id="${id}"${extra}/>`)
    relationships.push(
      `<Relationship Id="${id}" Type="${RELS}/hyperlink" Target="${escapeAttribute(link.target)}" TargetMode="External"/>`,
    )
  }
  zip.file(
    'xl/worksheets/sheet1.xml',
    `${XML}<worksheet xmlns="${MAIN}" xmlns:r="${RELS}"><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/><sheetData>` +
      [...rows]
        .sort(([left], [right]) => left - right)
        .map(
          ([row, list]) =>
            `<row r="${row + 1}">${list
              .sort(([left], [right]) => left - right)
              .map(([, xml]) => xml)
              .join('')}</row>`,
        )
        .join('') +
      `</sheetData>${elements.length === 0 ? '' : `<hyperlinks>${elements.join('')}</hyperlinks>`}</worksheet>`,
  )
  if (relationships.length > 0) {
    zip.file(
      'xl/worksheets/_rels/sheet1.xml.rels',
      `${XML}<Relationships xmlns="${PKG}">${relationships.join('')}</Relationships>`,
    )
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}

const unescapeXml = (text: string): string =>
  text
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')

export async function savedSheetXml(bytes: Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync(bytes)
  const file = zip.file('xl/worksheets/sheet1.xml')
  if (!file) throw new Error('saved workbook has no sheet1.xml')
  return file.async('text')
}

export async function savedHyperlinkElements(bytes: Uint8Array): Promise<string[]> {
  const xml = await savedSheetXml(bytes)
  return [...xml.matchAll(/<hyperlink\b[^>]*?\/>/g)].map(([element]) => element)
}

/** `ref` → target of every link in the saved file (internal ones as `#location`). */
export async function savedLinks(bytes: Uint8Array): Promise<Record<string, string>> {
  const zip = await JSZip.loadAsync(bytes)
  const rels = (await zip.file('xl/worksheets/_rels/sheet1.xml.rels')?.async('text')) ?? ''
  const elements = await savedHyperlinkElements(bytes)
  const found: Record<string, string> = {}
  for (const element of elements) {
    const attribute = (name: string): string | undefined => {
      const match = new RegExp(`\\s${name}="([^"]*)"`).exec(element)
      return match?.[1] === undefined ? undefined : unescapeXml(match[1])
    }
    const ref = attribute('ref')
    if (ref === undefined) continue
    const id = attribute('r:id')
    const target = id
      ? unescapeXml(new RegExp(`Id="${id}"[^>]*Target="([^"]*)"`).exec(rels)?.[1] ?? 'no target')
      : `#${attribute('location') ?? ''}`
    if (found[ref] !== undefined) throw new Error(`two links on ${ref}`)
    found[ref] = target
  }
  return found
}

/** A column's cell texts in the saved file, row by row (1-based row → value). */
export async function savedColumnValues(
  bytes: Uint8Array,
  column: string,
): Promise<Record<number, string>> {
  const xml = await savedSheetXml(bytes)
  const out: Record<number, string> = {}
  for (const match of xml.matchAll(
    new RegExp(`<c r="${column}(\\d+)"[^>]*?(?:\\st="([^"]*)")?[^>]*>(.*?)</c>`, 'g'),
  )) {
    const row = Number(match[1])
    const inner = match[3] ?? ''
    const text = /<t[^>]*>(.*?)<\/t>/.exec(inner)?.[1]
    const value = /<v>(.*?)<\/v>/.exec(inner)?.[1]
    out[row] = unescapeXml(text ?? value ?? '')
  }
  return out
}
