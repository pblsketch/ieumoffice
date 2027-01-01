/**
 * The sizes of a chart's text, element by element: the title, the axes and their titles, the
 * legend, the data labels and the data table. They are written into the chart part where
 * PowerPoint has them (`sz` of the element's own default run) and nothing else of the part
 * changes, so a chart from another program keeps what this app does not model.
 */
import type { ChartModel } from './chart'

/** The parts of a chart whose text has a size of its own. */
export const CHART_TEXT_PARTS = [
  'title',
  'catAxisTitle',
  'valAxisTitle',
  'catAxis',
  'valAxis',
  'legend',
  'dataLabels',
  'dataTable',
] as const

export type ChartTextPart = (typeof CHART_TEXT_PARTS)[number]

/** In points */
export type ChartTextSizes = Partial<Record<ChartTextPart, number>>

export const MIN_CHART_TEXT_PT = 1
export const MAX_CHART_TEXT_PT = 400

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

/** Every `<c:tag>` of a part, whole. None of the tags asked for here holds one of its own kind. */
const elements = (tag: string) => new RegExp(`<c:(${tag})(?:\\s[^>]*)?(?:/>|>.*?</c:\\1>)`, 'gs')

const withSize = (tag: string, sz: number): string =>
  /\ssz="[^"]*"/.test(tag)
    ? tag.replace(/\ssz="[^"]*"/, ` sz="${sz}"`)
    : tag.replace(/^<[\w:]+/, `$& sz="${sz}"`)

/** A c:txPr or c:rich at `sz`: the default run of every paragraph, and the runs that say their own. */
const sizedText = (text: string, sz: number): string =>
  text
    // a paragraph without properties has nowhere to say it yet
    .replace(/<a:p\/>/g, '<a:p></a:p>')
    .replace(/<a:pPr\b([^>]*)\/>/g, '<a:pPr$1></a:pPr>')
    .replace(/<a:p>(?!\s*<a:pPr\b)/g, '<a:p><a:pPr></a:pPr>')
    .replace(/<a:pPr\b[^>]*>.*?<\/a:pPr>/gs, (pPr) =>
      pPr.includes('<a:defRPr')
        ? pPr
        : pPr.replace(/(?:<a:extLst>.*<\/a:extLst>)?<\/a:pPr>$/s, '<a:defRPr/>$&'),
    )
    .replace(/<a:defRPr\b[^>]*>/g, (tag) => withSize(tag, sz))
    .replace(/<a:(?:rPr|endParaRPr)\b[^>]*\ssz="[^>]*>/g, (tag) => withSize(tag, sz))

const newText = (sz: number): string =>
  `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${sz}"/></a:pPr>` +
  '<a:endParaRPr lang="en-US"/></a:p></c:txPr>'

/** Everything after an element's text, by the schema. */
const TAIL = {
  /** c:title, c:legend, c:dTable: the extension list only */
  end: /(?:<c:extLst>(?:(?!<c:extLst>).)*<\/c:extLst>)?<\/c:\w+>$/s,
  axis: /<c:crossAx\b.*$/s,
  labels:
    /(?:<c:(?:dLblPos|showLegendKey|showVal|showCatName|showSerName|showPercent|showBubbleSize|separator|showLeaderLines|leaderLines|extLst)\b.*)?<\/c:dLbls>$/s,
}

/**
 * The element with all of its text at `sz`, given a text of its own in front of `tail` when it
 * has none. `member` names what stands in it with a text that is not its own: that text is set
 * with it, an axis's title is left alone.
 */
function sized(xml: string, sz: number, tail: RegExp, member?: string): string {
  const empty = /^<(c:\w+)[^>]*\/>$/.exec(xml)
  if (empty) return `<${empty[1]}>${newText(sz)}</${empty[1]}>`
  const resize = (part: string) =>
    part.replace(elements('txPr|rich'), (text) => sizedText(text, sz))
  const members: string[] = []
  const own = member
    ? xml.replace(elements(member), (found) => {
        members.push(member === 'title' ? found : resize(found))
        return '<held/>'
      })
    : xml
  const withText = /<c:(?:txPr|rich)[\s>]/.test(own)
    ? resize(own)
    : own.replace(tail, (rest) => newText(sz) + rest)
  return withText.replace(/<held\/>/g, () => members.shift()!)
}

/** The chart part with its text at these sizes; what the chart does not have is passed over. */
export function withChartTextSizes(xml: string, sizes: ChartTextSizes): string {
  const plotAt = xml.indexOf('<c:plotArea')
  if (plotAt < 0) return xml
  const resize = (
    within: string,
    tag: string,
    part: ChartTextPart,
    tail: RegExp,
    member?: string,
  ) => {
    const pt = sizes[part]
    if (pt === undefined) return within
    return within.replace(elements(tag), (found) =>
      sized(found, Math.round(pt * 100), tail, member),
    )
  }
  // the x values of an X Y chart stand on a second value axis
  const isXY = !/<c:(?:cat|date)Ax[\s>]/.test(xml)
  const body = xml
    .slice(plotAt)
    .replace(elements('(?:cat|date|ser|val)Ax'), (axis, tag: string) => {
      const isCategory = tag !== 'valAx' || (isXY && /<c:axPos val="[bt]"/.test(axis))
      const titled = resize(axis, 'title', isCategory ? 'catAxisTitle' : 'valAxisTitle', TAIL.end)
      return resize(titled, tag, isCategory ? 'catAxis' : 'valAxis', TAIL.axis, 'title')
    })
  const isLabelled = (labels: string) =>
    !/<c:delete(?:\s+val="(?:1|true)")?\s*\/>/.test(labels.replace(elements('dLbl'), ''))
  const labelled = body.replace(elements('dLbls'), (labels) =>
    isLabelled(labels) ? resize(labels, 'dLbls', 'dataLabels', TAIL.labels, 'dLbl') : labels,
  )
  const legend = resize(labelled, 'legend', 'legend', TAIL.end, 'legendEntry')
  return (
    // the chart's own title stands before the plot, an axis's within it
    resize(xml.slice(0, plotAt), 'title', 'title', TAIL.end) +
    resize(legend, 'dTable', 'dataTable', TAIL.end)
  )
}

/** Every `<cx:tag>` of a part of the 2014 extension, whole. */
const cxElements = (tag: string) =>
  new RegExp(`<cx:(${tag})(?:\\s[^>]*)?(?:/>|>.*?</cx:\\1>)`, 'gs')

/**
 * A cx:txPr or cx:rich at `sz`. These charts are drawn from the runs, and from the end of a
 * paragraph that has none: the paragraph's default run, which the older charts go by, is passed
 * over (PowerPoint, measured).
 */
const sizedCxText = (text: string, sz: number): string =>
  text
    .replace(/<a:p\/>/g, '<a:p></a:p>')
    .replace(/<a:r>(?!\s*<a:rPr\b)/g, '<a:r><a:rPr/>')
    .replace(/<a:p>(?:(?!<a:endParaRPr\b|<\/a:p>).)*<\/a:p>/gs, (p) =>
      p.replace(/<\/a:p>$/, '<a:endParaRPr lang="en-US"/></a:p>'),
    )
    .replace(/<a:(?:rPr|endParaRPr|defRPr)\b[^>]*>/g, (tag) => withSize(tag, sz))

const newCxText = (sz: number): string =>
  `<cx:txPr><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-US" sz="${sz}"/></a:p></cx:txPr>`

/** What follows the text in each element, by the schema. */
const CX_TAIL = {
  end: /(?:<cx:extLst>(?:(?!<cx:extLst>).)*<\/cx:extLst>)?<\/cx:\w+>$/s,
  labels:
    /(?:<cx:(?:visibility|separator|dataLabel|dataLabelHidden|extLst)\b.*)?<\/cx:dataLabels>$/s,
}

function sizedCx(xml: string, sz: number, tail: RegExp, member?: string): string {
  const empty = /^<(cx:\w+)([^>]*?)\s*\/>$/.exec(xml)
  if (empty) return `<${empty[1]}${empty[2]}>${newCxText(sz)}</${empty[1]}>`
  const resize = (part: string) =>
    part.replace(cxElements('txPr|rich'), (text) => sizedCxText(text, sz))
  const members: string[] = []
  const own = member
    ? xml.replace(cxElements(member), (found) => {
        members.push(member === 'title' ? found : resize(found))
        return '<held/>'
      })
    : xml
  const withText = /<cx:(?:txPr|rich)[\s>]/.test(own)
    ? resize(own)
    : own.replace(tail, (rest) => newCxText(sz) + rest)
  return withText.replace(/<held\/>/g, () => members.shift()!)
}

/** `withChartTextSizes` for a chart part of the 2014 extension. */
export function withChartexTextSizes(xml: string, sizes: ChartTextSizes): string {
  const plotAt = xml.indexOf('<cx:plotArea>')
  if (plotAt < 0) return xml
  const resize = (
    within: string,
    tag: string,
    part: ChartTextPart,
    tail: RegExp,
    member?: string,
  ) => {
    const pt = sizes[part]
    if (pt === undefined) return within
    return within.replace(cxElements(tag), (found) =>
      sizedCx(found, Math.round(pt * 100), tail, member),
    )
  }
  const plot = xml.slice(plotAt).replace(cxElements('axis'), (axis) => {
    const isCategory = axis.includes('<cx:catScaling')
    const titled = resize(axis, 'title', isCategory ? 'catAxisTitle' : 'valAxisTitle', CX_TAIL.end)
    return resize(titled, 'axis', isCategory ? 'catAxis' : 'valAxis', CX_TAIL.end, 'title')
  })
  const labelled = resize(plot, 'dataLabels', 'dataLabels', CX_TAIL.labels, 'dataLabel')
  return (
    resize(xml.slice(0, plotAt), 'title', 'title', CX_TAIL.end) +
    resize(labelled, 'legend', 'legend', CX_TAIL.end)
  )
}
