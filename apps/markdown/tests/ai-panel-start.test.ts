import { afterEach, describe, expect, it } from 'vitest'
import { applyAiPanelPrefs, aiPanelInitiallyOpen } from '@genoffice/ui'
import {
  AI_OPEN_KEY,
  LEGACY_AI_OPEN_KEY,
  markdownAiInitiallyOpen,
  rememberMarkdownAiOpen,
} from '../src/renderer/ai-panel-start'

afterEach(() => {
  localStorage.clear()
  applyAiPanelPrefs({ openInNewDocs: true, showAiSidebar: true })
})

describe('마크다운 AI 창 시작 상태(AKR-20261215-01)', () => {
  it('한 번도 펼친 적 없으면 접히고, 펼치면 다음부터 펼친다', () => {
    expect(markdownAiInitiallyOpen()).toBe(false)
    rememberMarkdownAiOpen(true)
    expect(markdownAiInitiallyOpen()).toBe(true)
    rememberMarkdownAiOpen(false)
    expect(markdownAiInitiallyOpen()).toBe(false)
  })

  it('예전 자동 저장분 "1" 은 옮기지 않아 기존 사용자도 한 번은 접힌다', () => {
    localStorage.setItem(LEGACY_AI_OPEN_KEY, '1')
    expect(markdownAiInitiallyOpen()).toBe(false)
    expect(localStorage.getItem(LEGACY_AI_OPEN_KEY)).toBeNull()
    expect(localStorage.getItem(AI_OPEN_KEY)).toBeNull()
  })

  it('예전 "0"(직접 접음)은 새 열쇠로 옮긴다', () => {
    localStorage.setItem(LEGACY_AI_OPEN_KEY, '0')
    expect(markdownAiInitiallyOpen()).toBe(false)
    expect(localStorage.getItem(AI_OPEN_KEY)).toBe('0')
    expect(localStorage.getItem(LEGACY_AI_OPEN_KEY)).toBeNull()
  })

  it('새 열쇠가 이미 있으면 예전 값으로 덮지 않는다', () => {
    localStorage.setItem(AI_OPEN_KEY, '1')
    localStorage.setItem(LEGACY_AI_OPEN_KEY, '0')
    expect(markdownAiInitiallyOpen()).toBe(true)
  })

  it('설정 "새 문서에서 접힘"·사이드바 끔이 먼저다', () => {
    rememberMarkdownAiOpen(true)
    applyAiPanelPrefs({ openInNewDocs: false, showAiSidebar: true })
    expect(markdownAiInitiallyOpen()).toBe(false)
    applyAiPanelPrefs({ openInNewDocs: true, showAiSidebar: false })
    expect(markdownAiInitiallyOpen()).toBe(false)
  })

  it('다른 편집기의 공용 규칙(기억이 없으면 펼침)은 그대로다', () => {
    expect(aiPanelInitiallyOpen('docs-like-key')).toBe(true)
  })
})
