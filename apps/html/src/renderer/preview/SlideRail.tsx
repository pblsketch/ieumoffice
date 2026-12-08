import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n/locale'
import { isFromInspector, type SlideReport, type ToInspector } from './inspector-protocol'

/** CSS px a thumbnail is drawn at (the rail's column) */
const THUMB_WIDTH = 112
/** typing settles this long before the thumbnails load the new copy */
const REDRAW_MS = 800
/** thumbnails this far outside the rail's view still keep (or get) their frame */
const NEAR_MARGIN = '240px 0px'
/** max concurrent thumbnail iframes loading at once */
const MAX_CONCURRENT_LOADS = 2
/** max mounted thumbnail iframes kept simultaneously */
const MAX_MOUNTED_FRAMES = 8
/** fallback timeout in case a slide frame never fires gx:ready */
const LOAD_TIMEOUT_MS = 2500

interface Props {
  /** html-preview:// URL of this view */
  url: string
  /** parse-map version of the copy the main process serves; thumbnails reload when it changes */
  version: number
  deck: SlideReport
  onPick(index: number): void
}

/**
 * The slides of a deck, small. Each thumbnail is the served copy in a frame of
 * its own at the preview's size, told to show its slide and scaled down: the
 * deck's own styles and scripts draw it, so it looks as the slide does. Only
 * thumbnails near the rail's view hold a frame, loaded through a small queue.
 */
export const SlideRail = memo(function SlideRail({ url, version, deck, onPick }: Props) {
  const { t } = useI18n()
  const railRef = useRef<HTMLElement>(null)
  const currentRef = useRef<HTMLButtonElement>(null)
  const [shownVersion, setShownVersion] = useState(version)
  useEffect(() => {
    if (version === shownVersion) return
    const timer = window.setTimeout(() => setShownVersion(version), REDRAW_MS)
    return () => window.clearTimeout(timer)
  }, [version, shownVersion])
  const shown = deck.current
  useEffect(() => {
    currentRef.current?.scrollIntoView({ block: 'nearest' })
  }, [shown])

  const holderNodesRef = useRef(new Map<number, HTMLSpanElement>())
  const frameNodesRef = useRef(new Map<number, HTMLIFrameElement>())
  const observerRef = useRef<IntersectionObserver | null>(null)
  const nearSetRef = useRef(new Set<number>())
  const [mountedSlides, setMountedSlides] = useState<number[]>([])
  const [permittedSlides, setPermittedSlides] = useState<Set<number>>(() => new Set())
  const activeLoadsRef = useRef(new Map<number, number>())
  const loadedSlidesRef = useRef(new Set<number>())
  const pumpQueueRef = useRef<() => void>(() => {})

  const syncMounted = useCallback(() => {
    const near = Array.from(nearSetRef.current)
    near.sort((a, b) => Math.abs(a - shown) - Math.abs(b - shown) || a - b)
    setMountedSlides(near.slice(0, MAX_MOUNTED_FRAMES))
  }, [shown])

  const finishLoad = useCallback((slide: number) => {
    const timer = activeLoadsRef.current.get(slide)
    if (timer !== undefined) {
      window.clearTimeout(timer)
      activeLoadsRef.current.delete(slide)
    }
    loadedSlidesRef.current.add(slide)
    pumpQueueRef.current()
  }, [])

  useEffect(() => {
    loadedSlidesRef.current.clear()
    for (const timer of activeLoadsRef.current.values()) window.clearTimeout(timer)
    activeLoadsRef.current.clear()
    setPermittedSlides(new Set())
  }, [url, shownVersion])

  useEffect(() => {
    pumpQueueRef.current = () => {
      if (activeLoadsRef.current.size >= MAX_CONCURRENT_LOADS) return
      const candidates = mountedSlides.filter(
        (s) => !loadedSlidesRef.current.has(s) && !activeLoadsRef.current.has(s),
      )
      if (candidates.length === 0) return
      const added: number[] = []
      for (const slide of candidates) {
        if (activeLoadsRef.current.size >= MAX_CONCURRENT_LOADS) break
        const timer = window.setTimeout(() => {
          finishLoad(slide)
        }, LOAD_TIMEOUT_MS)
        activeLoadsRef.current.set(slide, timer)
        added.push(slide)
      }
      if (added.length > 0) {
        setPermittedSlides((prev) => {
          const next = new Set(prev)
          for (const s of added) next.add(s)
          return next
        })
      }
    }
    pumpQueueRef.current()
  }, [mountedSlides, shownVersion, url, finishLoad])

  useEffect(() => {
    const rail = railRef.current
    if (!rail) return
    const observer = new IntersectionObserver(
      (entries) => {
        let changed = false
        for (const entry of entries) {
          const rawIdx = (entry.target as HTMLElement).dataset.slideIndex
          const idx = rawIdx !== undefined ? Number(rawIdx) : -1
          if (idx < 0) continue
          if (entry.isIntersecting) {
            if (!nearSetRef.current.has(idx)) {
              nearSetRef.current.add(idx)
              changed = true
            }
          } else if (nearSetRef.current.delete(idx)) {
            changed = true
          }
        }
        if (changed) syncMounted()
      },
      { root: rail, rootMargin: NEAR_MARGIN },
    )
    observerRef.current = observer
    for (const el of holderNodesRef.current.values()) observer.observe(el)
    return () => {
      observer.disconnect()
      observerRef.current = null
    }
  }, [syncMounted])

  useEffect(() => {
    syncMounted()
  }, [deck.count, syncMounted])

  useEffect(() => {
    const listener = (event: MessageEvent) => {
      if (!isFromInspector(event.data) || event.data.type !== 'gx:ready') return
      for (const [slide, frame] of frameNodesRef.current.entries()) {
        if (frame.contentWindow !== event.source) continue
        const post = (msg: ToInspector) => frame.contentWindow?.postMessage(msg, '*')
        post({ type: 'gx:setMode', mode: 'browse' })
        post({ type: 'gx:thumbnail', slide })
        finishLoad(slide)
        break
      }
    }
    window.addEventListener('message', listener)
    return () => {
      window.removeEventListener('message', listener)
      for (const timer of activeLoadsRef.current.values()) window.clearTimeout(timer)
      activeLoadsRef.current.clear()
    }
  }, [finishLoad])

  const bindHolder = useCallback((slide: number, el: HTMLSpanElement | null) => {
    const prev = holderNodesRef.current.get(slide)
    if (prev && prev !== el) observerRef.current?.unobserve(prev)
    if (el) {
      holderNodesRef.current.set(slide, el)
      observerRef.current?.observe(el)
    } else {
      holderNodesRef.current.delete(slide)
      nearSetRef.current.delete(slide)
    }
  }, [])

  const bindFrame = useCallback((slide: number, el: HTMLIFrameElement | null) => {
    if (el) frameNodesRef.current.set(slide, el)
    else frameNodesRef.current.delete(slide)
  }, [])

  const mountedSet = new Set(mountedSlides)
  const scale = THUMB_WIDTH / deck.width
  return (
    <nav className="page-rail slide-rail" aria-label={t('slideThumbs')} ref={railRef}>
      {Array.from({ length: deck.count }, (_, i) => {
        const isMounted = mountedSet.has(i)
        const canLoad = isMounted && (permittedSlides.has(i) || loadedSlidesRef.current.has(i))
        return (
          <button
            key={i}
            type="button"
            ref={i === shown ? currentRef : undefined}
            className={`page-thumb${i === shown ? ' current' : ''}`}
            aria-label={t('slideThumbGo', { n: i + 1 })}
            aria-current={i === shown ? 'page' : undefined}
            onClick={() => onPick(i)}
          >
            <span
              className="page-thumb-sheet slide-thumb-sheet"
              style={{ height: Math.round(deck.height * scale) }}
            >
              <span
                ref={(el) => bindHolder(i, el)}
                data-slide-index={i}
                className="slide-thumb-holder"
              >
                {isMounted && (
                  <iframe
                    ref={(el) => bindFrame(i, el)}
                    className="slide-thumb-frame"
                    src={canLoad ? `${url}?slide=${shownVersion}-${i}` : 'about:blank'}
                    // the document's scripts run (they draw the deck) but get nothing beyond that
                    sandbox="allow-scripts"
                    referrerPolicy="no-referrer"
                    aria-hidden="true"
                    tabIndex={-1}
                    style={{ width: deck.width, height: deck.height, transform: `scale(${scale})` }}
                  />
                )}
              </span>
            </span>
            <span className="page-thumb-no">{i + 1}</span>
          </button>
        )
      })}
    </nav>
  )
})
