import { jobDuplex, type PrintJobDuplex, type PrintLayoutDuplex } from './model'

/** The part of an editor's print bridge that keeps the duplex choice for the whole app. */
export interface PrintDuplexStore {
  getPrintDuplex?(): Promise<PrintLayoutDuplex | null>
  setPrintDuplex?(duplex: PrintLayoutDuplex): Promise<unknown>
  onPrintDuplexChanged?(listener: (duplex: PrintLayoutDuplex) => void): () => void
}

/** One-sided until somebody picks something: a first print must not surprise anyone. */
const FIRST: PrintLayoutDuplex = 'simplex'

let last: PrintLayoutDuplex = FIRST
let store: PrintDuplexStore | undefined
let disconnect: (() => void) | undefined

/**
 * Ties this window to the app's remembered duplex choice, so a print dialog
 * opens with what was picked last in any editor. Called once by each editor;
 * without a store every dialog starts one-sided.
 */
export function connectPrintDuplex(next: PrintDuplexStore | undefined): void {
  if (!next || next === store) return
  disconnect?.()
  store = next
  let changed = false
  disconnect = next.onPrintDuplexChanged?.((duplex) => {
    changed = true
    last = duplex
  })
  next
    .getPrintDuplex?.()
    .then((duplex) => {
      // a choice made since is newer than the answer
      if (duplex && !changed && store === next) last = duplex
    })
    .catch(() => undefined)
}

/** The duplex value a print dialog opens with. */
export function rememberedDuplex(): PrintLayoutDuplex {
  return last
}

/** The user picked `duplex`: the next print starts from it, here and in the other editors. */
export function rememberDuplex(duplex: PrintLayoutDuplex): void {
  if (duplex === last || !store?.setPrintDuplex) return
  last = duplex
  void store.setPrintDuplex(duplex).catch(() => undefined)
}

/** The duplex field of a quick print, which asks nothing. */
export function quickPrintDuplex(): { duplex?: PrintJobDuplex } {
  return jobDuplex(last)
}

/** Forgets everything; for tests. */
export function resetPrintDuplex(): void {
  disconnect?.()
  disconnect = undefined
  store = undefined
  last = FIRST
}
