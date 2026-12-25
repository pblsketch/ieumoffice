/**
 * Korean words across the end of a line.
 *
 * Many Korean documents (textbooks, newspapers, letters of offices) break a line after any
 * syllable, also within a word, and others only between words. A PDF does not say which: the space
 * of a word that ends with its line is not in the file. Taken for a space, the breaks of the first
 * kind cut every other word in two, which is read aloud as it looks.
 *
 * So each break gets a score from the two syllables beside it, from the rest of the page (is the
 * pair, or the word, found elsewhere?) and from the length of the parts. The page as a whole then
 * tells which kind it is: a page that breaks between words has next to no break that looks like the
 * middle of one. Only on the other kind are parts put together.
 *
 * The numbers were counted in the Korean text of this repository and in articles of the Korean
 * Wikipedia, set to a measure and broken both ways. Of breaks anywhere they get 87 % right in stories
 * and 92 % in articles, school papers and manuals; a space each time is right for about 40 %.
 */

/**
 * Syllables that stand more at the end of a word than within it (4: about 50 times as often), or the
 * other way round (below 0). What is not listed says little.
 */
const AT_END: readonly (readonly [number, string])[] = [
  [4, '께를며및은을'],
  [3, '는던와의첫할'],
  [2, '게과된든로른'],
  [1, '가고년도두만면서야에이터한해후히'],
  [
    -1,
    '개건계관교구글내다단대독동또리립마명목물미반부분산상생선성세소스신아양역열요용우원위임자재저적전점정제집창청치크키타토통표학합행현호화회',
  ],
  [
    -2,
    '강거검결경공규끝니달돌들디람루르매모무문민발방배버변복북블비사설순승실알언연영예오외유입작조주처출카코태테패편포프항',
  ],
  [-3, '감걸것김남노레망바베보불습쓰좌참최추클투파피필함협활'],
  [-4, '같까꾸났넘넣높놓누되따렸많맞머메묻므받붙빠슬않았없었였옮으읽있잡졌찾취특페평폴하했허확'],
]
/** The same for the beginning of a word */
const AT_START: readonly (readonly [number, string])[] = [
  [4, '같걸끝넘높뒤따또맞맡및빠쓴않알앞앱없옮읽있잘참찾첫탭'],
  [3, '것김남넣둔등때많못불붙새쓰줄폴확'],
  [2, '감값개검경곳그길노바받발배번변실연열예올중창총최칸큰특파편평프필항활'],
  [
    1,
    '거건결공관글내달대독두말메모목무문미방보복비사선설세수아안영오외위유입저전제조종주쪽차초추출통포표피함',
  ],
  [-1, '게고다도된든들루성어업운음장진집체하할했히'],
  [-2, '과까드라러로리서식용의치킬택터트티'],
  [-3, '니던델랑랜류면습에와족즈험'],
  [-4, '께뀌는란람래램량럼려력련렸령례록론료르른를름린림립며므션쇄았었였으은을져졌째칙'],
]

const tableOf = (rows: readonly (readonly [number, string])[]): ReadonlyMap<string, number> =>
  new Map(rows.flatMap(([weight, syllables]) => [...syllables].map((s) => [s, weight] as const)))
const END = tableOf(AT_END)
const START = tableOf(AT_START)

const HANGUL = /[\uac00-\ud7a3]/
const PAIR = /(?=([\uac00-\ud7a3])( ?)([\uac00-\ud7a3]))/g
const WORDS = /[\uac00-\ud7a3]+/g

export interface LineBreak {
  /** The line that ends, and the one that goes on */
  readonly before: string
  readonly after: string
}

/** What the rest of the page says of pairs of syllables and of words */
class PageWords {
  private readonly joined = new Map<string, number>()
  private readonly apart = new Map<string, number>()
  private readonly whole = new Set<string>()

  constructor(lines: Iterable<string>) {
    for (const line of lines) {
      for (const [, a, space, b] of line.matchAll(PAIR)) {
        const seen = space ? this.apart : this.joined
        seen.set(a! + b!, (seen.get(a! + b!) ?? 0) + 1)
      }
      // The first and the last of a line may be parts of words themselves.
      for (const part of line.split(' ').slice(1, -1)) {
        for (const [word] of part.matchAll(WORDS)) this.whole.add(word)
      }
    }
  }

  /** Above 0: a word ends with the line. Below: it goes on. Null: not between two syllables. */
  score({ before, after }: LineBreak): number | null {
    const head = /[\uac00-\ud7a3]+$/.exec(before)?.[0]
    const tail = /^[\uac00-\ud7a3]+/.exec(after)?.[0]
    if (!head || !tail) return null
    const [last, first] = [head.at(-1)!, tail[0]!]
    const pair = last + first
    const odds = ((this.apart.get(pair) ?? 0) + 0.3) / ((this.joined.get(pair) ?? 0) + 0.7)
    return (
      -0.8 +
      0.9 * ((END.get(last) ?? 0) + (START.get(first) ?? 0)) +
      2.3 * Math.log((odds * 0.7) / 0.3) +
      1.2 * (Number(this.whole.has(head)) + Number(this.whole.has(tail))) +
      0.5 * Math.min(head.length, 8) -
      1.1 * Number(head.length === 1) -
      2.4 * Number(tail.length === 1)
    )
  }
}

/**
 * How much a break with a score up to the first number speaks for a page that breaks anywhere: the
 * logarithm of how much more often such a score comes up there than on one that breaks between words.
 */
const EVIDENCE: readonly (readonly [upTo: number, weight: number])[] = [
  [-6, 7],
  [-4, 4.5],
  [-2, 2.2],
  [0, 0.4],
  [2, -0.7],
  [Infinity, -0.9],
]
const evidence = (score: number): number => EVIDENCE.find(([upTo]) => score <= upTo)![1]

/** From here on a page breaks anywhere. One clear case is enough where there is nothing against it. */
const ANYWHERE = 3

/** For each of a page's breaks whether the word goes on. `lines`: all lines of the page. */
export function wordsGoOn(lines: Iterable<string>, breaks: readonly LineBreak[]): boolean[] {
  if (
    !breaks.some(
      ({ before, after }) => HANGUL.test(before.at(-1) ?? '') && HANGUL.test(after[0] ?? ''),
    )
  ) {
    return breaks.map(() => false)
  }
  const words = new PageWords(lines)
  const scores = breaks.map((at) => words.score(at))
  const sum = scores.reduce<number>((n, score) => n + (score === null ? 0 : evidence(score)), 0)
  return scores.map((score) => sum > ANYWHERE && score !== null && score <= 0)
}
