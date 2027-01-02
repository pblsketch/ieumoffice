/** The sizes of a chart's text read off its model. Writing them is `chart-text-xml.ts`. */
import type { ChartModel } from './chart'
import { CHART_TEXT_PARTS, type ChartTextPart, type ChartTextSizes } from './chart-text-xml'

export * from './chart-text-xml'

/** The parts with text the chart shows. */
export function chartTextPartsOf(model: ChartModel): ChartTextPart[] {
  const { catAxis, valAxis } = model
  const isBare = model.kind === 'pie' || model.kind === 'treemap' || model.kind === 'sunburst'
  const shown = (axis: typeof catAxis) => !isBare && !axis?.hidden && !axis?.tickLblHidden
  const has: Record<ChartTextPart, boolean> = {
    title: !!model.title,
    // a radar chart has no room for axis titles, and shows none
    catAxisTitle: model.kind !== 'radar' && !!catAxis?.title && !catAxis.hidden,
    valAxisTitle: model.kind !== 'radar' && !!valAxis?.title && !valAxis.hidden,
    catAxis: shown(catAxis),
    // a funnel has no value axis, and a surface seen from above has it end on
    valAxis: shown(valAxis) && model.kind !== 'funnel' && (!model.surface || model.surface.threeD),
    legend: !!model.legendPos,
    dataLabels: !!model.dataLabels,
    dataTable: !!model.dataTable,
  }
  return CHART_TEXT_PARTS.filter((part) => has[part])
}

/** The sizes the chart part states itself; what it leaves to its defaults is not in here. */
export function chartTextSizes(model: ChartModel): ChartTextSizes {
  const stated: Record<ChartTextPart, number | undefined> = {
    title: model.titlePt,
    catAxisTitle: model.catAxis?.titleSizePt,
    valAxisTitle: model.valAxis?.titleSizePt,
    catAxis: model.catAxis?.labelSizePt,
    valAxis: model.valAxis?.labelSizePt,
    legend: model.legendPt,
    dataLabels: model.dataLabelPt,
    dataTable: model.dataTable?.sizePt,
  }
  return Object.fromEntries(Object.entries(stated).filter(([, pt]) => pt !== undefined))
}
