/**
 * Checking the cells of a chart against the material of the conversation:
 * every value needs a quote that names its category (and its series when
 * there are several) and states the value with its unit, unless the chart
 * held the same value for the same pair when the conversation started.
 */
import { describe, expect, it } from 'vitest'
import {
  formatInfographicChartProblems,
  verifyInfographicChart,
  type InfographicChartData,
  type InfographicChartStart,
  type InfographicChartVerification,
  type InfographicSourceText,
} from '../src/infographics/index'

const SOURCES: InfographicSourceText[] = [
  { name: 'User request', text: '지역별 매출: 서울 45억, 부산 25억, 대구 18억. 대전 비중 12%.' },
  {
    name: 'report.pptx',
    text: '2023년 서울 40억, 2024년 서울 45억. 2023년 부산 22억, 2024년 부산 25억.',
  },
  { name: 'Open deck', text: '인천 ￼ 30억' },
]

function oneSeries(values: Array<number | null>, evidence?: string[], unit = '억') {
  return {
    categories: ['서울', '부산'],
    unit,
    series: [{ name: '매출', values, ...(evidence ? { evidence } : {}) }],
  } satisfies InfographicChartData
}

const BY_YEAR: InfographicChartData = {
  categories: ['서울', '부산'],
  unit: '억',
  series: [
    { name: '2023년', values: [40, 22], evidence: ['2023년 서울 40억', '2023년 부산 22억'] },
    { name: '2024년', values: [45, 25], evidence: ['2024년 서울 45억', '2024년 부산 25억'] },
  ],
}

function problems(result: InfographicChartVerification) {
  if (result.ok) throw new Error('expected problems')
  return result.problems
}

function cell(result: InfographicChartVerification, series: number, category: number): string {
  return problems(result)
    .filter((p) => p.series === series && p.category === category)
    .map((p) => p.reason)
    .join('\n')
}

describe('verifyInfographicChart: evidence', () => {
  it('passes cells whose quotes name the category and state the value with its unit', () => {
    const result = verifyInfographicChart(oneSeries([45, 25], ['서울 45억', '부산 25억']), SOURCES)
    // both sources state these quotes, so both back the chart
    expect(result).toEqual({ ok: true, sources: ['User request', 'report.pptx'] })
    const daejeon: InfographicChartData = {
      categories: ['대전'],
      unit: '%',
      series: [{ name: '비중', values: [12], evidence: ['대전 비중 12%'] }],
    }
    expect(verifyInfographicChart(daejeon, SOURCES)).toEqual({
      ok: true,
      sources: ['User request'],
    })
  })

  it('rejects a cell without a quote', () => {
    const result = verifyInfographicChart(oneSeries([45, 25]), SOURCES)
    expect(problems(result)).toHaveLength(2)
    expect(cell(result, 0, 0)).toMatch(/evidence is empty/i)
    const missing = verifyInfographicChart(oneSeries([45, 25], ['서울 45억']), SOURCES)
    expect(problems(missing).map((p) => [p.series, p.category])).toEqual([[0, 1]])
  })

  it('rejects a quote that is not in the material', () => {
    const result = verifyInfographicChart(oneSeries([50, 25], ['서울 50억', '부산 25억']), SOURCES)
    expect(cell(result, 0, 0)).toMatch(/not found in any material/i)
    expect(problems(result)).toHaveLength(1)
  })

  it('rejects a quote that does not name the category', () => {
    const result = verifyInfographicChart(oneSeries([25, 25], ['부산 25억', '부산 25억']), SOURCES)
    expect(cell(result, 0, 0)).toMatch(/does not contain the category "서울"/)
  })

  it('rejects a value the quote does not give', () => {
    const result = verifyInfographicChart(oneSeries([46, 25], ['서울 45억', '부산 25억']), SOURCES)
    expect(cell(result, 0, 0)).toMatch(/gives 45 for this cell, not 46/)
  })

  it('needs the series name in the quote when the chart has several series', () => {
    expect(verifyInfographicChart(BY_YEAR, SOURCES)).toEqual({
      ok: true,
      sources: ['report.pptx'],
    })
    const loose: InfographicChartData = {
      ...BY_YEAR,
      series: [BY_YEAR.series[0]!, { ...BY_YEAR.series[1]!, evidence: ['서울 45억', '부산 25억'] }],
    }
    const result = verifyInfographicChart(loose, SOURCES)
    expect(cell(result, 1, 0)).toMatch(/does not contain the series name "2024년"/)
    expect(cell(result, 1, 1)).toMatch(/does not contain the series name "2024년"/)
    expect(cell(result, 0, 0)).toBe('')
  })

  it('does not need the series name of a chart with one series', () => {
    const result = verifyInfographicChart(oneSeries([45, 25], ['서울 45억', '부산 25억']), SOURCES)
    expect(result.ok).toBe(true)
  })

  it('needs a named series when there are several', () => {
    const unnamed: InfographicChartData = {
      ...BY_YEAR,
      series: [BY_YEAR.series[0]!, { ...BY_YEAR.series[1]!, name: ' ' }],
    }
    expect(cell(verifyInfographicChart(unnamed, SOURCES), 1, 0)).toMatch(/series has no name/i)
  })

  it('checks the unit the value is written with', () => {
    const percent = verifyInfographicChart(
      oneSeries([45, 25], ['서울 45억', '부산 25억'], '%'),
      SOURCES,
    )
    expect(cell(percent, 0, 0)).toMatch(/not with the unit "%"/)
    const none = verifyInfographicChart(
      oneSeries([45, 25], ['서울 45억', '부산 25억'], ''),
      SOURCES,
    )
    expect(cell(none, 0, 0)).toMatch(/unit right after the value \("45억"\)/)
    const perSeries: InfographicChartData = {
      categories: ['대전'],
      unit: '억',
      series: [{ name: '비중', unit: '%', values: [12], evidence: ['대전 비중 12%'] }],
    }
    expect(verifyInfographicChart(perSeries, SOURCES).ok).toBe(true)
  })

  it('never accepts a quote across withheld content', () => {
    const data: InfographicChartData = {
      categories: ['인천'],
      unit: '억',
      series: [{ name: '매출', values: [30], evidence: ['인천 30억'] }],
    }
    expect(cell(verifyInfographicChart(data, SOURCES), 0, 0)).toMatch(/not found/)
    const across = { ...data, series: [{ ...data.series[0]!, evidence: ['인천 ￼ 30억'] }] }
    expect(cell(verifyInfographicChart(across, SOURCES), 0, 0)).toMatch(/withheld/i)
  })

  it('needs no quote for a gap', () => {
    const result = verifyInfographicChart(oneSeries([45, null], ['서울 45억']), SOURCES)
    expect(result.ok).toBe(true)
  })
})

describe('verifyInfographicChart: the chart as the conversation started', () => {
  const START: InfographicChartStart = {
    categories: ['서울', '부산'],
    series: [{ name: '매출', values: [45, 25] }],
  }

  it('passes a cell that keeps the value of the same series and category', () => {
    expect(verifyInfographicChart(oneSeries([45, 25]), SOURCES, START)).toEqual({
      ok: true,
      sources: [],
    })
    // the order of categories does not matter, the pair does
    const reordered: InfographicChartData = {
      categories: ['부산', '서울'],
      unit: '억',
      series: [{ name: '매출', values: [25, 45] }],
    }
    expect(verifyInfographicChart(reordered, SOURCES, START).ok).toBe(true)
  })

  it('passes a chart whose rows and columns were swapped', () => {
    const start: InfographicChartStart = {
      categories: ['2023년', '2024년'],
      series: [
        { name: '서울', values: [40, 45] },
        { name: '부산', values: [22, 25] },
      ],
    }
    const swapped: InfographicChartData = {
      categories: ['서울', '부산'],
      unit: '억',
      series: [
        { name: '2023년', values: [40, 22] },
        { name: '2024년', values: [45, 25] },
      ],
    }
    expect(verifyInfographicChart(swapped, SOURCES, start).ok).toBe(true)
  })

  it('does not pass a value taken from another cell or another series', () => {
    const moved = verifyInfographicChart(oneSeries([25, 25]), SOURCES, START)
    expect(problems(moved).map((p) => [p.series, p.category])).toEqual([[0, 0]])
    const otherSeries: InfographicChartData = {
      categories: ['서울', '부산'],
      unit: '억',
      series: [{ name: '비용', values: [45, 25] }],
    }
    expect(problems(verifyInfographicChart(otherSeries, SOURCES, START))).toHaveLength(2)
  })

  it('rejects a renamed category without a quote', () => {
    const renamed: InfographicChartData = {
      categories: ['서울특별시', '부산'],
      unit: '억',
      series: [{ name: '매출', values: [45, 25] }],
    }
    const result = verifyInfographicChart(renamed, SOURCES, START)
    expect(problems(result).map((p) => [p.series, p.category])).toEqual([[0, 0]])
    expect(cell(result, 0, 0)).toMatch(/evidence is empty/i)
  })

  it('still checks a changed value against its quote', () => {
    const changed = verifyInfographicChart(oneSeries([45, 30], ['', '부산 25억']), SOURCES, START)
    expect(cell(changed, 0, 1)).toMatch(/gives 25 for this cell, not 30/)
  })

  it('does not pass a pair that was ambiguous at the start', () => {
    const start: InfographicChartStart = {
      categories: ['서울', '서울'],
      series: [{ name: '매출', values: [45, 50] }],
    }
    const result = verifyInfographicChart(oneSeries([45, null]), SOURCES, start)
    expect(problems(result).map((p) => [p.series, p.category])).toEqual([[0, 0]])
  })
})

describe('verifyInfographicChart: shape', () => {
  it('rejects series whose values do not match the categories, and numbers that are not finite', () => {
    const short = verifyInfographicChart(oneSeries([45]), SOURCES)
    expect(problems(short)[0]).toMatchObject({ series: 0, category: null })
    expect(problems(short)[0]!.reason).toMatch(/1 values? for 2 categories/)
    const infinite = verifyInfographicChart(oneSeries([45, Infinity], ['서울 45억', '']), SOURCES)
    expect(cell(infinite, 0, 1)).toMatch(/finite number/)
    const evidence = verifyInfographicChart(oneSeries([45, 25], ['서울 45억']), SOURCES)
    expect(problems(evidence).every((p) => p.category !== null)).toBe(true)
    const tooMany = verifyInfographicChart(oneSeries([45, 25], ['a', 'b', 'c']), SOURCES)
    expect(problems(tooMany)[0]).toMatchObject({ series: 0, category: null })
  })

  it('rejects a chart without categories or series', () => {
    const empty = verifyInfographicChart({ categories: [], series: [] }, SOURCES)
    expect(problems(empty)[0]).toMatchObject({ series: null, category: null })
  })
})

describe('formatInfographicChartProblems', () => {
  it('names each cell by position and name for the model', () => {
    const data = oneSeries([46, 25], ['서울 45억', '부산 25억'])
    const result = verifyInfographicChart(data, SOURCES)
    const text = formatInfographicChartProblems(problems(result), data)
    expect(text).toBe(
      '- series[0] "매출", categories[0] "서울": The evidence gives 45 for this cell, not 46.',
    )
    expect(
      formatInfographicChartProblems(
        [
          { series: null, category: null, reason: 'Chart.' },
          { series: 0, category: null, reason: 'Series.' },
        ],
        data,
      ),
    ).toBe('- chart: Chart.\n- series[0] "매출": Series.')
  })
})
