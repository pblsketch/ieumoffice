import { aiPanelInitiallyOpen, rememberAiPanelOpen } from '@genoffice/ui'

/**
 * 마크다운 AI 창의 시작 상태(올킷 요청 AKR-20261215-01).
 *
 * 다른 편집기는 공용 규칙(`aiPanelInitiallyOpen`: 기억된 값이 없으면 펼침)을 그대로 쓴다.
 * 마크다운만 "한 번도 펼친 적 없으면 접힘"이라 첫 문서는 본문이 먼저 보이고,
 * 한 번 펼치면 그 뒤 문서는 펼친 채로 시작한다.
 */
export const AI_OPEN_KEY = 'mdapp.aiPanelOpen'

/**
 * 예전 열쇠. 예전 구현은 기억된 값이 없으면 펼친 채 시작하고 처음 그릴 때 그 값을 `'1'` 로
 * 저장했다. 그래서 `'1'` 만으로는 사용자가 직접 펼친 것인지 자동 저장분인지 가릴 수 없다.
 * `'0'` 은 사용자가 접었다는 뜻이라 새 열쇠로 옮기고, `'1'` 은 옮기지 않아 기존 사용자도
 * 한 번은 접힌 채 시작한다(한 번 누르면 다시 기억한다).
 */
export const LEGACY_AI_OPEN_KEY = 'mdapp.showAi'

function migrateLegacyKey(): void {
  const legacy = localStorage.getItem(LEGACY_AI_OPEN_KEY)
  if (legacy === null) return
  if (legacy === '0' && localStorage.getItem(AI_OPEN_KEY) === null) {
    localStorage.setItem(AI_OPEN_KEY, '0')
  }
  localStorage.removeItem(LEGACY_AI_OPEN_KEY)
}

/** 설정(AI 사이드바 끔·새 문서에서 접힘)을 먼저 따르고, 그다음 직접 펼친 적이 있을 때만 펼친다. */
export function markdownAiInitiallyOpen(): boolean {
  migrateLegacyKey()
  if (!aiPanelInitiallyOpen(AI_OPEN_KEY)) return false
  return localStorage.getItem(AI_OPEN_KEY) === '1'
}

export function rememberMarkdownAiOpen(open: boolean): void {
  rememberAiPanelOpen(AI_OPEN_KEY, open)
}
