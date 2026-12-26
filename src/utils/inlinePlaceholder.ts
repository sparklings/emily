/**
 * 빠른 선택 번역 등에서 에디터에 삽입하는 인라인 상태 플레이스홀더 블록의
 * 제거/교체 범위를 결정론적으로 산정하는 유틸리티.
 *
 * 기존 lastIndexOf('\n\n> ', tokenIndex) 후방 탐색은 대기 중 사용자가
 * 새로 추가한 인용 블록까지 제거 범위에 삼켜 데이터를 유실할 수 있으므로,
 * 삽입 시 사용한 리터럴 블록을 정확 매칭해 범위를 고정한다.
 */

export interface InlinePlaceholderRange {
  /** 문서 오프셋 기준 제거/교체 시작 위치 (블록 직전 개행 포함) */
  start: number;
  /** 문서 오프셋 기준 제거/교체 끝 위치 (토큰 끝, 배타) */
  end: number;
}

/**
 * 플레이스홀더 블록의 제거/교체 범위를 산정합니다.
 *
 * - 1순위: 삽입 시 사용한 리터럴 블록(`\n\n> ${statusLine}\n${placeholderToken}`)
 *   정확 매칭 — 사용자가 대기 중 추가한 다른 인용 블록은 절대 포함되지 않음
 * - 2순위(폴백): 상태줄이 사용자에 의해 편집되어 리터럴 매칭에 실패한 경우,
 *   토큰이 속한 단일 줄만 제거하도록 범위를 최소화
 * - 토큰 자체가 사라진 경우 null (이미 정리됨)
 */
export function resolveInlinePlaceholderRange(
  doc: string,
  placeholderToken: string,
  statusLine: string
): InlinePlaceholderRange | null {
  const tokenIndex = doc.indexOf(placeholderToken);
  if (tokenIndex === -1) {
    return null;
  }

  // 1순위: 삽입 당시 리터럴 블록 정확 매칭 (후방 탐색 없음 — 사용자 콘텐츠 삼킴 방지)
  const expectedBlock = `\n\n> ${statusLine}\n${placeholderToken}`;
  const blockIndex = doc.indexOf(expectedBlock);
  if (blockIndex !== -1) {
    return { start: blockIndex, end: blockIndex + expectedBlock.length };
  }

  // 2순위 폴백: 토큰이 속한 줄 시작부터 토큰 끝까지만 제거 (과다 제거 금지)
  const lineStart = doc.lastIndexOf('\n', tokenIndex) + 1;
  return { start: lineStart, end: tokenIndex + placeholderToken.length };
}
