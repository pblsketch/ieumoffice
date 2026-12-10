/**
 * The proof of work the free AI's token request can ask for (HTTP 428):
 * find a solution so that SHA-256 of `<challenge>:<solution>` starts with
 * `difficulty_bits` zero bits. Solutions are tried as decimal strings from
 * "0" upward, the same order as the service's reference, so a test can check
 * a known answer.
 *
 * The search takes a second or more on a slow PC, so the app runs it on a
 * worker thread (`solvePowOffThread`), never on the main process's event loop
 * and never in a renderer.
 */
import { createHash } from 'node:crypto'

export interface PowChallenge {
  /** the signed string, sent back exactly as received */
  challenge: string
  difficulty_bits: number
  /** Unix seconds */
  expires_at: number
}

/** a challenge as the 428 body carries it (top level, not inside `error`); null when malformed */
export function powChallengeOf(body: unknown): PowChallenge | null {
  const c = (body as { challenge?: unknown } | null)?.challenge as
    | { challenge?: unknown; difficulty_bits?: unknown; expires_at?: unknown }
    | undefined
  if (!c || typeof c !== 'object') return null
  const bits = c.difficulty_bits
  if (
    typeof c.challenge !== 'string' ||
    c.challenge.length === 0 ||
    c.challenge.length > 1024 ||
    typeof bits !== 'number' ||
    !Number.isInteger(bits) ||
    // past 32 bits the search would run for hours: a broken answer, not a challenge
    bits < 0 ||
    bits > 32 ||
    typeof c.expires_at !== 'number' ||
    !Number.isFinite(c.expires_at)
  ) {
    return null
  }
  return { challenge: c.challenge, difficulty_bits: bits, expires_at: c.expires_at }
}

/** Leading zero bits of a digest, from the first byte's highest bit */
export function leadingZeroBits(digest: Uint8Array): number {
  let bits = 0
  for (const byte of digest) {
    if (byte === 0) {
      bits += 8
      continue
    }
    return bits + Math.clz32(byte) - 24
  }
  return bits
}

export class PowExpiredError extends Error {
  constructor() {
    super('proof of work challenge expired')
    this.name = 'PowExpiredError'
  }
}

/** The first decimal solution, synchronously; throws PowExpiredError past `expires_at` */
export function solvePow(c: PowChallenge, now: () => number = Date.now): string {
  for (let n = 0; ; n++) {
    const solution = String(n)
    const digest = createHash('sha256').update(`${c.challenge}:${solution}`, 'utf8').digest()
    if (leadingZeroBits(digest) >= c.difficulty_bits) return solution
    if ((n & 0xffff) === 0 && now() / 1000 > c.expires_at) throw new PowExpiredError()
  }
}

// The worker's code is a string so the bundled main process needs no second
// entry file. It repeats `solvePow` above; a test checks the two agree.
const WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads')
const { createHash } = require('node:crypto')
const c = workerData
function lzb(d) { let b = 0; for (const x of d) { if (x === 0) { b += 8; continue } return b + Math.clz32(x) - 24 } return b }
for (let n = 0; ; n++) {
  const s = String(n)
  const d = createHash('sha256').update(c.challenge + ':' + s, 'utf8').digest()
  if (lzb(d) >= c.difficulty_bits) { parentPort.postMessage({ solution: s }); break }
  if ((n & 0xffff) === 0 && Date.now() / 1000 > c.expires_at) { parentPort.postMessage({ expired: true }); break }
}
`

/**
 * The solution, found on a worker thread so the main process keeps answering
 * windows. Cancelling the signal ends the worker.
 */
export async function solvePowOffThread(c: PowChallenge, signal?: AbortSignal): Promise<string> {
  const { Worker } = await import('node:worker_threads')
  return new Promise<string>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason ?? new Error('aborted'))
    const worker = new Worker(WORKER_SOURCE, {
      eval: true,
      workerData: {
        challenge: c.challenge,
        difficulty_bits: c.difficulty_bits,
        expires_at: c.expires_at,
      },
    })
    let settled = false
    const finish = (fn: () => void) => {
      if (settled) return
      settled = true
      signal?.removeEventListener('abort', onAbort)
      void worker.terminate()
      fn()
    }
    const onAbort = () => finish(() => reject(signal?.reason ?? new Error('aborted')))
    signal?.addEventListener('abort', onAbort, { once: true })
    worker.once('message', (msg: { solution?: unknown; expired?: unknown }) => {
      if (typeof msg?.solution === 'string') finish(() => resolve(msg.solution as string))
      else finish(() => reject(new PowExpiredError()))
    })
    worker.once('error', (err) => finish(() => reject(err)))
    worker.once('exit', () => finish(() => reject(new Error('proof of work worker exited'))))
  })
}
