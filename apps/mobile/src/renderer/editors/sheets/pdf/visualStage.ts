/**
 * The floating objects of a sheet for its PDF, drawn by the desktop's own code
 * without touching the grid.
 *
 * On the desktop the objects are already on the grid and the print layout
 * copies them from there. The phone's grid holds only pictures, and putting
 * more on it, even for a moment, would go through the grid's commands (undo,
 * unsaved changes) and could be left half done. So the desktop's installer
 * (`installWorkbookVisuals`) is handed a grid that only answers questions: it
 * works out where each object goes and hands over the component that draws it,
 * and those are drawn in a hidden page of their own, then copied the way the
 * desktop copies them (`snapshotPrintVisuals`).
 */
import { createElement, type ComponentType } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { WorkbookFile } from '../../../../../../sheets/src/shared/desktop-api'
import type { UniverRuntime } from '../../../../../../sheets/src/renderer/univer-state'
import { pcWorkbookVisuals } from '../grid/pcGridModules'
import { drawVisual, type SeenText } from './visualPicture'
import {
  pcPrintVisuals,
  type InstalledVisualFrame,
  type PrintVisual,
  type PrintVisualSnapshot,
} from './pcPrintModules'

type Visual = WorkbookFile['visuals'][number]

/** Longest wait for pictures to arrive from the file. */
const SETTLE_MS = 15_000
const POLL_MS = 40
/** Sizes of a row and a column the grid does not have (yet), px. */
export const DEFAULT_ROW_PX = 20
export const DEFAULT_COLUMN_PX = 64

export interface SheetVisuals {
  readonly snapshot: PrintVisualSnapshot
  /** The text seen in a chart, by the address of its picture. */
  readonly texts: ReadonlyMap<string, VisualText>
  /** Objects that could not be drawn. */
  readonly failed: number
  /** Frees the pictures' bytes; the PDF must be made by then. */
  dispose(): void
}

/** Text of a picture that was drawn here, in px of its box. */
export interface VisualText {
  readonly width: number
  readonly height: number
  readonly texts: readonly SeenText[]
}

interface PlacedVisual {
  readonly frame: InstalledVisualFrame
  readonly component: ComponentType
}

/** What the desktop's installer would put on the sheet, and where; the grid stays as it is. */
export function placeVisuals(
  runtime: UniverRuntime,
  file: Pick<WorkbookFile, 'sessionId'>,
  visuals: readonly Visual[],
  sheetId: string,
): PlacedVisual[] {
  const sheet = runtime.univerAPI.getActiveWorkbook()?.getSheetBySheetId(sheetId)
  if (!sheet || visuals.length === 0) return []
  const components = new Map<string, ComponentType>()
  let rows = sheet.getMaxRows()
  let columns = sheet.getMaxColumns()
  const [realRows, realColumns] = [rows, columns]
  const question = {
    getMaxRows: () => rows,
    getMaxColumns: () => columns,
    // The desktop grows its grid for objects past the data. Here only the answer grows.
    setRowCount: (count: number) => void (rows = count),
    setColumnCount: (count: number) => void (columns = count),
    getRowHeight: (row: number) => (row < realRows ? sheet.getRowHeight(row) : DEFAULT_ROW_PX),
    getColumnWidth: (column: number) =>
      column < realColumns ? sheet.getColumnWidth(column) : DEFAULT_COLUMN_PX,
    getSheet: () => ({
      getConfig: () => ({ rightToLeft: sheet.getSheet().getConfig().rightToLeft }),
    }),
    getRange: () => null,
    addFloatDomToRange: () => null,
  }
  const answers = {
    univerAPI: {
      getActiveWorkbook: () => ({
        getSheetBySheetId: (id: string) => (id === sheetId ? question : null),
      }),
      registerComponent: (key: string, component: ComponentType) => {
        components.set(key, component)
        return { dispose: () => undefined }
      },
    },
  } as unknown as UniverRuntime
  pcWorkbookVisuals.installWorkbookVisuals(
    answers,
    { sessionId: file.sessionId, visuals: [...visuals] },
    sheetId,
  )
  return pcWorkbookVisuals.installedVisualFrames(sheetId).flatMap((frame) => {
    const component = components.get(`xlsx-${file.sessionId}-${frame.visual.id}`)
    return component ? [{ frame, component }] : []
  })
}

/** Draws `visuals` in a hidden page and copies them for the desktop's print layout. */
export async function snapshotVisuals(
  runtime: UniverRuntime,
  file: Pick<WorkbookFile, 'sessionId'>,
  visuals: readonly Visual[],
  sheetId: string,
): Promise<SheetVisuals> {
  const placed = placeVisuals(runtime, file, visuals, sheetId)
  if (placed.length === 0) {
    return {
      snapshot: { visuals: [], css: '' },
      texts: new Map(),
      failed: visuals.length,
      dispose: () => undefined,
    }
  }
  // As text: read as a style sheet, it would bring the desktop's fonts into the app.
  const { default: desktopCss } =
    await import('../../../../../../sheets/src/renderer/styles.css?raw')
  const iframe = document.createElement('iframe')
  // No scripts run in it; same origin lets the app draw into it and read it.
  iframe.setAttribute('sandbox', 'allow-same-origin')
  iframe.setAttribute('aria-hidden', 'true')
  iframe.tabIndex = -1
  iframe.style.cssText =
    'position:fixed;left:-30000px;top:0;width:1600px;height:1200px;border:0;visibility:hidden;pointer-events:none'
  document.body.appendChild(iframe)
  const roots: Root[] = []
  const urls: string[] = []
  try {
    const stage = iframe.contentDocument
    if (!stage) throw new Error('The hidden page has no document.')
    stage.documentElement.dataset.theme = 'light'
    const style = stage.createElement('style')
    // No fonts of its own: a chart's picture (visualPicture.ts) can only be drawn with the
    // device's fonts, and has to be laid out with the same ones.
    style.textContent = desktopCss.replace(/@font-face\s*\{[^}]*\}/g, '')
    stage.head.appendChild(style)
    const boxes = new Map<string, HTMLElement>()
    for (const { frame, component } of placed) {
      const box = stage.createElement('div')
      box.style.cssText = `position:relative;overflow:hidden;width:${frame.width}px;height:${frame.height}px`
      stage.body.appendChild(box)
      boxes.set(frame.visual.id, box)
      const root = createRoot(box)
      roots.push(root)
      root.render(createElement(component))
    }
    const frames = placed.map(({ frame }) => frame)
    await pcPrintVisuals.settleVisualNodes(stage, frames)
    await picturesArrived(stage)
    await shortenPictures(stage, urls)
    await chartsSettled(stage)
    const snapshot = pcPrintVisuals.snapshotPrintVisuals(stage, frames)
    const texts = new Map<string, VisualText>()
    const drawn: PrintVisual[] = []
    for (const visual of snapshot.visuals) {
      const box = boxes.get(visual.id)
      const { kind } = frames.find((frame) => frame.visual.id === visual.id)?.visual ?? {}
      if (kind === 'image' || !box) {
        drawn.push(visual)
        continue
      }
      try {
        const { picture, texts: seen } = await drawVisual(box, visual.widthPx, visual.heightPx)
        const url = URL.createObjectURL(picture)
        urls.push(url)
        texts.set(url, { width: visual.widthPx, height: visual.heightPx, texts: seen })
        drawn.push({
          ...visual,
          html: `<img style="display:block;width:100%;height:100%" src="${url}">`,
        })
      } catch (reason) {
        console.warn('object left out of the PDF', reason)
      }
    }
    const broken = stage.querySelectorAll('.xlsx-visual-unavailable, .xlsx-visual-loading').length
    return {
      snapshot: { visuals: drawn, css: snapshot.css },
      texts,
      failed: visuals.length - drawn.length + broken,
      dispose: () => urls.splice(0).forEach((url) => URL.revokeObjectURL(url)),
    }
  } catch (reason) {
    urls.forEach((url) => URL.revokeObjectURL(url))
    throw reason
  } finally {
    for (const root of roots) root.unmount()
    iframe.remove()
  }
}

/** Waits until every picture's bytes are here and it knows its size. */
async function picturesArrived(stage: Document): Promise<void> {
  const deadline = Date.now() + SETTLE_MS
  const waiting = () =>
    stage.querySelector('.xlsx-visual-loading') !== null ||
    [...stage.images].some((image) => !image.complete)
  while (waiting() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
  }
}

/** Waits until the charts stop changing: they lay their labels out again once they know their size. */
async function chartsSettled(stage: Document): Promise<void> {
  const charts = [...stage.querySelectorAll('.xlsx-chart')]
  const look = () => charts.map((chart) => chart.outerHTML).join('')
  const deadline = Date.now() + SETTLE_MS
  let before = ''
  for (let now = look(); now !== before && Date.now() < deadline; now = look()) {
    before = now
    await new Promise((resolve) => setTimeout(resolve, POLL_MS * 2))
  }
}

/** Pictures as object URLs: a page's markup holds a picture once more on every page it is on. */
async function shortenPictures(stage: Document, urls: string[]): Promise<void> {
  const known = new Map<string, string>()
  for (const image of stage.images) {
    const src = image.getAttribute('src') ?? ''
    if (!src.startsWith('data:')) continue
    let url = known.get(src)
    if (!url) {
      url = URL.createObjectURL(await (await fetch(src)).blob())
      known.set(src, url)
      urls.push(url)
    }
    image.setAttribute('src', url)
  }
}
