/**
 * 에디터 텍스트 적용 좌표 해석 유틸 (#41)
 *
 * 파이프라인(LLM 실행) 시작 시점에 캡처한 에디터 좌표가 적용 시점에도
 * 여전히 원본 텍스트와 일치하는지 검증하고, 불일치 시 원본 텍스트 검색으로
 * 좌표를 재탐색한다. 재탐색에도 실패하면 null을 반환하여 호출자가
 * 적용을 중단(사용자 편집 보호)하도록 한다.
 *
 * Obsidian 에디터에 의존하지 않는 순수 함수로, 문서 문자열만으로 동작한다.
 */

export interface EditorPos {
  line: number;
  ch: number;
}

export interface ResolvedRange {
  from: EditorPos;
  to: EditorPos;
}

export interface CapturedRange {
  from: EditorPos;
  to: EditorPos;
  originalText: string;
}

/** 오프셋을 {line, ch} 좌표로 변환한다. */
export function offsetToPos(text: string, offset: number): EditorPos {
  const clamped = Math.max(0, Math.min(offset, text.length));
  let line = 0;
  let lastLineStart = 0;
  for (let i = 0; i < clamped; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
      lastLineStart = i + 1;
    }
  }
  return { line, ch: clamped - lastLineStart };
}

/** {line, ch} 좌표를 오프셋으로 변환한다. 좌표가 문서 범위를 벗어나면 -1을 반환한다. */
export function posToOffset(text: string, pos: EditorPos): number {
  if (!pos || typeof pos.line !== 'number' || typeof pos.ch !== 'number' || pos.line < 0 || pos.ch < 0) {
    return -1;
  }
  const lines = text.split('\n');
  if (pos.line >= lines.length) return -1;
  let offset = 0;
  for (let i = 0; i < pos.line; i++) {
    offset += lines[i].length + 1;
  }
  if (pos.ch > lines[pos.line].length) return -1;
  return offset + pos.ch;
}

/** 두 좌표를 문서 순서로 비교한다. a가 b보다 앞(또는 같으면) 음수/0을 반환한다. */
export function comparePos(a: EditorPos, b: EditorPos): number {
  if (a.line !== b.line) return a.line - b.line;
  return a.ch - b.ch;
}

/** anchor/head 좌표를 문서 순서대로 정렬한 from/to 쌍을 만든다. */
export function buildSelectionRange(anchor: EditorPos, head: EditorPos): { from: EditorPos; to: EditorPos } {
  return comparePos(anchor, head) <= 0
    ? { from: { ...anchor }, to: { ...head } }
    : { from: { ...head }, to: { ...anchor } };
}

/** 문서에서 검색 텍스트가 나타나는 모든 범위를 좌표로 반환한다. */
export function findAllRanges(doc: string, searchText: string): ResolvedRange[] {
  if (!searchText) return [];
  const ranges: ResolvedRange[] = [];
  let idx = doc.indexOf(searchText);
  while (idx !== -1) {
    ranges.push({
      from: offsetToPos(doc, idx),
      to: offsetToPos(doc, idx + searchText.length)
    });
    idx = doc.indexOf(searchText, idx + searchText.length);
  }
  return ranges;
}

/**
 * 시작 시점에 캡처한 좌표를 적용 시점 문서 기준으로 해석한다.
 *
 * 1) 좌표 위치의 현재 텍스트가 원본과 일치하면 좌표를 그대로 사용한다.
 * 2) 불일치하면 문서에서 원본 텍스트를 검색해 좌표를 재탐색한다.
 *    (여러 개면 원래 좌표에 가장 가까운 위치를 선택)
 * 3) 원본 텍스트를 찾지 못하면 null을 반환한다. (충돌 → 적용 중단)
 */
export function resolveEditorRange(doc: string, range: CapturedRange): ResolvedRange | null {
  const fromOffset = posToOffset(doc, range.from);
  const toOffset = posToOffset(doc, range.to);
  if (
    fromOffset >= 0 &&
    toOffset >= fromOffset &&
    doc.slice(fromOffset, toOffset) === range.originalText
  ) {
    return { from: { ...range.from }, to: { ...range.to } };
  }

  const candidates = findAllRanges(doc, range.originalText);
  if (candidates.length === 0) return null;

  const refOffset = Math.max(0, Math.min(fromOffset >= 0 ? fromOffset : 0, doc.length));
  let best = candidates[0];
  let bestDist = Math.abs(posToOffset(doc, best.from) - refOffset);
  for (let i = 1; i < candidates.length; i++) {
    const dist = Math.abs(posToOffset(doc, candidates[i].from) - refOffset);
    if (dist < bestDist) {
      best = candidates[i];
      bestDist = dist;
    }
  }
  return best;
}
