import { Notice } from 'obsidian';
import { LLMProxyClient, LLMUsage } from '../api/llmClient';
import { PromptBuilder } from '../api/promptBuilder';
import { ProofreadDiffItem, ProofreadOptions } from '../types/proofread';
import { MarkdownFormatter } from './markdownFormatter';
import { getTranslation } from '../i18n';

/**
 * 마크다운 문서 교열(맞춤법, 문법, 서식 보정 등)을 총괄하는 코어 파이프라인 엔진
 * - LLM 호출 프롬프트 구성 및 JSON 형식 결과 파싱
 * - 사용자 활성 카테고리(화이트리스트) 기반 필터링
 * - 동아시아 볼드 공백 보정 및 타임스탬프 삭제 후처리 자동 통합
 */
export class ProofreadingEngine {
  private client: LLMProxyClient;
  private displayLanguage?: string;

  constructor(client: LLMProxyClient, displayLanguage?: string) {
    this.client = client;
    this.displayLanguage = displayLanguage;
  }

  /** UI 표시 언어 변경 동기화 */
  setDisplayLanguage(lang?: string) {
    this.displayLanguage = lang;
  }

  /**
   * 마크다운 텍스트에 대해 교열 파이프라인을 실행합니다.
   * @param markdownContent 검사할 마크다운 원문
   * @param options 맞춤법, 문법, 타임스탬프 삭제 등 교열 세부 옵션
   * @param customInstruction 사용자 임의 지시사항 (선택)
   * @returns 교열 제안 항목 목록(items), 소요 시간, 모델 정보 등
   */
  async runProofreading(
    markdownContent: string,
    options: ProofreadOptions,
    customInstruction?: string,
    signal?: AbortSignal
  ): Promise<{
    items: ProofreadDiffItem[];
    totalTimeMs: number;
    tokensPerSec?: number;
    model: string;
    usage?: LLMUsage;
    id?: string;
    finish_reason?: string;
    system_fingerprint?: string;
    created?: number;
    providerUsed?: 'primary' | 'secondary';
    failedOver?: boolean;
  }> {
    if (signal?.aborted) {
      const abortError = new Error('Task was cancelled by the user.');
      abortError.name = 'AbortError';
      throw abortError;
    }

    const t = getTranslation(this.displayLanguage);
    const hasCustomInstruction = Boolean(customInstruction && customInstruction.trim());
    const hasOtherProofOptions = Boolean(
      options.checkSpelling ||
      options.checkGrammar ||
      options.improveExpression ||
      options.searchCitation ||
      options.checkConsistency ||
      hasCustomInstruction
    );

    // 타임스탬프 삭제 단독 실행 시 LLM 호출 없이 로컬 결정론적 정제만 즉시 수행
    if (options.removeTimestamps && !hasOtherProofOptions) {
      const startTime = Date.now();
      const timestampCleaned = MarkdownFormatter.cleanScriptTimestamps(markdownContent);
      const items: ProofreadDiffItem[] = timestampCleaned !== markdownContent
        ? [{
            id: 'timestamp_clean_auto',
            original: t.diffModal.timestampOriginal,
            replacement: t.diffModal.timestampReplacement,
            category: 'timestamp',
            explanation: t.diffModal.timestampExplanation,
            approved: true
          }]
        : [];
      return {
        items,
        totalTimeMs: Date.now() - startTime,
        model: 'Local Timestamp Cleaner'
      };
    }

    const lang = this.displayLanguage || 'ko';
    // 타임스탬프 정제는 cleanScriptTimestamps()가 전담하므로 LLM에는 나머지 교열 항목만 요청해 중복/토큰 낭비 방지
    const llmOptions: ProofreadOptions = options.removeTimestamps
      ? { ...options, removeTimestamps: false }
      : options;
    const { system, user } = PromptBuilder.buildProofreadingPrompt(markdownContent, llmOptions, customInstruction, lang);

    const response = await this.client.chatCompletion(
      [
        { role: 'system', content: system },
        { role: 'user', content: user }
      ],
      { temperature: 0.2, signal }
    );

    // 출력이 토큰 한도로 잘린 경우(finish_reason === 'length') JSON이 중간에 끊겨 조용히 0건이 되는 것을 방지하기 위해 사용자에게 알림
    if (response.finish_reason === 'length') {
      console.warn('[Assistant Emily] Proofreading output truncated (finish_reason=length); parsed items may be incomplete.');
      new Notice('⚠️ 교정 응답이 길이 제한으로 잘렸습니다. 결과가 불완전할 수 있으니 문서를 나누어 다시 시도해 주세요.', 8000);
    }

    const allowedCategories = new Set<string>();
    if (options.checkSpelling) {
      allowedCategories.add('spelling');
    }
    if (options.checkGrammar) {
      allowedCategories.add('grammar');
    }
    if (options.improveExpression) {
      allowedCategories.add('expression');
    }
    if (options.searchCitation) {
      allowedCategories.add('citation');
    }
    if (options.checkConsistency) {
      allowedCategories.add('consistency');
    }

    let items = this.parseResponseItems(response.content);

    // Whitelist filtering: discard hallucinated/unrequested category items unless editor gave custom instructions
    // 카테고리 미선택(allowedCategories 비어있음) + 사용자 지시 없음 상태에서도 필터를 생략하지 않고
    // 전면 필터링하여 LLM이 반환한 모든 항목이 무검증 통과되는 것을 방지합니다.
    if (!hasCustomInstruction) {
      items = items.filter(item => allowedCategories.has(item.category));
    }

    if (options.removeTimestamps) {
      const timestampCleaned = MarkdownFormatter.cleanScriptTimestamps(markdownContent);
      if (timestampCleaned !== markdownContent) {
        items.unshift({
          id: 'timestamp_clean_auto',
          original: t.diffModal.timestampOriginal,
          replacement: t.diffModal.timestampReplacement,
          category: 'timestamp',
          explanation: t.diffModal.timestampExplanation,
          approved: true
        });
      }
    }

    return {
      items,
      totalTimeMs: response.totalTimeMs,
      tokensPerSec: response.tokensPerSec,
      model: response.model,
      usage: response.usage,
      id: response.id,
      finish_reason: response.finish_reason,
      system_fingerprint: response.system_fingerprint,
      created: response.created,
      providerUsed: response.providerUsed,
      failedOver: response.failedOver
    };
  }

  private parseResponseItems(content: string): ProofreadDiffItem[] {
    try {
      let jsonStr = MarkdownFormatter.stripThinkingProcess(content.trim());
      const codeBlockMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
      if (codeBlockMatch) {
        jsonStr = codeBlockMatch[1];
      }

      interface ParsedProofreadResult {
        items?: Array<Partial<ProofreadDiffItem>>;
      }
      const parsed = JSON.parse(jsonStr) as ParsedProofreadResult;
      if (Array.isArray(parsed?.items)) {
        return parsed.items.map((item: Partial<ProofreadDiffItem>, idx: number) => ({
          id: item.id || `item_${idx + 1}`,
          original: item.original || '',
          replacement: item.replacement || '',
          category: item.category || 'spelling',
          explanation: item.explanation || '',
          approved: true
        }));
      }
      return [];
    } catch {
      console.warn('[Assistant Emily] Could not parse LLM proofread response as JSON:', content);
      return [];
    }
  }
}
