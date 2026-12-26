/**
 * Presenter view for slide shows.
 *
 * Multi-screen: on entry the main process detects displays and opens a full-screen audience
 * show window (AudienceView) on the external screen. This view is the only driver — page
 * number/animation cursor/blackout/ink are all broadcast over IPC (absolute state, the audience
 * side seeks idempotently), and audience clicks/keys are sent back here for arbitration.
 * Single screen: this window only.
 *
 * Layout: top bar (end show/swap displays/switch to normal show),
 * left column timer (pause/reset) + clock → big frame → toolbar (pen/laser/clear ink/blackout)
 * + page progress navigation, right column next-slide preview + notes (adjustable font size;
 * the splitter between the frame and the column drags or arrow-keys its width, remembered per
 * install), bottom full-width thumbnail strip with click-to-jump.
 * Keyboard: →/space/enter/PgDn next step; ←/PgUp step back; Home/End first/last; B/. black
 * screen, W/, white screen; digits + Enter go to that slide number; Esc exit. Steps, transitions
 * and page turns go as in SlideShowView.
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { RenderSlide } from '@genoffice/pptx-render'
import type { AnimationItem, ShapeKey, ShowSyncState, ShowTiming } from '../../shared/ipc'
import { hitTrigger } from '../animation-play'
import { AnimatedSlideStage, useAnimPlayer } from './AnimatedSlide'
import { ShowMediaLayer } from './ShowMediaLayer'
import { MorphStage, morphOption } from './MorphStage'
import { needsParts, snapshotStage, TransitionCanvas } from './TransitionCanvas'
import { useTransitionSound } from './use-transition-sound'
import { turnSyncOf, usePageTurn, type PageTurn } from '../show-turn'
import { showClickAction } from '../slideshow-utils'
import { useI18n } from '../i18n/locale'
import { SlideThumb } from '../SlideThumb'
import { InkLayer, type InkStroke } from './ShowInk'
import {
  gotoPosition,
  INITIAL_SHOW_KEYS,
  reduceAudienceNav,
  reduceShowKey,
  slideClickPoint,
  toggleScreen,
  type ShowKeyState,
  type ShowScreen,
} from '../show-keys'
import { liftShowCurtain } from '../show-actions'
import {
  DEFAULT_SHOW_SETUP,
  slideAutoMs,
  useAutoAdvance,
  type ShowSetup,
} from '../show-auto-advance'
import {
  clampPresenterSideW,
  parsePresenterSideW,
  presenterNextThumbW,
  presenterSideMaxW,
  presenterSideWAtPointer,
  presenterSideWForKey,
  PRESENTER_SIDE_W_DEFAULT,
  PRESENTER_SIDE_W_KEY,
  PRESENTER_SIDE_W_MIN,
} from '../presenter-layout'
import { startSideDrag } from '../presenter-side-drag'

/** Layout constants (aligned with styles.css); the side column's width lives in presenter-layout.ts */
const IS_MAC = navigator.platform.toLowerCase().includes('mac')
const TOP_H = 44
const TIMER_H = 40
const BOTTOM_H = 56
const FILM_H = 118

const PEN_COLOR = '#e53935'

/** Elapsed show seconds → mm:ss (past 1 hour minutes keep accumulating) */
function fmtElapsed(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

/** Keys the focused splitter keeps for itself (presenterSideWForKey) */
const SPLITTER_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'Home', 'End'])

function fmtWallClock(): string {
  const d = new Date()
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function PresenterView({
  slides,
  images,
  startAt,
  onExit,
  onUseSlideShow,
  setup = DEFAULT_SHOW_SETUP,
}: {
  slides: RenderSlide[]
  images: Map<string, HTMLImageElement>
  /** Start page (original index) */
  startAt: number
  /** Exit presenter view; lastIndex is the original index of the page dwelt on (for locating back in the edit view) */
  onExit: (lastIndex: number) => void
  /** "Switch to normal show": exit this view and start a normal show from lastIndex */
  onUseSlideShow?: (lastIndex: number) => void
  /** Set Up Slide Show choice for this document */
  setup?: ShowSetup
}) {
  const { t } = useI18n()
  // Playback sequence (original indexes): hidden pages skipped; the start page kept even if hidden (consistent with SlideShowView)
  const order = useMemo(() => {
    const o = slides.map((_, i) => i).filter((i) => !slides[i]!.hidden || i === startAt)
    return o.length > 0 ? o : [startAt]
  }, [slides, startAt])
  const [pos, setPos] = useState(() => Math.max(0, order.indexOf(startAt)))
  const [ended, setEnded] = useState(false)
  /** Key state (blackout + typed digits); the screen part mirrored into state for rendering/sync */
  const showKeysRef = useRef<ShowKeyState>(INITIAL_SHOW_KEYS)
  const [blank, setBlank] = useState<ShowScreen>('none')
  const setKeys = useCallback((k: ShowKeyState) => {
    showKeysRef.current = k
    setBlank(k.screen)
  }, [])
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight })
  /** Children stay hidden (black root only) until the snap's resize settled — same
   *  windowed-flash guard as SlideShowView's covered gate */
  const [covered, setCovered] = useState(false)
  /** Per-page animation lists + notes (prefetched once on entry, zero IPC on page turns) */
  const [allAnims, setAllAnims] = useState<AnimationItem[][] | null>(null)
  const [allNotes, setAllNotes] = useState<string[]>([])
  /** Per-page transition, sound and advance settings (prefetched once) */
  const [timings, setTimings] = useState<ShowTiming[] | null>(null)
  /** Per-page element Morph pairing keys (prefetched once) */
  const keysRef = useRef<ShapeKey[][]>([])
  /** How the current page was entered: forward = initial state playing step by step, others = all-finished state */
  const navModeRef = useRef<'fresh' | 'all'>('fresh')
  /** Whether an external audience window was opened (swap-displays button availability) */
  const [hasAudience, setHasAudience] = useState(false)

  // ── Timer (pausable/resettable) and clock ──────────────────────────────────
  const [elapsed, setElapsed] = useState(0)
  const [paused, setPaused] = useState(false)
  const [clock, setClock] = useState(fmtWallClock)
  useEffect(() => {
    if (paused) return
    const t = window.setInterval(() => setElapsed((s) => s + 1), 1000)
    return () => window.clearInterval(t)
  }, [paused])
  useEffect(() => {
    const t = window.setInterval(() => setClock(fmtWallClock()), 10_000)
    return () => window.clearInterval(t)
  }, [])

  // ── Notes font size ──────────────────────────────────────────────────
  const [noteSize, setNoteSize] = useState(15)

  // ── Side column width (splitter between the frame and the notes) ─────────────
  /** The width the presenter chose; drawn clamped to the window, so a small screen keeps the choice */
  const [preferredSideW, setPreferredSideW] = useState(() =>
    parsePresenterSideW(localStorage.getItem(PRESENTER_SIDE_W_KEY)),
  )
  const bodyRef = useRef<HTMLDivElement>(null)
  const rememberSideW = useCallback((w: number) => {
    setPreferredSideW(w)
    localStorage.setItem(PRESENTER_SIDE_W_KEY, String(Math.round(w)))
  }, [])
  /** Ends a splitter drag still running when the view goes away (Esc mid-drag) */
  const endSideDragRef = useRef<(() => void) | null>(null)
  useEffect(() => () => endSideDragRef.current?.(), [])

  // ── Ink/laser pointer ───────────────────────────────────────────────
  const [tool, setTool] = useState<'none' | 'pen' | 'laser'>('none')
  const [strokes, setStrokes] = useState<InkStroke[]>([])
  const [laser, setLaser] = useState<{ x: number; y: number } | null>(null)
  const stageboxRef = useRef<HTMLDivElement>(null)
  const drawingRef = useRef(false)
  const laserSentAtRef = useRef(0)

  useEffect(() => {
    let cancelled = false
    void Promise.all(slides.map((_, i) => window.slidesApi.getAnimations(i)))
      .catch(() => [])
      .then((lists) => {
        if (!cancelled) setAllAnims(lists)
      })
    void window.slidesApi
      .getShowTimings()
      .catch(() => [])
      .then((list) => {
        if (!cancelled) setTimings(list)
      })
    void Promise.all(slides.map((_, i) => window.slidesApi.getShapeKeys(i))).then((keys) => {
      if (!cancelled) keysRef.current = keys
    })
    void Promise.all(slides.map((_, i) => window.slidesApi.getNotes(i))).then((notes) => {
      if (!cancelled) setAllNotes(notes)
    })
    return () => {
      cancelled = true
    }
  }, [slides])

  const curIdx = order[pos]!
  const slide = slides[curIdx]
  const player = useAnimPlayer()
  /** The page turn under way: what plays over the page come to, here and in the audience window */
  const { turn, entering, stageRef, leftRef, go, finish } = usePageTurn(curIdx)

  // The slide the show opens on comes in as any other does, out of black
  const ready = covered && timings != null && allAnims != null
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    if (!ready || open) return
    setOpen(true)
    go({ to: curIdx, from: null, transition: timings?.[curIdx]?.transition })
  }, [ready, open, curIdx, timings, go])

  // Load the page's animations on every turn (forward = initial state, back = finished state);
  // the page of that visit is what the broadcast tells of once the player has it
  const loadedRef = useRef<{ idx: number; fresh: boolean }>({ idx: curIdx, fresh: true })
  useLayoutEffect(() => {
    if (!open) return
    loadedRef.current = { idx: curIdx, fresh: navModeRef.current === 'fresh' }
    player.load(allAnims?.[curIdx] ?? [], navModeRef.current, {
      clickable: true,
      held: entering,
      visit: turn.nonce,
    })
  }, [allAnims, turn.nonce, open, player.load]) // eslint-disable-line react-hooks/exhaustive-deps
  // effects that begin by themselves wait for the transition to end
  useLayoutEffect(() => {
    if (!entering) player.begin()
  }, [entering, player.epoch, player.begin]) // eslint-disable-line react-hooks/exhaustive-deps

  useTransitionSound(open ? curIdx : undefined, timings, navModeRef, turn.nonce, ended)

  // ── Multi-screen: open the audience window on entry, close on exit ─────────────
  useEffect(() => {
    let disposed = false
    const offAudience = window.slidesApi.onPresenterAudienceChanged?.((audience) => {
      if (!disposed) setHasAudience(audience)
    })
    void window.slidesApi.presenterStart().then((r) => {
      if (!disposed) setHasAudience(r.audience)
    })
    return () => {
      disposed = true
      offAudience?.()
      void window.slidesApi.presenterEnd()
    }
  }, [])

  // Broadcast show state, once the player has the page of this visit: its cursor is told with the page
  const lastPlayRef = useRef<PageTurn['play']>(null)
  if (turn.play) lastPlayRef.current = turn.play
  useEffect(() => {
    if (!open || player.visit !== turn.nonce) return
    const state: ShowSyncState = {
      idx: loadedRef.current.idx,
      fresh: loadedRef.current.fresh,
      turn: turnSyncOf(turn, lastPlayRef.current),
      played: player.played,
      playing: player.playing,
      triggers: player.triggerSync,
      ended,
      black: blank === 'black',
      white: blank === 'white',
    }
    window.slidesApi.presenterSync(state)
  }, [
    open,
    turn,
    player.visit,
    player.epoch,
    player.played,
    player.playing,
    player.triggerSync,
    ended,
    blank,
  ])

  // Clear ink on page turn (the audience side clears in sync)
  useEffect(() => {
    setStrokes([])
    setLaser(null)
    window.slidesApi.presenterInk({ type: 'clear' })
  }, [pos])

  const exitRef = useRef(() => {})
  exitRef.current = () => onExit(order[Math.min(pos, order.length - 1)] ?? startAt)

  // System full screen: requested on entry; kept when switching to normal show (SlideShowView takes over seamlessly)
  const keepFsRef = useRef(false)
  useEffect(() => {
    // Same cover mechanics as SlideShowView: one main-side call bleeds the view over
    // the tab strip and snaps the window (macOS simpleFullScreen, no Space animation);
    // HTML fullscreen is only used off-macOS where it is instant.
    let alive = true
    const snapped = window.slidesApi.setShowFullScreen?.(true) ?? Promise.resolve()
    void snapped
      .catch(() => {})
      .then(() => {
        if (!IS_MAC) void document.documentElement.requestFullscreen?.().catch(() => {})
        // Same settle condition as SlideShowView: viewport spans the whole
        // screen in BOTH dimensions — no bleed-only or full-width-only
        // intermediate passes. Deadline covers stale preloads that never snap.
        const deadline = performance.now() + 500
        const reveal = () => {
          if (!alive) return
          const w = window.innerWidth
          const h = window.innerHeight
          const settled = w >= screen.width && h >= screen.height
          if (!settled && performance.now() < deadline) {
            requestAnimationFrame(reveal)
            return
          }
          setSize({ w, h })
          setCovered(true)
        }
        requestAnimationFrame(reveal)
      })
    return () => {
      alive = false
      if (!keepFsRef.current) {
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
        void window.slidesApi.setShowFullScreen?.(false)
      }
      liftShowCurtain()
    }
  }, [])

  // Curtain from startPresenterView: needed only until the presenter reveals
  useEffect(() => {
    if (covered) liftShowCurtain()
  }, [covered])

  useEffect(() => {
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  /** 'on' plays the page from its beginning, with its transition; 'back' steps back out of this one */
  const goTo = useCallback(
    (nextPos: number, how: 'on' | 'back') => {
      const target = order[nextPos]
      if (target == null) return
      navModeRef.current = how === 'on' ? 'fresh' : 'all'
      go({
        to: target,
        from: curIdx,
        transition: timings?.[how === 'on' ? target : curIdx]?.transition,
        back: how === 'back',
      })
      setPos(nextPos)
    },
    [order, curIdx, timings, go],
  )

  /** What a press on or back does before it can move the page: ends the transition, or steps the page's effects */
  const playOn = useCallback((): boolean => {
    if (entering) {
      finish(true)
      return true
    }
    return player.advance()
  }, [entering, finish, player.advance]) // eslint-disable-line react-hooks/exhaustive-deps
  const playBack = useCallback((): boolean => {
    if (entering) {
      finish(true)
      return true
    }
    return player.retreat()
  }, [entering, finish, player.retreat]) // eslint-disable-line react-hooks/exhaustive-deps

  const next = useCallback(() => {
    if (ended) {
      exitRef.current()
      return
    }
    if (playOn()) return
    if (pos < order.length - 1) goTo(pos + 1, 'on')
    else if (setup.loop) goTo(0, 'on')
    else setEnded(true)
  }, [ended, pos, order.length, goTo, playOn, setup.loop])

  const prev = useCallback(() => {
    if (ended) {
      setEnded(false)
      return
    }
    if (playBack()) return
    if (pos > 0) goTo(pos - 1, 'back')
  }, [ended, pos, goTo, playBack])

  /** A click on the slide, here or in the audience window (0..1 across and down it) */
  const clickSlide = (at: { x: number; y: number } | null) => {
    if (blank !== 'none') {
      setKeys(INITIAL_SHOW_KEYS)
      return
    }
    if (at && slide && !ended && !entering && player.triggerIds.size > 0) {
      const id = hitTrigger(
        slide.nodes,
        at.x * slide.widthPx,
        at.y * slide.heightPx,
        player.triggerIds,
        player.states,
      )
      if (id && player.fire(id)) return
    }
    // "On Mouse Click" off: a click still plays the page's click animations, but does not turn it
    if (showClickAction(timings?.[curIdx]?.advanceOnClick, ended) === 'steps') playOn()
    else next()
  }

  // Set Up Slide Show auto-advance (same rules as SlideShowView); the paused timer holds it too.
  // This view drives the audience window, so the audience follows through the usual sync.
  useAutoAdvance(
    {
      slideMs: slideAutoMs(setup, timings?.[curIdx]?.advanceMs),
      held: !open || entering || paused || blank !== 'none',
      ended,
      playing: player.playing,
      stepsMs: player.stepsMs,
    },
    `${turn.nonce}|${player.epoch}|${ended}`,
    (kind) => {
      if (kind === 'step') player.advance()
      else next()
    },
  )

  // Navigation sent back from the audience window (clicks/keys)
  const nextRef = useRef(next)
  nextRef.current = next
  const prevRef = useRef(prev)
  prevRef.current = prev
  const clickRef = useRef(clickSlide)
  clickRef.current = clickSlide
  useEffect(
    () =>
      window.slidesApi.onAudienceNav((action) => {
        if (typeof action === 'object') {
          clickRef.current(action.click)
          return
        }
        const r = reduceAudienceNav(showKeysRef.current, action)
        setKeys(r.state)
        if (r.action.type === 'next') nextRef.current()
        else if (r.action.type === 'prev') prevRef.current()
        else if (r.action.type === 'exit') exitRef.current()
      }),
    [setKeys],
  )

  // Keyboard navigation (capture beats the editor's generic shortcuts; keys match SlideShowView)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // the focused splitter resizes the notes column with these keys instead of turning pages
      if (
        SPLITTER_KEYS.has(e.key) &&
        e.target instanceof Element &&
        e.target.closest('.pv-splitter')
      )
        return
      const r = reduceShowKey(showKeysRef.current, e.key)
      if (!r) return
      e.preventDefault()
      setKeys(ended ? { ...r.state, screen: 'none' } : r.state)
      switch (r.action.type) {
        case 'exit':
          exitRef.current()
          return
        case 'next':
          next()
          return
        case 'prev':
          prev()
          return
        case 'first':
          setEnded(false)
          goTo(0, 'on')
          return
        case 'last':
          setEnded(false)
          goTo(order.length - 1, 'on')
          return
        case 'goto': {
          const p = gotoPosition(r.action.slideNumber, order)
          if (p == null) return
          setEnded(false)
          goTo(p, 'on')
          return
        }
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [next, prev, goTo, order, ended, setKeys])

  // Scroll the current thumbnail into view
  const filmRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    filmRef.current
      ?.querySelector('.pv-film-cur')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
  }, [pos])

  const clearInk = useCallback(() => {
    setStrokes([])
    setLaser(null)
    window.slidesApi.presenterInk({ type: 'clear' })
  }, [])

  // ── Ink pointer events (normalized coordinates, each side restores its own) ────────────
  const normPoint = useCallback((e: React.PointerEvent): { x: number; y: number } | null => {
    const r = stageboxRef.current?.getBoundingClientRect()
    if (!r || r.width === 0 || r.height === 0) return null
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    }
  }, [])

  const onStagePointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (tool !== 'pen') return
      const p = normPoint(e)
      if (!p) return
      e.currentTarget.setPointerCapture(e.pointerId)
      drawingRef.current = true
      setStrokes((ss) => [...ss, { color: PEN_COLOR, points: [p.x, p.y] }])
      window.slidesApi.presenterInk({ type: 'stroke-start', x: p.x, y: p.y, color: PEN_COLOR })
    },
    [tool, normPoint],
  )

  const onStagePointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (tool === 'pen' && drawingRef.current) {
        const p = normPoint(e)
        if (!p) return
        setStrokes((ss) => {
          const last = ss[ss.length - 1]
          if (!last) return ss
          return [...ss.slice(0, -1), { ...last, points: [...last.points, p.x, p.y] }]
        })
        window.slidesApi.presenterInk({ type: 'stroke-move', x: p.x, y: p.y })
      } else if (tool === 'laser') {
        const p = normPoint(e)
        if (!p) return
        setLaser(p)
        const now = performance.now()
        if (now - laserSentAtRef.current > 30) {
          laserSentAtRef.current = now
          window.slidesApi.presenterInk({ type: 'laser', x: p.x, y: p.y })
        }
      }
    },
    [tool, normPoint],
  )

  const onStagePointerUp = useCallback(() => {
    drawingRef.current = false
  }, [])

  const onStagePointerLeave = useCallback(() => {
    if (tool === 'laser') {
      setLaser(null)
      window.slidesApi.presenterInk({ type: 'laser', x: -1, y: -1 })
    }
  }, [tool])

  if (!slide) return null

  // Left main area auto-fit: subtract the right column/top bar/timer row/toolbar/thumbnail strip, then take the max fit by aspect ratio
  const ar = slide.widthPx / slide.heightPx
  const sideW = clampPresenterSideW(preferredSideW, size.w)
  const nextW = presenterNextThumbW(sideW, size.h - TOP_H - FILM_H, ar)
  const mainW = size.w - sideW
  const mainH = size.h - TOP_H - TIMER_H - BOTTOM_H - FILM_H
  const fitW = Math.max(80, Math.round(Math.min(mainW - 48, (mainH - 16) * ar)))
  const fitH = Math.round(fitW / ar)

  const nextSlide = ended ? null : (slides[order[pos + 1] ?? -1] ?? null)
  const notes = allNotes[order[pos]!] ?? ''

  const useShow = () => {
    keepFsRef.current = true
    onUseSlideShow?.(order[Math.min(pos, order.length - 1)] ?? startAt)
  }

  /** Where on the slide a click is (0..1 across and down it), or null off it */
  const clickPoint = (e: React.MouseEvent): { x: number; y: number } | null => {
    const box = stageboxRef.current?.getBoundingClientRect()
    return box ? slideClickPoint(box, e.clientX, e.clientY) : null
  }

  const bodyIsRtl = () => {
    const body = bodyRef.current
    return body ? getComputedStyle(body).direction === 'rtl' : false
  }

  /** Dragging the splitter: the column follows the pointer, the width is remembered on release */
  const onSplitterPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const body = bodyRef.current
    if (!body || e.button !== 0) return
    e.preventDefault()
    const rect = body.getBoundingClientRect()
    const rtl = bodyIsRtl()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    endSideDragRef.current?.()
    // a press without a move saves nothing, so a width this window clamps stays remembered
    const end = startSideDrag({
      widthAt: (clientX) =>
        clampPresenterSideW(presenterSideWAtPointer(clientX, rect, rtl), window.innerWidth),
      preview: setPreferredSideW,
      commit: (w) => {
        endSideDragRef.current = null
        rememberSideW(w)
      },
    })
    endSideDragRef.current = end
  }

  const onSplitterKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const w = presenterSideWForKey(sideW, e.key, {
      shift: e.shiftKey,
      rtl: bodyIsRtl(),
      windowW: size.w,
    })
    if (w === null) return
    e.preventDefault()
    rememberSideW(w)
  }

  return (
    <div className={`presenter${covered ? '' : ' pv-uncovered'}`}>
      <div className="pv-top">
        <button
          className="pv-top-btn pv-top-exit"
          onClick={() => exitRef.current()}
          data-tip={t('panePresenterEndTip')}
        >
          ⊗ {t('panePresenterEndShow')}
        </button>
        <button
          className="pv-top-btn"
          disabled={!hasAudience}
          onClick={() => void window.slidesApi.presenterSwap()}
          data-tip={hasAudience ? t('panePresenterSwapTip') : t('panePresenterNoSecond')}
        >
          ⇄ {t('panePresenterSwap')}
        </button>
        {onUseSlideShow && (
          <button className="pv-top-btn" onClick={useShow} data-tip={t('panePresenterUseShowTip')}>
            ▤ {t('panePresenterUseShow')}
          </button>
        )}
        <div className="pv-top-spacer" />
        {!hasAudience && <span className="pv-top-hint">{t('panePresenterSingleHint')}</span>}
      </div>
      <div className="pv-body" ref={bodyRef}>
        <div className="pv-left">
          <div className="pv-timer-row">
            <span className="pv-timer" data-tip={t('panePresenterElapsed')}>
              {fmtElapsed(elapsed)}
            </span>
            <button
              className="pv-mini-btn"
              onClick={() => setPaused((v) => !v)}
              data-tip={paused ? t('panePresenterResume') : t('panePresenterPause')}
              aria-label={paused ? t('panePresenterResume') : t('panePresenterPause')}
            >
              {paused ? '▶' : '❚❚'}
            </button>
            <button
              className="pv-mini-btn"
              onClick={() => {
                setElapsed(0)
                setPaused(false)
              }}
              data-tip={t('panePresenterRestart')}
              aria-label={t('panePresenterRestart')}
            >
              ↻
            </button>
            <div className="pv-top-spacer" />
            <span className="pv-clock" data-tip={t('panePresenterClock')}>
              {clock}
            </span>
          </div>
          <div
            className="pv-stage"
            onClick={tool === 'none' ? (e) => clickSlide(clickPoint(e)) : undefined}
          >
            {ended ? (
              <div className="pv-end">{t('panePresenterEnded')}</div>
            ) : (
              <div
                ref={stageboxRef}
                className={`pv-stagebox${tool !== 'none' ? ` pv-tool-${tool}` : ''}`}
                style={{ width: fitW, height: fitH }}
                onPointerDown={onStagePointerDown}
                onPointerMove={onStagePointerMove}
                onPointerUp={onStagePointerUp}
                onPointerLeave={onStagePointerLeave}
              >
                {!open ? null : turn.play?.kind === 'morph' &&
                  turn.from != null &&
                  slides[turn.from] ? (
                  <MorphStage
                    key={`morph-${turn.nonce}`}
                    from={slides[turn.from]!}
                    to={slides[turn.to]!}
                    fromKeys={keysRef.current[turn.from] ?? []}
                    toKeys={keysRef.current[turn.to] ?? []}
                    images={images}
                    width={fitW}
                    durationMs={turn.play.durationMs}
                    option={morphOption(turn.play.variant)}
                    onDone={() => finish()}
                  />
                ) : (
                  <React.Fragment key={turn.nonce}>
                    <AnimatedSlideStage
                      slide={slide}
                      images={images}
                      width={fitW}
                      states={player.states}
                      stageRef={(st) => (stageRef.current = st)}
                    />
                    <ShowMediaLayer
                      key={curIdx}
                      slide={slide}
                      slideIndex={curIdx}
                      width={fitW}
                      commands={player.mediaCmds}
                      triggerSounds={player.triggerSounds}
                      epoch={player.epoch}
                      mediaBase={player.mediaBase}
                      muted
                      interactive={false}
                    />
                    {turn.play && (
                      <TransitionCanvas
                        play={turn.play}
                        back={turn.back}
                        prev={leftRef.current}
                        nextFrame={() =>
                          snapshotStage(stageRef.current, needsParts(turn.play?.kind))
                        }
                        width={fitW}
                        height={fitH}
                        onDone={() => finish()}
                      />
                    )}
                  </React.Fragment>
                )}
                <InkLayer strokes={strokes} laser={laser} width={fitW} height={fitH} />
                {blank !== 'none' && (
                  <div
                    className={blank === 'black' ? 'pv-black' : 'pv-white'}
                    data-tip={t(
                      blank === 'black' ? 'panePresenterBlackOn' : 'panePresenterWhiteOn',
                    )}
                  />
                )}
              </div>
            )}
          </div>
          <div className="pv-bottomrow">
            <div className="pv-tools">
              <button
                className={`pv-tool-btn${tool === 'pen' ? ' pv-tool-on' : ''}`}
                onClick={() => setTool((cur) => (cur === 'pen' ? 'none' : 'pen'))}
                data-tip={t('panePresenterPen')}
                aria-label={t('panePresenterPen')}
              >
                ✎
              </button>
              <button
                className={`pv-tool-btn${tool === 'laser' ? ' pv-tool-on' : ''}`}
                onClick={() => setTool((cur) => (cur === 'laser' ? 'none' : 'laser'))}
                data-tip={t('panePresenterLaser')}
                aria-label={t('panePresenterLaser')}
              >
                ◉
              </button>
              <button
                className="pv-tool-btn"
                disabled={strokes.length === 0}
                onClick={clearInk}
                data-tip={t('panePresenterEraseInk')}
                aria-label={t('panePresenterEraseInk')}
              >
                ⌫
              </button>
              <button
                className={`pv-tool-btn${blank === 'black' ? ' pv-tool-on' : ''}`}
                onClick={() => setKeys(toggleScreen(showKeysRef.current, 'black'))}
                data-tip={t('panePresenterBlackTip')}
                aria-label={t('panePresenterBlackTip')}
              >
                ▮
              </button>
            </div>
            <div className="pv-nav">
              <button
                className="pv-round"
                disabled={!ended && pos === 0 && player.played === 0 && !player.playing}
                onClick={prev}
                data-tip={t('panePresenterPrevTip')}
                aria-label={t('panePresenterPrevTip')}
              >
                ‹
              </button>
              <div className="pv-nav-mid">
                <div className="pv-nav-label">
                  {t('panePresenterSlideOf', { cur: pos + 1, total: order.length })}
                </div>
                <div className="pv-progress">
                  <div style={{ width: `${Math.round(((pos + 1) / order.length) * 100)}%` }} />
                </div>
              </div>
              <button
                className="pv-round"
                onClick={next}
                data-tip={t('panePresenterNextTip')}
                aria-label={t('panePresenterNextTip')}
              >
                ›
              </button>
            </div>
            <div className="pv-tools" style={{ visibility: 'hidden' }} aria-hidden />
          </div>
        </div>
        <div
          className="pv-splitter"
          role="separator"
          aria-orientation="vertical"
          aria-label={t('panePresenterResizeNotes')}
          aria-valuenow={sideW}
          aria-valuemin={PRESENTER_SIDE_W_MIN}
          aria-valuemax={presenterSideMaxW(size.w)}
          tabIndex={0}
          data-tip={t('panePresenterResizeNotes')}
          onPointerDown={onSplitterPointerDown}
          // a mouse drag must not leave the focus here, or the arrow keys would resize instead of turning pages
          onMouseDown={(e) => e.preventDefault()}
          onKeyDown={onSplitterKeyDown}
          onDoubleClick={() => rememberSideW(PRESENTER_SIDE_W_DEFAULT)}
        />
        <div className="pv-side" style={{ width: sideW }}>
          <div className="pv-section-label">{t('panePresenterNextSlide')}</div>
          <div className="pv-next">
            {nextSlide ? (
              <SlideThumb slide={nextSlide} images={images} width={nextW} />
            ) : (
              <div className="pv-next-none">{ended ? '—' : t('panePresenterLastSlide')}</div>
            )}
          </div>
          <div className="pv-section-label">{t('panePresenterNotes')}</div>
          <div className="pv-notes" style={{ fontSize: noteSize }}>
            {notes.trim() ? notes : t('panePresenterNoNotes')}
          </div>
          <div className="pv-notes-size">
            <button
              className="pv-mini-btn"
              onClick={() => setNoteSize((s) => Math.min(28, s + 2))}
              data-tip={t('panePresenterNotesBigger')}
            >
              A⁺
            </button>
            <button
              className="pv-mini-btn"
              onClick={() => setNoteSize((s) => Math.max(11, s - 2))}
              data-tip={t('panePresenterNotesSmaller')}
            >
              A⁻
            </button>
          </div>
        </div>
      </div>
      <div className="pv-film" ref={filmRef}>
        {order.map((idx, i) => (
          <div
            key={idx}
            className={`pv-film-item${i === pos ? ' pv-film-cur' : ''}`}
            onClick={() => {
              setEnded(false)
              goTo(i, 'on')
            }}
            data-tip={t('panePresenterFilmSlideN', { n: i + 1 })}
          >
            <SlideThumb slide={slides[idx]!} images={images} width={150} />
          </div>
        ))}
      </div>
    </div>
  )
}
