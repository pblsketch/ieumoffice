/**
 * Checks the cells of a chart (a PowerPoint chart's data, say) against the
 * material the conversation was allowed to read. Each value is read the way
 * a request's row is (see `verifyInfographicRequest`): its quote must be in
 * the material word for word, and the category, the series name (when the
 * chart has several series), the value and its unit must all be found in
 * that one quote. A value the chart already held for the same pair when the
 * conversation started needs no quote.
 */
import type { InfographicRow } from './request'
import { matchForm } from './text'
import { quoteProblems, type EvidenceTerms, type InfographicSourceText } from './verify'
import { WITHHELD_MARK } from './align'

export interface InfographicChartSeries {
  name: string
  /** One per category; null is a gap and needs no evidence. */
  values: readonly (number | null)[]
  /** The quote for each value, parallel to `values`; a missing entry is an empty quote. */
  evidence?: readonly string[]
  /** The unit of this series' values, when it differs from the chart's. */
  unit?: string
}

/** The chart's data after every requested change is applied. */
export interface InfographicChartData {
  categories: readonly string[]
  series: readonly InfographicChartSeries[]
  /** The unit the values are written with in the material, such as "%" or "억"; empty when none. */
  unit?: string
}

/** The same chart's data when the conversation started. */
export interface InfographicChartStart {
  categories: readonly string[]
  series: readonly { name: string; values: readonly (number | null)[] }[]
}

export interface InfographicChartProblem {
  /** Index into the data's series, or null for the whole chart. */
  series: number | null
  /** Index into the data's categories, or null for the whole series or chart. */
  category: number | null
  /** An English sentence for the model to act on, not a screen text. */
  reason: string
}

export type InfographicChartVerification =
  | {
      ok: true
      /** Names of the material that backs at least one cell, in the order given. */
      sources: string[]
    }
  | { ok: false; problems: InfographicChartProblem[] }

const CELL_TERMS: EvidenceTerms = {
  item: 'cell',
  label: 'category',
  period: 'series name',
  unitHome: "the chart's unit",
}

const pairKey = (series: string, category: string) =>
  `${matchForm(series)}\u0000${matchForm(category)}`

/** The start chart's values by (series, category); a pair it holds twice with different values is ambiguous (NaN). */
function startValues(start: InfographicChartStart | undefined): Map<string, number> {
  const out = new Map<string, number>()
  if (!start) return out
  for (const series of start.series)
    start.categories.forEach((category, i) => {
      const value = series.values[i]
      if (typeof value !== 'number' || !Number.isFinite(value)) return
      const key = pairKey(series.name, category)
      const known = out.get(key)
      out.set(key, known === undefined || known === value ? value : NaN)
    })
  return out
}

function shapeProblems(data: InfographicChartData): InfographicChartProblem[] {
  const out: InfographicChartProblem[] = []
  if (data.categories.length === 0)
    out.push({ series: null, category: null, reason: 'The chart has no categories.' })
  if (data.series.length === 0)
    out.push({ series: null, category: null, reason: 'The chart has no series.' })
  data.series.forEach((series, i) => {
    const count = data.categories.length
    if (series.values.length !== count)
      out.push({
        series: i,
        category: null,
        reason: `The series has ${series.values.length} values for ${count} categories; give one value (or null for a gap) per category.`,
      })
    if (series.evidence && series.evidence.length > series.values.length)
      out.push({
        series: i,
        category: null,
        reason: `The series has ${series.evidence.length} quotes for ${series.values.length} values; give at most one quote per value.`,
      })
    series.values.forEach((value, j) => {
      if (value !== null && (typeof value !== 'number' || !Number.isFinite(value)))
        out.push({
          series: i,
          category: j,
          reason: 'The value must be a finite number, or null for a gap.',
        })
    })
  })
  return out
}

/**
 * Checks every cell of `data` against `sources`.
 *
 * - A null value (a gap) needs nothing.
 * - A value equal to the one `start` held for the same (series name,
 *   category) pair passes without a quote, and so does one equal to the
 *   value `start` held for the swapped pair (category as series, series as
 *   category), as after swapping rows and columns. Names are compared in
 *   `matchForm`. A pair `start` held twice with different values does not
 *   pass this way, nor does the same value at another pair.
 * - Any other value needs its quote. The quote must occur in a source and
 *   must not hold a withheld mark; it must contain the category, the series
 *   name when the chart has more than one series, and the unit (the series'
 *   own, else the chart's), and must pair the value with them by the rules
 *   of `verifyInfographicRequest`.
 *
 * So a category renamed by the request makes a new pair that needs a quote
 * unless `start` held it already.
 */
export function verifyInfographicChart(
  data: InfographicChartData,
  sources: readonly InfographicSourceText[],
  start?: InfographicChartStart,
): InfographicChartVerification {
  const shape = shapeProblems(data)
  if (shape.length > 0) return { ok: false, problems: shape }

  const before = startValues(start)
  const material = sources.map((source) => ({ name: source.name, form: matchForm(source.text) }))
  const several = data.series.length > 1
  const problems: InfographicChartProblem[] = []
  const used = new Set<string>()

  data.series.forEach((series, i) => {
    const seriesName = several ? series.name : ''
    data.categories.forEach((category, j) => {
      const value = series.values[j]!
      if (value === null) return
      if (before.get(pairKey(series.name, category)) === value) return
      if (before.get(pairKey(category, series.name)) === value) return
      const add = (reason: string) => problems.push({ series: i, category: j, reason })

      const quote = series.evidence?.[j] ?? ''
      const evidence = matchForm(quote)
      if (evidence === '')
        return add(
          'The evidence is empty; quote the passage of the provided material that states this cell.',
        )
      if (evidence.includes(WITHHELD_MARK))
        return add(
          'The evidence runs across withheld content; quote a passage that holds the whole cell without it.',
        )
      const names = material.filter((m) => m.form.includes(evidence)).map((m) => m.name)
      if (names.length === 0)
        return add(
          "The evidence is not found in any material of this conversation; quote it word for word from the user's messages, a document read, an attachment or a search result.",
        )
      if (matchForm(category) === '')
        return add('The category has no name, so its value cannot be found in the evidence.')
      if (several && matchForm(series.name) === '')
        return add(
          'The series has no name, so its values cannot be told apart from the other series in the evidence.',
        )
      const row: InfographicRow = {
        label: category,
        text: '',
        value,
        unit: series.unit ?? data.unit ?? '',
        period: seriesName,
        evidence: quote,
      }
      const reasons = quoteProblems(row, evidence, CELL_TERMS)
      reasons.forEach(add)
      if (reasons.length === 0) for (const name of names) used.add(name)
    })
  })

  if (problems.length > 0) return { ok: false, problems }
  const ordered = [...new Set(material.map((m) => m.name))].filter((name) => used.has(name))
  return { ok: true, sources: ordered }
}

/** The problems as lines for the model, each naming the series and category by position and name. */
export function formatInfographicChartProblems(
  problems: readonly InfographicChartProblem[],
  data: InfographicChartData,
): string {
  return problems
    .map((problem) => {
      const where: string[] = []
      if (problem.series !== null)
        where.push(
          `series[${problem.series}] ${JSON.stringify(data.series[problem.series]?.name ?? '')}`,
        )
      if (problem.category !== null)
        where.push(
          `categories[${problem.category}] ${JSON.stringify(data.categories[problem.category] ?? '')}`,
        )
      return `- ${where.length > 0 ? where.join(', ') : 'chart'}: ${problem.reason}`
    })
    .join('\n')
}
