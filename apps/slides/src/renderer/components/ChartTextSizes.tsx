/**
 * The sizes of a chart's text, as the Chart Design tab offers them: one field for each part the
 * chart shows, and two buttons that take all of them a step up or down. Setting a size leaves the
 * rest of the chart as it is, a chart from another program too.
 */
import { useEffect, useRef, useState } from 'react'
import type { ChartTextPart, ChartTextSizes } from '@genoffice/pptx-engine'
import {
  CHART_TEXT_PARTS,
  MAX_CHART_TEXT_PT,
  MIN_CHART_TEXT_PT,
} from '@genoffice/pptx-engine/chart-text-size'
import { stepFontSizePt } from '@genoffice/pptx-ops/font-size'
import { useI18n, type StringKey } from '../i18n/locale'
import { IconGrowFont, IconShrinkFont } from './icons'

const PART_LABEL: Record<ChartTextPart, StringKey> = {
  title: 'ribbonChartTitle',
  catAxisTitle: 'ribbonCatAxisTitle',
  valAxisTitle: 'ribbonValAxisTitle',
  catAxis: 'ribbonCatAxisText',
  valAxis: 'ribbonValAxisText',
  legend: 'ribbonLegend',
  dataLabels: 'ribbonDataLabels',
  dataTable: 'ribbonDataTable',
}

const clampPt = (pt: number) => Math.min(MAX_CHART_TEXT_PT, Math.max(MIN_CHART_TEXT_PT, pt))

/** Every size the chart shows, one step of PowerPoint's ladder up or down */
export const steppedSizes = (sizes: ChartTextSizes, dir: 1 | -1): ChartTextSizes =>
  Object.fromEntries(
    Object.entries(sizes).map(([part, pt]) => [part, clampPt(stepFontSizePt(pt, dir))]),
  )

/** What was typed as a size: a comma is a decimal point, kept to a tenth; null for no number */
export function typedSize(text: string): number | null {
  const pt = parseFloat(text.replace(',', '.'))
  return Number.isFinite(pt) ? clampPt(Math.round(pt * 10) / 10) : null
}

export function ChartTextSizesPanel({
  sizes,
  onChange,
}: {
  sizes: ChartTextSizes
  onChange: (sizes: ChartTextSizes) => void
}) {
  const { t } = useI18n()
  const panel = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState<{ part: ChartTextPart; text: string } | null>(null)
  // a press outside closes the panel before the field in it is left, and what was typed would go
  // with it: leave the field first
  useEffect(() => {
    const leaveField = (e: MouseEvent) => {
      const field = document.activeElement
      if (panel.current?.contains(field) && !panel.current.contains(e.target as Node))
        (field as HTMLElement).blur()
    }
    window.addEventListener('mousedown', leaveField, true)
    return () => window.removeEventListener('mousedown', leaveField, true)
  }, [])
  const commit = (part: ChartTextPart) => {
    if (draft?.part !== part) return
    const pt = typedSize(draft.text)
    setDraft(null)
    if (pt !== null && pt !== sizes[part]) onChange({ [part]: pt })
  }
  return (
    <div ref={panel} className="rb-chart-sizes">
      <div className="rb-row">
        <button className="rb-icon" onClick={() => onChange(steppedSizes(sizes, 1))}>
          <IconGrowFont size={18} />
          {t('ribbonGrowFont')}
        </button>
        <button className="rb-icon" onClick={() => onChange(steppedSizes(sizes, -1))}>
          <IconShrinkFont size={18} />
          {t('ribbonShrinkFont')}
        </button>
      </div>
      <div className="rb-drop-title">{t('ribbonFontSizeTip')}</div>
      {CHART_TEXT_PARTS.filter((part) => sizes[part] !== undefined).map((part) => (
        <label key={part} className="rb-row rb-chart-size">
          <span>{t(PART_LABEL[part])}</span>
          <input
            className="rb-input-sm"
            inputMode="decimal"
            value={draft?.part === part ? draft.text : String(sizes[part])}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setDraft({ part, text: e.target.value })}
            onBlur={() => commit(part)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit(part)
              else if (e.key === 'Escape') setDraft(null)
            }}
          />
        </label>
      ))}
    </div>
  )
}
