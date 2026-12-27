import { App, Notice, TFile } from 'obsidian';
import { LLMProxyClient, LLMUsage, LLMResponse } from '../api/llmClient';
import { PromptBuilder } from '../api/promptBuilder';
import { TranslationOptions, TranslationResult } from '../types/translation';
import { MarkdownFormatter } from './markdownFormatter';
import { MarkdownMasker } from './markdownMasker';
import { getTranslation } from '../i18n';
import { TranslationJobQueue, TranslationJob } from './translationJobQueue';

/**
 * 마크다운 문서 번역 및 1:1 병기를 전담하는 코어 파이프라인 엔진
 * - 대용량 문서의 헤딩/문단 기반 스마트 청킹(Smart Chunking)
 * - 옵시디언 고유 문법 마스킹 & 100% 무손실 복원
 * - 단락별 원문 병기(paragraph_bilingual) 포맷팅
 * - 동아시아 볼드 공백 후처리
 */
interface TranslationStats {
  totalTimeMs: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  lastModel: string;
  lastResponse: LLMResponse | null;
  /** 품질 검증(미번역 누출·CoT 독백 등)을 통과하지 못한 청크 수 */
  failedChunkCount: number;
}

export class TranslationEngine {
  private client: LLMProxyClient;
  private app: App;
  private displayLanguage?: string;
  private queue: TranslationJobQueue;
  private currentJob: TranslationJob | null;
  private chunkCache: Map<string, Map<number, string>> = new Map();
  private readonly CHUNK_SIZE_THRESHOLD = 1800;
  private readonly CHUNK_RETRY_LIMIT = 3;
  private readonly CHUNK_THROTTLE_MS = 250;
  private readonly MAX_TRUNCATION_SPLIT_DEPTH = 5;
  private readonly MIN_SPLITTABLE_CHUNK_LENGTH = 200;
  /** overwrite 전략에서 실패 청크 비율이 이 값을 이상이면 원문 덮어쓰기를 금지하고 새 파일로 폴백 */
  private readonly FAILED_CHUNK_OVERWRITE_THRESHOLD = 0.5;

  constructor(client: LLMProxyClient, app: App, displayLanguage?: string) {
    this.client = client;
    this.app = app;
    this.displayLanguage = displayLanguage;
    this.queue = new TranslationJobQueue(app);
    this.currentJob = null;
  }

  addJobToQueue(file: TFile, options: TranslationOptions): void {
    this.queue.addJob(file, options);
  }

  async processNextJob(signal?: AbortSignal): Promise<TranslationJob | null> {
    const job = this.queue.processNextJob(signal);
    if (!job) return null;

    this.currentJob = job;
    return job;
  }

  /** UI 표시 언어 변경 동기화 */
  setDisplayLanguage(lang?: string) {
    this.displayLanguage = lang;
  }

  /**
   * runTranslation 실행에 사용할 번역 작업을 큐에서 확정합니다.
   * 1) 재개(resume): 진행 중이던 동일 파일 작업이 있으면 그대로 이어받습니다.
   * 2) 큐 처리: 해당 파일의 pending 작업을 processing으로 전환해 인계받습니다.
   * 3) 단독 실행: 큐에 작업이 없는 기존 호출 경로(addJobToQueue 없이 runTranslation 직접 호출)를
   *    지원하기 위해 작업을 등록한 뒤 인계받습니다 (기존 동작 호환 유지).
   */
  private resolveJobForRun(
    activeFile: TFile,
    options: TranslationOptions,
    signal?: AbortSignal
  ): TranslationJob {
    if (
      this.currentJob &&
      this.currentJob.file.path === activeFile.path &&
      this.currentJob.status === 'processing'
    ) {
      this.currentJob.options = options;
      return this.currentJob;
    }

    const pendingJob = this.queue.getPendingJobs().find(j => j.file.path === activeFile.path);
    if (pendingJob) {
      this.queue.updateJobStatus(activeFile, 'processing');
      pendingJob.options = options;
      this.currentJob = pendingJob;
      return pendingJob;
    }

    this.addJobToQueue(activeFile, options);
    const job = this.queue.processNextJob(signal);
    if (!job) {
      throw new Error('No jobs in queue');
    }
    this.currentJob = job;
    return job;
  }

  /**
   * 청크 단위 체크포인트를 저장합니다 (파일 경로 × 청크 인덱스 기준).
   * LLM 네트워크 오류(예: 502)로 번역이 중단된 경우, 재시작 시 이미 완료된
   * 청크를 재요청하지 않고 체크포인트에서 이어서 진행할 수 있도록 합니다.
   * 동일 청크 인덱스에 재저장하면 기존 값을 덮어씁니다 (가장 최근 결과가 유효).
   */
  saveChunkResult(job: TranslationJob, chunkIndex: number, result: string): void {
    const cacheKey = job.file.path;
    if (!this.chunkCache.has(cacheKey)) {
      this.chunkCache.set(cacheKey, new Map());
    }
    this.chunkCache.get(cacheKey)!.set(chunkIndex, result);
  }

  /**
   * 저장된 청크 체크포인트를 조회합니다.
   * @returns 저장된 청크 결과 문자열. 저장 이력이 없으면 null (빈 문자열 ''은 유효한 체크포인트)
   */
  loadChunkResult(job: TranslationJob, chunkIndex: number): string | null {
    const cacheKey = job.file.path;
    if (!this.chunkCache.has(cacheKey)) return null;
    const chunkMap = this.chunkCache.get(cacheKey)!;
    return chunkMap.get(chunkIndex) ?? null;
  }

  /**
   * 일시적 네트워크/프록시 장애(502/503/504/fetch failed 등)에 대해 지수 백오프 재시도를 수행합니다.
   * FreeLLMAPI의 업스트림 다중 장애 극복(Failover) 아키텍처를 클라이언트 파이프라인에서 보조합니다.
   */
  private async executeWithRetry<T>(
    requestFn: () => Promise<T>,
    signal?: AbortSignal
  ): Promise<T> {
    let lastError: Error | null = null;

    for (let attempt = 1; attempt <= this.CHUNK_RETRY_LIMIT; attempt++) {
      if (signal?.aborted) {
        const abortError = new Error('Task was cancelled by the user.');
        abortError.name = 'AbortError';
        throw abortError;
      }

      try {
        return await requestFn();
      } catch (err: unknown) {
        const errMsg = err instanceof Error ? err.message : String(err);

        // 사용자 취소(AbortError)는 즉시 전파
        if (err instanceof Error && err.name === 'AbortError') {
          throw err;
        }

        // 일시적 네트워크/게이트웨이 장애 여부 판별
        const isTransientError = /status 502|status 503|status 504|Bad Gateway|Gateway Timeout|Service Unavailable|fetch failed|ECONNREFUSED|ETIMEDOUT|Network Error|socket hang up/i.test(errMsg);

        lastError = err instanceof Error ? err : new Error(errMsg);

        if (!isTransientError) {
          throw err;
        }

        if (attempt < this.CHUNK_RETRY_LIMIT) {
          const backoffMs = 1000 * Math.pow(2, attempt - 1);
          console.warn(`[Assistant Emily] Transient network error on attempt ${attempt}/${this.CHUNK_RETRY_LIMIT}: ${errMsg}. Retrying in ${backoffMs}ms...`);
          await new Promise(resolve => window.setTimeout(resolve, backoffMs));
        }
      }
    }

    throw lastError || new Error('Max retry attempts exceeded for LLM request.');
  }

  /**
   * 번역 파이프라인을 실행합니다.
   * @param activeFile 번역 대상 Obsidian TFile 객체
   * @param markdownContent 번역할 마크다운 본문
   * @param options 번역 세부 옵션 (출발어, 도착어, 문체, 스타일, 주석 번역 여부 등)
   * @param customInstruction 사용자 추가 자연어 지시
   * @param onProgress 청크별 번역 진행률 콜백 (현재 청크 번호, 전체 청크 개수)
   * @returns 번역 결과 객체 및 소요 시간, 토큰 사용량 정보
   */
  async runTranslation(
    activeFile: TFile,
    markdownContent: string,
    options: TranslationOptions,
    customInstruction?: string,
    onProgress?: (current: number, total: number, provider?: 'primary' | 'secondary') => void,
    signal?: AbortSignal
  ): Promise<{
    result: TranslationResult;
    totalTimeMs: number;
    tokensPerSec?: number;
    model: string;
    usage?: LLMUsage;
    id?: string;
    finish_reason?: string;
    system_fingerprint?: string;
    created?: number;
    providerUsed?: 'primary' | 'secondary' | 'distributed';
    failedOver?: boolean;
  }> {
    if (signal?.aborted) {
      const abortError = new Error('Task was cancelled by the user.');
      abortError.name = 'AbortError';
      throw abortError;
    }

    // 0. 큐 통합: 이 실행에 사용할 번역 작업을 큐에서 확정 (pending → processing)
    const job = this.resolveJobForRun(activeFile, options, signal);

    // 0-0. 타임스탬프 삭제 토글이 ON인 경우 번역/재번역 전 스크립트 타임스탬프 제거 및 문단 연결 선행 적용
    let preparedMarkdown = markdownContent;
    if (options.removeTimestamps) {
      preparedMarkdown = MarkdownFormatter.cleanScriptTimestamps(preparedMarkdown);
    }

    // 0-1. 음성 전사(STT) 구두점 누락으로 인한 숫자 연쇄 병합 왜곡 선제 방지
    // (예: "Claude 101 13 lessons" -> "Claude 101: 13 lessons")
    const contentToTranslate = MarkdownFormatter.disambiguateSpokenNumberSequences(preparedMarkdown);

    // 1. 단락별 원문 병기(paragraph_bilingual)의 경우 전용 결정론적 파이프라인 또는 단일/청크 번역 수행
    const chunks = this.splitIntoSmartChunks(contentToTranslate, this.CHUNK_SIZE_THRESHOLD);
    const totalChunks = chunks.length;

    // 작업에 청크 배열을 동기화 (진행률 표시 및 재개 지점 계산에 사용)
    job.chunks = chunks;

    let accumulatedTranslatedMarkdown = '';
    let processedChunkCount = 0;
    let resumedChunkCount = 0;
    const stats: TranslationStats = {
      totalTimeMs: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      lastModel: 'auto',
      lastResponse: null,
      failedChunkCount: 0
    };

    try {
      for (let i = 0; i < totalChunks; i++) {
        if (signal?.aborted) {
          const abortError = new Error('Task was cancelled by the user.');
          abortError.name = 'AbortError';
          throw abortError;
        }

        // 빈 청크 건너뛰기 (진행률 보정을 위해 실제 처리된 청크 카운터 사용)
        const actualChunkIndex = processedChunkCount;
        const chunk = chunks[i];
        if (!chunk || !chunk.trim()) {
          // 빈 청크는 건너뛰되 진행률 콜백은 아직 호출하지 않음
          continue;
        }

        processedChunkCount++;

        if (onProgress) {
          // 실제 처리된 청크 수에 기반한 정확한 진행률 보고
          onProgress(actualChunkIndex + 1, totalChunks);
        }

        // 체크포인트 확인: 이전 실행에서 저장된 결과가 있으면 LLM 재요청 없이 재사용
        const cachedResult = this.loadChunkResult(job, i);
        if (cachedResult !== null) {
          resumedChunkCount++;
          job.currentChunkIndex = i + 1;
          job.lastChunkResult = cachedResult;
          accumulatedTranslatedMarkdown += (accumulatedTranslatedMarkdown ? '\n\n' : '') + cachedResult.trim();
          // [checkpoint] Chunk restored from in-memory cache; skipping LLM request.
          continue;
        }

        // 청크 간 안전 스로틀링 (Inter-chunk Throttling): 연속 요청으로 인한 프록시 부하 방지
        if (i > 0) {
          await new Promise(resolve => window.setTimeout(resolve, this.CHUNK_THROTTLE_MS));
        }

        // 단일 청크 번역 (finish_reason === 'length' 시 폐기 후 청크 재분할 재요청)
        const { restoredChunk, isValidTranslation } = await this.translateChunkWithTruncationRecovery(
          chunk,
          options,
          customInstruction,
          signal,
          stats,
          0
        );

        if (!isValidTranslation) {
          // 검증 실패 청크 누적 — overwrite 전략의 품질 가드(비율 임계값)에 사용
          stats.failedChunkCount++;
        }

        accumulatedTranslatedMarkdown += (accumulatedTranslatedMarkdown ? '\n\n' : '') + restoredChunk.trim();

        // 체크포인트 저장: 검증을 통과한 청크만 저장해 재개 시 재번역 대상에서 제외
        if (isValidTranslation) {
          this.saveChunkResult(job, i, restoredChunk);
        }
        job.currentChunkIndex = i + 1;
        job.lastChunkResult = restoredChunk;
      }
    } catch (err) {
      // 실행 실패 시 작업 상태를 'failed'로 기록. 저장된 체크포인트는 재개 시 재사용을 위해 보존됨
      this.queue.updateJobStatus(job.file, 'failed');
      throw err;
    }

    if (signal?.aborted) {
      const abortError = new Error('Task was cancelled by the user.');
      abortError.name = 'AbortError';
      throw abortError;
    }

    const isTargetKoreanGlobal = (options.targetLanguage || '').includes('한국어') || (options.targetLanguage || '').toLowerCase().includes('korean');

    // 1-0. 번역 결과물에서 띄어쓰기 생략으로 인해 숫자가 왜곡된 경우(예: '10113개 강의') 원본 대조 자동 자가 치유
    accumulatedTranslatedMarkdown = MarkdownFormatter.fixMergedNumberSequences(
      accumulatedTranslatedMarkdown,
      markdownContent
    );

    // 1-1. 웹 클리핑 타임스탬프는 제거하지 않고 원형 및 문장 단위 유지

    // 1-2. 한국어 번역 대상 중국어 간체자/한자 누출 사후 정제
    if (isTargetKoreanGlobal) {
      accumulatedTranslatedMarkdown = MarkdownFormatter.cleanChineseLeakage(accumulatedTranslatedMarkdown);
    }

    // 2. Obsidian Flavored Markdown (OFM) 전용 무손실 정규화 및 렌더링 자가 치유 수행
    // (헤딩 개행 보정, 콜아웃 연속성, 테이블 구조 정합, HTML 태그 정제 및 동아시아 볼드 조사 공백 자동 처리)
    let finalTranslatedMarkdown = MarkdownFormatter.normalizeObsidianMarkdown(accumulatedTranslatedMarkdown);

    // 2-0a. 타임스탬프 삭제 OFF 시 원문 줄 시작 타임스탬프 앞 줄바꿈 결정론적 보존
    if (!options.removeTimestamps) {
      finalTranslatedMarkdown = MarkdownFormatter.preserveTimestampLineBreaks(markdownContent, finalTranslatedMarkdown);
    }

    // 2-0. 원본 동영상 링크 및 임베드(![](https://...), <iframe...>) 100% 무손실 확정 복원
    finalTranslatedMarkdown = MarkdownFormatter.ensureVideoEmbedsPreserved(markdownContent, finalTranslatedMarkdown);

    // 2-1. 사용자 선택 서식 제거 (볼드체, 기울이기, 취소선, 하이라이트)
    if (options.formatStripOptions) {
      finalTranslatedMarkdown = MarkdownFormatter.stripMarkdownDecorations(
        finalTranslatedMarkdown,
        options.formatStripOptions
      );
    }

    // 3. 단락별 원문 병기(paragraph_bilingual) 결정론적 1:1 결합 검증 및 정위
    if (options.scope === 'paragraph_bilingual') {
      finalTranslatedMarkdown = this.formatDeterministicBilingual(contentToTranslate, finalTranslatedMarkdown);
    }

    const result: TranslationResult = {
      translatedMarkdown: finalTranslatedMarkdown,
      originalMarkdown: markdownContent,
      chunksCount: totalChunks
    };

    // 작업 완료 처리: 큐 상태 갱신, 체크포인트 캐시 정리(stale 재사용 방지), 현재 작업 해제
    this.queue.updateJobStatus(job.file, 'completed');
    this.chunkCache.delete(job.file.path);
    if (this.currentJob && this.currentJob.file.path === job.file.path) {
      this.currentJob = null;
    }

    if (resumedChunkCount > 0) {
      // [checkpoint] Translation resumed from ${resumedChunkCount}/${totalChunks} checkpointed chunks.
    }

    // 4. 보존 전략(Preservation Strategy) 파일 적용
    await this.applyPreservationStrategy(activeFile, markdownContent, finalTranslatedMarkdown, options, result, {
      failedChunkCount: stats.failedChunkCount,
      totalChunks: processedChunkCount
    });

    const calculatedTokensPerSec = stats.totalTimeMs > 0 && stats.completionTokens > 0
      ? Number(((stats.completionTokens / stats.totalTimeMs) * 1000).toFixed(1))
      : stats.lastResponse?.tokensPerSec;

    return {
      result,
      totalTimeMs: stats.totalTimeMs,
      tokensPerSec: calculatedTokensPerSec,
      model: stats.lastModel,
      usage: stats.totalTokens > 0 ? {
        prompt_tokens: stats.promptTokens,
        completion_tokens: stats.completionTokens,
        total_tokens: stats.totalTokens
      } : stats.lastResponse?.usage,
      id: stats.lastResponse?.id,
      finish_reason: stats.lastResponse?.finish_reason,
      system_fingerprint: stats.lastResponse?.system_fingerprint,
      created: stats.lastResponse?.created,
      providerUsed: 'primary',
      failedOver: false
    };
  }

  /**
   * 응답 메타데이터(모델, 소요 시간, 토큰 사용량)를 누적 통계에 반영합니다.
   */
  private recordResponseStats(stats: TranslationStats, response: LLMResponse): void {
    stats.lastResponse = response;
    stats.lastModel = response.model || stats.lastModel;
    stats.totalTimeMs += response.totalTimeMs || 0;
    if (response.usage) {
      stats.promptTokens += response.usage.prompt_tokens || 0;
      stats.completionTokens += response.usage.completion_tokens || 0;
      stats.totalTokens += response.usage.total_tokens || 0;
    }
  }

  /**
   * LLM 응답이 토큰 한도로 잘렸을 때(finish_reason === 'length') 결과를 폐기하고
   * 청크를 재분할하여 다시 번역합니다. 분할 불가/깊이 초과 시 null을 반환합니다.
   */
  private async retryBySplittingTruncatedChunk(
    chunk: string,
    options: TranslationOptions,
    customInstruction: string | undefined,
    signal: AbortSignal | undefined,
    stats: TranslationStats,
    depth: number
  ): Promise<{ restoredChunk: string; isValidTranslation: boolean } | null> {
    if (depth >= this.MAX_TRUNCATION_SPLIT_DEPTH) {
      return null;
    }
    const split = this.splitChunkForTruncation(chunk);
    if (!split) {
      return null;
    }

    console.warn(
      `[Assistant Emily] Splitting truncated chunk (depth ${depth + 1}/${this.MAX_TRUNCATION_SPLIT_DEPTH}): ${split.left.length} + ${split.right.length} chars.`
    );
    const leftResult = await this.translateChunkWithTruncationRecovery(
      split.left,
      options,
      customInstruction,
      signal,
      stats,
      depth + 1
    );
    const rightResult = await this.translateChunkWithTruncationRecovery(
      split.right,
      options,
      customInstruction,
      signal,
      stats,
      depth + 1
    );
    return {
      restoredChunk: `${leftResult.restoredChunk}${split.separator}${rightResult.restoredChunk}`,
      isValidTranslation: leftResult.isValidTranslation && rightResult.isValidTranslation
    };
  }

  /**
   * 잘린 청크를 문단 → 줄바꿈 → 문장 경계 순으로 가장 가까운 지점에서 분할합니다.
   * 경계가 없으면 고정 길이 하드 분할로 폴백합니다.
   */
  private splitChunkForTruncation(chunk: string): { left: string; right: string; separator: string } | null {
    const trimmed = chunk.trim();
    if (trimmed.length < this.MIN_SPLITTABLE_CHUNK_LENGTH) {
      return null;
    }

    const mid = Math.floor(trimmed.length / 2);
    const windowSize = Math.max(80, Math.floor(trimmed.length * 0.25));
    const minIndex = Math.max(1, mid - windowSize);
    const maxIndex = Math.min(trimmed.length - 1, mid + windowSize);

    let splitIndex = this.findNearestBoundaryIndex(trimmed, /(?:\r?\n){2,}/g, mid, minIndex, maxIndex);
    if (splitIndex < 0) {
      splitIndex = this.findNearestBoundaryIndex(trimmed, /\r?\n/g, mid, minIndex, maxIndex);
    }
    if (splitIndex < 0) {
      splitIndex = this.findNearestBoundaryIndex(trimmed, /[.!?。！？]\s+/g, mid, minIndex, maxIndex);
    }
    if (splitIndex < 0) {
      splitIndex = mid; // 고정 길이 하드 분할 폴백
    }

    const left = trimmed.slice(0, splitIndex).trim();
    const right = trimmed.slice(splitIndex).trim();
    if (!left || !right) {
      return null;
    }

    // 분할 지점의 원본 공백(예: 문단 구분 \n\n, 문장 구분 공백)을 보존
    const whitespaceMatch = trimmed.slice(splitIndex).match(/^\s*/);
    const separator = whitespaceMatch ? whitespaceMatch[0] : '';
    return { left, right, separator };
  }

  private findNearestBoundaryIndex(
    text: string,
    pattern: RegExp,
    mid: number,
    minIndex: number,
    maxIndex: number
  ): number {
    let bestIndex = -1;
    let bestDistance = Number.MAX_SAFE_INTEGER;
    const regex = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      const index = match.index + match[0].length;
      if (index < minIndex || index > maxIndex) {
        continue;
      }
      const distance = Math.abs(index - mid);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = index;
      }
    }
    return bestIndex;
  }

  /**
   * 단일 청크를 번역합니다.
   * - 기본 요청이 finish_reason === 'length'면 결과를 폐기하고 청크를 재분할해 재요청합니다.
   * - 자가 치유(Self-Healing) 재시도 응답도 동일하게 finish_reason === 'length'를 검사합니다.
   * - 그 외 품질 검증/정제/복원 파이프라인을 수행합니다.
   */
  private async translateChunkWithTruncationRecovery(
    chunk: string,
    options: TranslationOptions,
    customInstruction: string | undefined,
    signal: AbortSignal | undefined,
    stats: TranslationStats,
    depth: number
  ): Promise<{ restoredChunk: string; isValidTranslation: boolean }> {
    // 마크다운 고유 문법 및 보호 요소 마스킹 (위키링크, 태그, 콜아웃, 수식, 코드블록 등)
    const maskResult = MarkdownMasker.mask(chunk, {
      translateCodeComments: options.translateCodeComments
    });

    const { system, user } = PromptBuilder.buildTranslationPrompt(
      maskResult.maskedText,
      options,
      customInstruction
    );

    // 지수 백오프 재시도 래퍼 적용 (502/503/504/fetch failed 등 일시적 통신 장애 대응)
    const response = await this.executeWithRetry(
      () => this.client.chatCompletion(
        [
          { role: 'system', content: system },
          { role: 'user', content: user }
        ],
        {
          temperature: 0.3,
          max_tokens: 4096,
          signal
        }
      ),
      signal
    );

    this.recordResponseStats(stats, response);

    if (response.finish_reason === 'length') {
      console.warn(`[Assistant Emily] Translation output truncated (finish_reason=length) for chunk of ${chunk.length} chars at depth ${depth}.`);
      const splitResult = await this.retryBySplittingTruncatedChunk(chunk, options, customInstruction, signal, stats, depth);
      if (splitResult) {
        return splitResult;
      }
      console.warn('[Assistant Emily] Truncated chunk cannot be split further; keeping processed output.');
    }

    // 마크다운 코드블록 래핑 언래핑 (LLM 래핑일 때만 제거, 원문 코드블록은 보존)
    let chunkTranslated = this.unwrapLlmOuterCodeFence(
      MarkdownFormatter.stripThinkingProcess(response.content.trim()),
      chunk
    );

    // 코드블록 내부 잔여 thinking 태그/블록 2차 정제
    chunkTranslated = MarkdownFormatter.stripThinkingProcess(chunkTranslated);

    // 타임스탬프 삭제 OFF 시, LLM이 줄바꿈을 지우거나 단일 \n으로 병합한 타임스탬프 토큰 앞의 줄바꿈 복원
    if (!options.removeTimestamps) {
      chunkTranslated = this.restoreTimestampTokenNewlines(chunkTranslated, maskResult.maskMap);
    }

    // 마스킹 토큰 원본 복원 & 프론트매터 보존
    let restoredChunk = MarkdownMasker.restore(
      chunkTranslated,
      maskResult.maskMap,
      maskResult.frontmatter
    );

    // 한국어 번역인데 한글이 없거나 번역 본문이 비어있는 경우 (독백만 뱉고 잘린 경우)
    const isTargetKorean = (options.targetLanguage || '').includes('한국어') || (options.targetLanguage || '').toLowerCase().includes('korean');

    // 한국어 번역인 경우 중국어 간체자/한자 유출(Cross-lingual Leakage) 정제
    if (isTargetKorean) {
      restoredChunk = MarkdownFormatter.cleanChineseLeakage(restoredChunk);
    }

    const validation = this.validateTranslationQuality(chunk, restoredChunk, options.targetLanguage);
    let isValidTranslation = validation.isValid;

    // 번역 실패 감지 시 (미번역 영어 누출 또는 CoT 독백 등) 1회 엄격한 다이렉트 프롬프트로 자가 치유(Self-Healing) 재시도
    if (!isValidTranslation && chunk.trim().length > 30) {
      console.warn(`[Assistant Emily] Model '${stats.lastModel}' produced invalid translation (${validation.reason}). Initiating self-healing retry...`);
      const preserveLineBreaksNote = !options.removeTimestamps && PromptBuilder.hasTimestampPatterns(maskResult.maskedText)
        ? '\nPreserve all timestamps and original line breaks (\\n) 1:1 without merging/reflowing lines, and translate literally line by line.'
        : '';
      const retryUserPrompt = `[CRITICAL - TRANSLATE 100% INTO ${options.targetLanguage} NOW]\nYou previously outputted untranslated English text or monologue. That is STRICTLY PROHIBITED.\nYou MUST translate EVERY SINGLE ENGLISH SENTENCE into ${options.targetLanguage}. NEVER copy or output untranslated English text.${preserveLineBreaksNote}\nOutput ONLY the complete translated markdown.\n\n[Source Text]\n${maskResult.maskedText}`;
      const retryResponse = await this.executeWithRetry(
        () => this.client.chatCompletion(
          [
            { role: 'system', content: `You are an exact markdown translator. Output ONLY the translated markdown text in ${options.targetLanguage}. Do NOT write any thoughts, notes, or explanations.` },
            { role: 'user', content: retryUserPrompt }
          ],
          {
            temperature: 0.1,
            max_tokens: 4096,
            signal
          }
        ),
        signal
      );

      // 재시도 미채택 시 복원할 원래 응답 메타데이터 보존 (채택 응답과 최종 메타데이터 불일치 방지)
      const adoptedResponse = stats.lastResponse;
      const adoptedModel = stats.lastModel;

      this.recordResponseStats(stats, retryResponse);

      // 재시도 응답도 잘림 여부 검사: 잘린 재시도는 채택하지 않고 청크 재분할 재요청
      if (retryResponse.finish_reason === 'length') {
        console.warn(`[Assistant Emily] Self-healing retry output truncated (finish_reason=length) for chunk of ${chunk.length} chars at depth ${depth}.`);
        stats.lastResponse = adoptedResponse;
        stats.lastModel = adoptedModel;
        const splitResult = await this.retryBySplittingTruncatedChunk(chunk, options, customInstruction, signal, stats, depth);
        if (splitResult) {
          return splitResult;
        }
        return { restoredChunk, isValidTranslation: false };
      }

      let retryTranslated = this.unwrapLlmOuterCodeFence(
        MarkdownFormatter.stripThinkingProcess(retryResponse.content.trim()),
        chunk
      );
      retryTranslated = MarkdownFormatter.stripThinkingProcess(retryTranslated);
      if (!options.removeTimestamps) {
        retryTranslated = this.restoreTimestampTokenNewlines(retryTranslated, maskResult.maskMap);
      }
      const retryRestored = MarkdownMasker.restore(
        retryTranslated,
        maskResult.maskMap,
        maskResult.frontmatter
      );

      const retryCheck = this.validateTranslationQuality(chunk, retryRestored, options.targetLanguage);
      if (retryCheck.isValid) {
        restoredChunk = retryRestored;
        isValidTranslation = true;
      } else {
        // 재시도 결과가 검증을 통과하지 못하면 원래 채택 응답의 메타데이터를 유지
        stats.lastResponse = adoptedResponse;
        stats.lastModel = adoptedModel;
      }
    }

    if (!isValidTranslation && chunk.trim().length > 30) {
      // [Graceful Resilience]: 전체 번역을 중단(Fatal Throw)시키지 않고,
      // 정제된 결과물을 보존하여 끝까지 파일 생성을 완주합니다.
      console.warn(
        `[Assistant Emily] Model '${stats.lastModel}' produced partial or incomplete translation for chunk of ${chunk.length} chars. Proceeding with sanitized content to ensure completion.`
      );
    }

    return { restoredChunk, isValidTranslation };
  }

  /**
   * 마스킹된 타임스탬프 토큰(__EMILY_TIMESTAMP_N__) 앞의 줄바꿈을 복원합니다.
   * 비목록 타임스탬프는 옵시디언 읽기 모드에서 문단이 합쳐지지 않도록 \n\n을 보장합니다.
   */
  private restoreTimestampTokenNewlines(text: string, maskMap: Map<string, string>): string {
    return text.replace(/([^\r\n])(?:\r?\n)?[ \t]*(__EMILY_TIMESTAMP_\d+__)/g, (full, prevChar: string, token: string, offset: number) => {
      const originalTs = maskMap.get(token) || '';
      const isBullet = /^[ \t]*[-*+•]\s+/.test(originalTs);
      if (isBullet) {
        return `${prevChar}\n${token}`;
      }
      // 참고: 정규식이 \n\n을 가로질러 매칭할 수 없으므로([ \t]*는 개행을 소비하지 않음),
      // 토큰 앞에 \n\n이 이미 있는 경우는 아예 매칭되지 않아 자연 보존됩니다.
      // 이 분기는 매칭 시작 직전 문자가 \n이고 매칭 내부에 개행이 있는 구조
      // (예: 본문 행 바로 다음 줄의 타임스탬프 "본문\n토큰")에서 기존 단일 줄바꿈을
      // \n\n으로 확장하지 않고 그대로 보존하기 위한 분기입니다.
      if (offset > 0 && text[offset - 1] === '\n' && full.includes('\n')) {
        return full;
      }
      return `${prevChar}\n\n${token}`;
    });
  }

  /**
   * 번역 품질 및 유효성을 다각도로 검증합니다 (미번역 원문 복사, 영어 블록 잔여, CoT 독백 등 검출).
   */
  private validateTranslationQuality(
    originalChunk: string,
    translatedChunk: string,
    targetLanguage: string
  ): { isValid: boolean; reason?: string } {
    if (!translatedChunk || !translatedChunk.trim()) {
      return { isValid: false, reason: 'Empty translation output' };
    }

    const isKorean = (targetLanguage || '').includes('한국어') || (targetLanguage || '').toLowerCase().includes('korean');
    if (isKorean) {
      const hangulMatches = translatedChunk.match(/[가-힣]/g) || [];
      const stripped = translatedChunk.replace(/\s+/g, '');

      // 한글이 아예 없거나 너무 짧은 경우
      if (hangulMatches.length < 3 && stripped.length > 30) {
        return { isValid: false, reason: 'No Korean characters found' };
      }

      // 200자 이상의 거대한 미번역 영어 문단이 남아있는 경우 검출 (원문 복사 누출)
      const paragraphs = translatedChunk.split(/\n{2,}/);
      for (const p of paragraphs) {
        const trimmed = p.trim();
        // 마크다운 임베드, 코드블록, 링크, 위키링크는 제외
        if (/^(?:!\[|```|<iframe|https?:\/\/|\[\[)/.test(trimmed)) continue;
        if (trimmed.length > 200) {
          const latinLetters = (trimmed.match(/[a-zA-Z]/g) || []).length;
          const hangulInPara = (trimmed.match(/[가-힣]/g) || []).length;
          // 영어 알파벳이 75% 이상이고 한글이 10자 미만이면 영어 원문 미번역 누출!
          if (latinLetters / trimmed.length > 0.75 && hangulInPara < 10) {
            return { isValid: false, reason: 'Detected untranslated English paragraph block' };
          }
        }
      }
    }

    return { isValid: true };
  }

  /**
   * 대용량 마크다운 문서를 헤딩(##, ###), 문단 단위 및 문장 단위로 스마트 청킹합니다.
   * - 코드펜스(``` / ~~~), 블록 수식($$...$$), 주석(%%...%%), 콜아웃/인용(>) 쌍의 열림-닫힘 균형을 추적하여
   *   블록 내부에서는 절대 분할하지 않습니다. (청크 경계 마스킹 우회 방지)
   * - 보호 블록이 maxChunkLength보다 크면 분할하지 않고 단일 청크로 격리합니다.
   * - 일반 텍스트는 maxChunkLength(기본 2,500자)를 초과하지 않도록 줄/문장/고정 길이 하드 분할을 수행합니다.
   */
  splitIntoSmartChunks(markdown: string, maxChunkLength: number = 2500): string[] {
    if (!markdown || markdown.length <= maxChunkLength) {
      return [markdown];
    }

    const { frontmatter, body } = MarkdownFormatter.extractFrontmatter(markdown);
    const blocks = this.extractAtomicMarkdownBlocks(body);
    const rawChunks: string[] = [];
    let currentChunkParts: string[] = [];
    let currentLength = 0;

    const flushCurrent = () => {
      if (currentChunkParts.length > 0) {
        rawChunks.push(currentChunkParts.join('\n\n'));
        currentChunkParts = [];
        currentLength = 0;
      }
    };

    for (const block of blocks) {
      const text = block.text.trim();
      if (!text) continue;

      if (block.protectedBlock) {
        // 보호 블록(코드펜스/수식/주석/콜아웃)은 내부를 절대 분할하지 않음
        if (text.length > maxChunkLength) {
          flushCurrent();
          rawChunks.push(text);
        } else if (currentLength + text.length + 2 > maxChunkLength && currentChunkParts.length > 0) {
          flushCurrent();
          currentChunkParts.push(text);
          currentLength = text.length + 2;
        } else {
          currentChunkParts.push(text);
          currentLength += text.length + 2;
        }
        continue;
      }

      if (text.length > maxChunkLength) {
        flushCurrent();
        this.pushSplitNormalBlock(text, maxChunkLength, rawChunks);
        continue;
      }

      if (currentLength + text.length > maxChunkLength && currentChunkParts.length > 0) {
        flushCurrent();
      }
      currentChunkParts.push(text);
      currentLength += text.length + 2;
    }
    flushCurrent();

    // 공백/개행만 있는 빈 청크 원천 배제 (보호 블록은 분할하지 않고 원자 단위 유지)
    const validChunks = rawChunks.map(c => c.trim()).filter(c => c.length > 0);

    // 첫 번째 청크에 원본 프론트매터 결합
    if (frontmatter && validChunks.length > 0) {
      validChunks[0] = `${frontmatter}\n${validChunks[0]}`;
    }

    return validChunks.length > 0 ? validChunks : [markdown];
  }

  /**
   * 코드펜스/블록 수식/주석/콜아웃 등 보호 블록을 원자 단위로 분리합니다.
   * 블록의 열림-닫힘 균형을 추적하여 블록 중간에서 청크가 나뉘지 않도록 합니다.
   */
  private extractAtomicMarkdownBlocks(body: string): Array<{ text: string; protectedBlock: boolean }> {
    const lines = body.split(/\r?\n/);
    const blocks: Array<{ text: string; protectedBlock: boolean }> = [];
    let buffer: string[] = [];
    let bufferProtected = false;
    let fenceChar = '';
    let fenceLen = 0;
    let inMathBlock = false;
    let inCommentBlock = false;
    let inQuoteBlock = false;

    const pushBlock = () => {
      const text = buffer.join('\n').trim();
      if (text) blocks.push({ text, protectedBlock: bufferProtected });
      buffer = [];
      bufferProtected = false;
    };
    const countToken = (line: string, token: string): number => line.split(token).length - 1;

    for (const line of lines) {
      const trimmed = line.trim();

      // 코드펜스 내부: 닫는 펜스가 나올 때까지 무조건 유지
      if (fenceChar) {
        buffer.push(line);
        const closeMatch = trimmed.match(/^(`{3,}|~{3,})\s*$/);
        if (closeMatch && closeMatch[1][0] === fenceChar && closeMatch[1].length >= fenceLen) {
          fenceChar = '';
          fenceLen = 0;
          pushBlock();
        }
        continue;
      }

      // 블록 수식($$...$$) 내부
      if (inMathBlock) {
        buffer.push(line);
        if (countToken(line, '$$') % 2 === 1) {
          inMathBlock = false;
          pushBlock();
        }
        continue;
      }

      // 주석(%%...%%) 내부
      if (inCommentBlock) {
        buffer.push(line);
        if (countToken(line, '%%') % 2 === 1) {
          inCommentBlock = false;
          pushBlock();
        }
        continue;
      }

      // 콜아웃/인용(>) 블록: 인용 접두사가 이어지는 동안 유지
      if (inQuoteBlock) {
        if (/^\s*>/.test(line)) {
          buffer.push(line);
          continue;
        }
        inQuoteBlock = false;
        pushBlock();
      }

      // 코드펜스 시작
      const openFence = trimmed.match(/^(`{3,}|~{3,})(.*)$/);
      if (openFence) {
        const marker = openFence[1];
        bufferProtected = true;
        buffer.push(line);
        if (openFence[2].includes(marker)) {
          // 한 줄에서 열고 닫은 형태
          pushBlock();
        } else {
          fenceChar = marker[0];
          fenceLen = marker.length;
        }
        continue;
      }

      // 블록 수식 시작
      if (countToken(line, '$$') % 2 === 1) {
        inMathBlock = true;
        bufferProtected = true;
        buffer.push(line);
        continue;
      }

      // 주석 시작
      if (countToken(line, '%%') % 2 === 1) {
        inCommentBlock = true;
        bufferProtected = true;
        buffer.push(line);
        continue;
      }

      // 인용/콜아웃 시작
      if (/^\s*>/.test(line)) {
        inQuoteBlock = true;
        bufferProtected = true;
        buffer.push(line);
        continue;
      }

      if (!trimmed) {
        pushBlock();
        continue;
      }

      buffer.push(line);
    }

    pushBlock();
    return blocks;
  }

  /**
   * 일반 텍스트 블록이 maxChunkLength를 초과할 때 줄 → 문장 → 고정 길이 하드 분할 순으로 분할합니다.
   */
  private pushSplitNormalBlock(text: string, maxChunkLength: number, rawChunks: string[]): void {
    const lines = text.split(/\r?\n/);
    if (lines.length > 1) {
      let subLines: string[] = [];
      let subLength = 0;
      const flushLines = () => {
        if (subLines.length > 0) {
          rawChunks.push(subLines.join('\n').trim());
          subLines = [];
          subLength = 0;
        }
      };
      for (const line of lines) {
        if (line.length > maxChunkLength) {
          flushLines();
          this.pushHardSplit(line, maxChunkLength, rawChunks);
          continue;
        }
        if (subLength + line.length > maxChunkLength && subLines.length > 0) {
          flushLines();
        }
        subLines.push(line);
        subLength += line.length + 1;
      }
      flushLines();
      return;
    }

    const sentences = text.split(/(?<=[.?!])\s+/);
    let subSentences: string[] = [];
    let subLength = 0;
    const flushSentences = () => {
      if (subSentences.length > 0) {
        rawChunks.push(subSentences.join(' ').trim());
        subSentences = [];
        subLength = 0;
      }
    };
    for (const sentence of sentences) {
      if (sentence.length > maxChunkLength) {
        flushSentences();
        this.pushHardSplit(sentence, maxChunkLength, rawChunks);
        continue;
      }
      if (subLength + sentence.length > maxChunkLength && subSentences.length > 0) {
        flushSentences();
      }
      subSentences.push(sentence);
      subLength += sentence.length + 1;
    }
    flushSentences();
  }

  private pushHardSplit(text: string, maxChunkLength: number, rawChunks: string[]): void {
    for (let offset = 0; offset < text.length; offset += maxChunkLength) {
      const piece = text.slice(offset, offset + maxChunkLength).trim();
      if (piece.length > 0) {
        rawChunks.push(piece);
      }
    }
  }

  /**
   * LLM이 출력 전체를 코드펜스로 감싼 경우에만 외곽 펜스를 제거합니다.
   * - 첫 줄이 정확히 펜스(``` 또는 ```markdown 등)이고 마지막 줄이 정확히 닫는 펜스
   * - 내부 펜스 짝이 균형(짝수)이고, 제거 후에도 펜스 개수가 균형(짝수)
   * - 원문 청크 자체가 코드블록(펜스로 시작·끝)이면 실제 코드블록으로 보고 보존
   */
  private unwrapLlmOuterCodeFence(text: string, originalChunk?: string): string {
    const trimmed = text.trim();
    const lines = trimmed.split('\n');
    if (lines.length < 3) return trimmed;

    const firstLine = lines[0].trim();
    const lastLine = lines[lines.length - 1].trim();
    const openMatch = firstLine.match(/^(`{3,})[a-zA-Z0-9_-]*$/);
    if (!openMatch || lastLine !== openMatch[1]) return trimmed;

    // 원문 자체가 코드블록이면 실제 코드펜스를 보존
    if (originalChunk) {
      const origLines = originalChunk.trim().split('\n');
      if (origLines.length >= 2) {
        const origFirst = origLines[0].trim();
        const origLast = origLines[origLines.length - 1].trim();
        if (/^`{3,}/.test(origFirst) && /^`{3,}/.test(origLast)) {
          return trimmed;
        }
      }
    }

    const innerLines = lines.slice(1, -1);
    const innerFenceCount = innerLines.filter(l => /^`{3,}/.test(l.trim())).length;
    // 내부 펜스 짝 균형 검증
    if (innerFenceCount % 2 !== 0) return trimmed;

    const unwrapped = innerLines.join('\n');
    // 제거 후 펜스 개수 불균형 시 롤백
    const remainingFenceCount = unwrapped.split('\n').filter(l => /^`{3,}/.test(l.trim())).length;
    if (remainingFenceCount % 2 !== 0) return trimmed;

    return unwrapped;
  }

  /**
   * 단락별 원문 병기(paragraph_bilingual) 1:1 결정론적 정렬 포맷터
   */
  formatDeterministicBilingual(sourceMarkdown: string, translatedMarkdown: string): string {
    const t = getTranslation(this.displayLanguage);
    const { frontmatter, body: sourceBody } = MarkdownFormatter.extractFrontmatter(sourceMarkdown);
    const { body: transBody } = MarkdownFormatter.extractFrontmatter(translatedMarkdown);

    // 이미 1:1 병기 형태로 도착한 경우에만 그대로 반환:
    // 수평선('---') 존재만으로 판단하지 않고 병기 마커 라벨(예: '🌐 **번역**')을 확인
    const bilingualMarkerPattern = />\s*🌐\s*\*\*[^\n*]+\*\*\s*[:：]?/;
    if (bilingualMarkerPattern.test(transBody)) {
      return frontmatter ? `${frontmatter}${transBody.trimStart()}` : transBody;
    }

    const sourceParagraphs = sourceBody.split(/\n{2,}/).map(p => p.trim()).filter(Boolean);
    const transParagraphs = transBody.split(/\n{2,}/).map(p => p.trim()).filter(Boolean);

    if (sourceParagraphs.length > 0 && transParagraphs.length > 0) {
      const label = t.common.translationLabel;

      // 단락 수가 정확히 일치하는 경우에만 1:1 짝짓기
      if (sourceParagraphs.length === transParagraphs.length) {
        const pairedBody = this.pairBilingualParagraphs(sourceParagraphs, transParagraphs, label);
        return frontmatter ? `${frontmatter}${pairedBody}` : pairedBody;
      }

      // 단락 수 불일치: 헤딩/타임스탬프 앵커 기준으로 정렬 시도
      const anchored = this.alignBilingualByAnchors(sourceParagraphs, transParagraphs, label);
      if (anchored) {
        const pairedBody = anchored.join('\n\n');
        return frontmatter ? `${frontmatter}${pairedBody}` : pairedBody;
      }

      // 앵커 정렬 불가 시 잘못된 1:1 결합(한 칸 어긋남) 대신
      // 전체 원문을 그대로 보존하고 번역 블록을 병기하는 폴백
      const fallbackBody = this.buildWholeBilingualFallback(sourceParagraphs, transParagraphs, label);
      return frontmatter ? `${frontmatter}${fallbackBody}` : fallbackBody;
    }

    // 번역문이 비어 원문 유실이 우려되면 원문을 그대로 보존
    if (sourceParagraphs.length > 0 && transParagraphs.length === 0) {
      return sourceMarkdown;
    }

    return translatedMarkdown;
  }

  private formatBilingualPair(src: string, tr: string, label: string): string {
    return `${src}\n\n> 🌐 **${label}**:\n> ${tr.split('\n').join('\n> ')}`;
  }

  private formatBilingualTranslationOnly(tr: string, label: string): string {
    return `> 🌐 **${label}**:\n> ${tr.split('\n').join('\n> ')}`;
  }

  private pairBilingualParagraphs(srcs: string[], trs: string[], label: string): string {
    const paired: string[] = [];
    const maxLen = Math.max(srcs.length, trs.length);
    for (let i = 0; i < maxLen; i++) {
      const src = srcs[i] || '';
      const tr = trs[i] || '';
      if (src && tr) {
        paired.push(this.formatBilingualPair(src, tr, label));
      } else if (src) {
        paired.push(src);
      } else if (tr) {
        paired.push(this.formatBilingualTranslationOnly(tr, label));
      }
    }
    return paired.join('\n\n');
  }

  /**
   * 단락 수가 다른 경우 헤딩/타임스탬프 앵커의 종류·개수가 양쪽에서 일치할 때만
   * 앵커 사이 구간을 정렬하여 짝짓습니다. 신뢰할 수 없으면 null을 반환합니다.
   */
  private alignBilingualByAnchors(sourceParagraphs: string[], transParagraphs: string[], label: string): string[] | null {
    const getAnchorKind = (para: string): 'heading' | 'timestamp' | null => {
      const firstLine = para.split('\n')[0]?.trim() || '';
      if (/^#{1,6}\s+/.test(firstLine)) return 'heading';
      if (/^(?:[-*+]\s+)?\[?\d{1,2}:\d{2}(?::\d{2})?\]?/.test(firstLine)) return 'timestamp';
      return null;
    };
    const sourceKinds = sourceParagraphs.map(getAnchorKind);
    const transKinds = transParagraphs.map(getAnchorKind);
    const sourceAnchorIndices = sourceKinds.map((k, i) => (k ? i : -1)).filter(i => i >= 0);
    const transAnchorIndices = transKinds.map((k, i) => (k ? i : -1)).filter(i => i >= 0);

    if (sourceAnchorIndices.length === 0 || sourceAnchorIndices.length !== transAnchorIndices.length) {
      return null;
    }
    for (let a = 0; a < sourceAnchorIndices.length; a++) {
      if (sourceKinds[sourceAnchorIndices[a]] !== transKinds[transAnchorIndices[a]]) {
        return null;
      }
    }

    const blocks: string[] = [];
    let sCursor = 0;
    let tCursor = 0;
    const emitSegment = (sEnd: number, tEnd: number) => {
      const srcSeg = sourceParagraphs.slice(sCursor, sEnd);
      const trSeg = transParagraphs.slice(tCursor, tEnd);
      const minLen = Math.min(srcSeg.length, trSeg.length);
      for (let i = 0; i < minLen; i++) {
        blocks.push(this.formatBilingualPair(srcSeg[i], trSeg[i], label));
      }
      for (let i = minLen; i < srcSeg.length; i++) {
        blocks.push(srcSeg[i]);
      }
      for (let i = minLen; i < trSeg.length; i++) {
        blocks.push(this.formatBilingualTranslationOnly(trSeg[i], label));
      }
    };

    for (let a = 0; a < sourceAnchorIndices.length; a++) {
      const sAnchor = sourceAnchorIndices[a];
      const tAnchor = transAnchorIndices[a];
      emitSegment(sAnchor, tAnchor);
      blocks.push(this.formatBilingualPair(sourceParagraphs[sAnchor], transParagraphs[tAnchor], label));
      sCursor = sAnchor + 1;
      tCursor = tAnchor + 1;
    }
    emitSegment(sourceParagraphs.length, transParagraphs.length);
    return blocks;
  }

  private buildWholeBilingualFallback(sourceParagraphs: string[], transParagraphs: string[], label: string): string {
    const sourceText = sourceParagraphs.join('\n\n');
    const translationText = transParagraphs.join('\n\n');
    const quotedTranslation = translationText.split('\n').map(line => (line.trim() ? `> ${line}` : '>')).join('\n');
    return `${sourceText}\n\n> 🌐 **${label}**:\n${quotedTranslation}`;
  }

  /**
   * 보존 전략에 따라 문서 수정 또는 새 파일 생성
   * @param quality 품질 가드 통계 (실패 청크 수 / 총 청크 수) — overwrite 전략에서
   *                실패 비율이 임계값 이상이면 원문 덮어쓰기를 금지하고 새 파일로 폴백
   */
  async applyPreservationStrategy(
    activeFile: TFile,
    markdownContent: string,
    translatedMarkdown: string,
    options: TranslationOptions,
    result: Partial<TranslationResult>,
    quality?: { failedChunkCount: number; totalChunks: number }
  ): Promise<void> {
    const t = getTranslation(this.displayLanguage);

    if (options.preservation === 'new_file') {
      result.targetPath = await this.saveTranslationAsNewFile(activeFile, translatedMarkdown, options);
    } else if (options.preservation === 'append') {
      if (options.scope === 'selection') {
        result.appendedContent = translatedMarkdown;
      } else {
        const mergedContent = `${translatedMarkdown}\n\n---\n\n## 📄 ${t.common.originalDocHeader}\n\n${markdownContent}`;
        await this.app.vault.modify(activeFile, mergedContent);
        result.appendedContent = mergedContent;
      }
    } else {
      if (options.scope !== 'selection') {
        // 품질 가드: 검증 실패 청크 비율이 임계값 이상이면 미번역 원문이 문서를
        // 덮어쓰는 것을 방지하기 위해 overwrite 대신 새 파일로 폴백
        const failedRatio = quality && quality.totalChunks > 0
          ? quality.failedChunkCount / quality.totalChunks
          : 0;
        if (failedRatio >= this.FAILED_CHUNK_OVERWRITE_THRESHOLD) {
          console.warn(`[Assistant Emily] ${quality?.failedChunkCount}/${quality?.totalChunks} chunks failed validation; skipping overwrite to avoid saving untranslated source text.`);
          result.targetPath = await this.saveTranslationAsNewFile(activeFile, translatedMarkdown, options);
          new Notice(`${t.translationEngine.qualityFallbackNotice}: ${result.targetPath}`);
          return;
        }

        // stale 가드: 번역 시작 시점 내용과 현재 문서가 다르면(수 분 번역 동안의
        // 사용자 편집 등) 무음 덮어쓰기로 편집을 소실시키지 않고 새 파일로 폴백
        const currentContent = await this.app.vault.read(activeFile);
        if (currentContent !== markdownContent) {
          console.warn('[Assistant Emily] Document changed since translation started; skipping overwrite and saving to a new file to preserve user edits.');
          result.targetPath = await this.saveTranslationAsNewFile(activeFile, translatedMarkdown, options);
          new Notice(`${t.translationEngine.staleConflictNotice}: ${result.targetPath}`);
          return;
        }

        await this.app.vault.modify(activeFile, translatedMarkdown);
      }
    }
  }

  /**
   * 번역 결과를 새 파일로 저장합니다. 동일 초 타임스탬프 경로 충돌 시
   * 기존 파일을 무음 덮어쓰지 않고 `_2`, `_3`… 접미사로 새 경로를 탐색합니다.
   * @returns 실제로 생성된 파일 경로
   */
  private async saveTranslationAsNewFile(
    activeFile: TFile,
    translatedMarkdown: string,
    options: TranslationOptions
  ): Promise<string> {
    const parentPath = activeFile.parent ? activeFile.parent.path : '';
    const cleanBaseName = activeFile.basename.replace(/(?:_(?:selection|en|ko|ja|zh|zh-tw|de|fr|es|ru|trans)(?:_\d{8}(?:_\d{2,6})?)?)+$/i, '');
    const ext = activeFile.extension || 'md';
    const targetLangSuffix = this.getLanguageSuffix(options.targetLanguage);
    const timeSuffix = this.getTimestampSuffix();
    const scopeSuffix = options.scope === 'selection' ? '_selection' : '';
    const baseName = `${cleanBaseName}${scopeSuffix}_${targetLangSuffix}_${timeSuffix}`;

    let newFilePath = parentPath && parentPath !== '/' ? `${parentPath}/${baseName}.${ext}` : `${baseName}.${ext}`;
    if (this.app.vault.getAbstractFileByPath(newFilePath)) {
      // 동일 초 생성 충돌 — 기존 결과물을 소실시키지 않고 접미사로 새 경로 확보
      let counter = 2;
      while (this.app.vault.getAbstractFileByPath(newFilePath)) {
        const suffixedName = `${baseName}_${counter}`;
        newFilePath = parentPath && parentPath !== '/' ? `${parentPath}/${suffixedName}.${ext}` : `${suffixedName}.${ext}`;
        counter++;
      }
      console.warn(`[Assistant Emily] new_file path collision detected; using suffixed path: ${newFilePath}`);
    }

    await this.app.vault.create(newFilePath, translatedMarkdown);
    return newFilePath;
  }

  private getLanguageSuffix(targetLang: string): string {
    const lower = (targetLang || '').toLowerCase();
    // 언어 코드는 단어 경계 정확 매칭으로 판별 (부분 문자열 오탐 방지: chinese→es, french→en, portuguese→es 등)
    const codeMatch = (code: string) => new RegExp(`(?:^|[^a-z])${code}(?:$|[^a-z])`).test(lower);
    if (lower.includes('영어') || lower.includes('english') || codeMatch('en')) return 'en';
    if (lower.includes('한국어') || lower.includes('korean') || codeMatch('ko')) return 'ko';
    if (lower.includes('일본어') || lower.includes('japanese') || codeMatch('ja')) return 'ja';
    if (lower.includes('번체') || codeMatch('zh-tw')) return 'zh-tw';
    if (lower.includes('간체') || lower.includes('chinese') || codeMatch('zh-cn') || codeMatch('zh')) return 'zh';
    if (lower.includes('독일어') || lower.includes('german') || codeMatch('de')) return 'de';
    if (lower.includes('프랑스어') || lower.includes('french') || codeMatch('fr')) return 'fr';
    if (lower.includes('스페인어') || lower.includes('spanish') || codeMatch('es')) return 'es';
    if (lower.includes('러시아어') || lower.includes('russian') || codeMatch('ru')) return 'ru';
    return 'trans';
  }

  private getTimestampSuffix(date: Date = new Date()): string {
    const pad = (num: number) => num.toString().padStart(2, '0');
    const yyyy = date.getFullYear();
    const mm = pad(date.getMonth() + 1);
    const dd = pad(date.getDate());
    const hh = pad(date.getHours());
    const mi = pad(date.getMinutes());
    const ss = pad(date.getSeconds());
    return `${yyyy}${mm}${dd}_${hh}${mi}${ss}`;
  }
}

