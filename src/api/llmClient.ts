import { requestUrl, RequestUrlResponse } from 'obsidian';
import { EmilySettings } from '../types/settings';
import { PromptBuilder } from './promptBuilder';
import {
  resolveEffectiveApiKey,
  resolveEffectiveEndpoint,
  getEffectiveModelForDevice,
  applyPortOrUrl,
  isLocalEndpoint
} from '../utils/deviceKeyManager';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface StreamChunkCallback {
  (chunk: string, totalTokensApprox: number): void;
}

export interface LLMUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  prompt_tokens_details?: {
    cached_tokens?: number;
    audio_tokens?: number;
    [key: string]: unknown;
  };
  completion_tokens_details?: {
    reasoning_tokens?: number;
    audio_tokens?: number;
    accepted_prediction_tokens?: number;
    rejected_prediction_tokens?: number;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface LLMResponse {
  content: string;
  totalTimeMs: number;
  tokensPerSec?: number;
  model: string;
  id?: string;
  created?: number;
  system_fingerprint?: string;
  finish_reason?: string;
  usage?: LLMUsage;
  rawResponse?: unknown;
  providerUsed?: 'primary' | 'secondary';
  failedOver?: boolean;
}

export interface ProviderConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  keySource?: 'local' | 'profile' | 'global';
  urlSource?: 'local' | 'profile' | 'global';
  profileName?: string;
  port?: string;
}

export type ProviderId = 'primary' | 'secondary';
export type ActiveProviderOption = 'primary' | 'secondary' | 'auto';

export interface ProviderTestResult {
  success: boolean;
  message: string;
  latencyMs: number;
  model: string;
  error?: string;
  keySource?: 'local' | 'profile' | 'global';
  urlSource?: 'local' | 'profile' | 'global';
  profileName?: string;
  testedKey?: string;
  testedUrl?: string;
  isLocalhost?: boolean;
}


interface ChatCompletionPayload {
  model: string;
  messages: ChatMessage[];
  temperature: number;
  max_tokens?: number;
  response_format?: { type: string };
  stream?: boolean;
  reasoning?: {
    effort?: string;
    exclude?: boolean;
    max_tokens?: number;
  };
}

interface ChatCompletionChoice {
  message?: {
    content?: string;
    role?: string;
  };
  finish_reason?: string;
}

interface ChatCompletionApiResponse {
  id?: string;
  model?: string;
  created?: number;
  system_fingerprint?: string;
  choices?: ChatCompletionChoice[];
  usage?: LLMUsage;
  data?: Array<{ id: string; name?: string }>;
}

/**
 * OpenAI 호환 LLM API 통신을 전담하는 기기 프로필 기반 클라이언트 클래스
 * - 기기 프로필(Device Profile: os.hostname())에 의해 유효하게 결정된 엔드포인트 및 API Key 사용
 * - 포트 자동 탐색(Port Auto-Probe) 및 401 오류 시 후보 키 자동 진단(Auto-Probe) 지원
 * - Obsidian 네이티브 requestUrl API를 사용하여 CORS 제약 없이 통신
 */
export class LLMProxyClient {
  private config: ProviderConfig;

  /**
   * LLMProxyClient 생성자
   * @param baseUrl 기본 API 엔드포인트 URL (후행 슬래시 자동 제거)
   * @param apiKey 기본 API 인증 토큰 (미입력 시 인증 헤더 제외)
   * @param defaultModel 기본 요청 모델 (기본값: 'auto')
   */
  constructor(baseUrl: string, apiKey: string, defaultModel = 'auto') {
    this.config = {
      baseUrl: baseUrl.replace(/\/+$/, ''),
      apiKey,
      model: defaultModel
    };
  }

  /**
   * 전체 플러그인 설정을 반영하여 기기 프로필 기반 구성을 일괄 갱신합니다.
   */
  updateMultiConfig(settings: EmilySettings) {
    const keyEffective = resolveEffectiveApiKey(settings);
    const urlEffective = resolveEffectiveEndpoint(settings);
    const effectiveModel = getEffectiveModelForDevice(settings);
    this.config = {
      baseUrl: urlEffective.url,
      apiKey: keyEffective.key,
      model: effectiveModel || settings.modelName || 'auto',
      keySource: keyEffective.source,
      urlSource: urlEffective.source,
      profileName: keyEffective.profileName || urlEffective.profileName,
      port: urlEffective.port
    };
  }

  getConfig(): ProviderConfig {
    return this.config;
  }

  /**
   * 엔드포인트를 대상으로 LLM HTTP 요청을 직접 수행합니다.
   */
  private async executeSingleProviderRequest(
    messages: ChatMessage[],
    options?: {
      model?: string;
      temperature?: number;
      max_tokens?: number;
      response_format?: { type: string };
      signal?: AbortSignal;
      /**
       * (#42) 테스트·진단 요청용 키/엔드포인트 오버라이드.
       * 공유 config를 변형하지 않고 요청에만 적용되어,
       * 진단 실행 중 다른 작업의 chatCompletion이 테스트용 키·URL을 읽는
       * 경쟁 상태를 원천 차단한다.
       */
      endpointOverride?: { baseUrl?: string; apiKey?: string };
    }
  ): Promise<LLMResponse> {
    const config = this.config;
    const startTime = Date.now();
    const model = options?.model || config.model || 'auto';
    const baseUrl = (options?.endpointOverride?.baseUrl ?? config.baseUrl).replace(/\/+$/, '');
    const apiKey = options?.endpointOverride?.apiKey ?? config.apiKey;
    const endpoint = `${baseUrl}/chat/completions`;

    if (options?.signal?.aborted) {
      const abortError = new Error('Task was cancelled by the user.');
      abortError.name = 'AbortError';
      throw abortError;
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    };

    if (apiKey) {
      headers['Authorization'] = `Bearer ${apiKey}`;
    }

    const payload: ChatCompletionPayload = {
      model,
      messages,
      temperature: options?.temperature ?? 0.3,
    };

    if (options?.max_tokens) {
      payload.max_tokens = options.max_tokens;
    }

    if (options?.response_format) {
      payload.response_format = options.response_format;
    }

    // OpenRouter 또는 reasoning/thinking 지원 모델의 reasoning 토큰 누출 방지
    const isReasoningOrOpenRouter = baseUrl.includes('openrouter.ai') ||
      /(?:note|r1|reasoning|thinking|qwq)/i.test(model);
    if (isReasoningOrOpenRouter) {
      payload.reasoning = {
        effort: 'none',
        exclude: true
      };
    }

    // 타임아웃 상수는 30초 (연결 테스트 및 일반 요청 모두 무기한 대기 방지)
    const TIMEOUT_MS = 30000;
    // Obsidian 환경에서 window.setTimeout 반환 타입이 런타임(number)과 타입 정의(NodeJS.Timeout)가 불일치하여
    // 타이머 식별자를 unknown으로 보관하고 window.clearTimeout에 전달한다.
    let timeoutId: unknown;
    const clearTimeoutSafely = (id: unknown): void => {
      if (id !== undefined) {
        window.clearTimeout(id as number);
      }
    };
    let onAbortRef: (() => void) | undefined;

    const requestPromise: Promise<RequestUrlResponse> = requestUrl({
      url: endpoint,
      method: 'POST',
      headers,
      body: JSON.stringify(payload)
    });

    const abortPromise = new Promise<never>((_, reject) => {
      onAbortRef = () => {
        const abortError = new Error('Task was cancelled by the user.');
        abortError.name = 'AbortError';
        reject(abortError);
      };

      const onTimeout = () => {
        const timeoutError = new Error(`LLM 요청 타임아웃 (${TIMEOUT_MS / 1000}초). 서버 응답이 없습니다.`);
        timeoutError.name = 'AbortError'; // 타임아웃도 중단으로 취급하여 엔진에서 취소로 인식하게 함
        reject(timeoutError);
      };

      // 1) 사용자 중단 신호(AbortSignal) 감시
      if (options?.signal) {
        if (options.signal.aborted) {
          onAbortRef();
          return;
        }
        options.signal.addEventListener('abort', onAbortRef, { once: true });
      }

      // 2) 시스템 타임아웃 타이머
      timeoutId = window.setTimeout(onTimeout, TIMEOUT_MS);
    });

    try {
      const response = await Promise.race([requestPromise, abortPromise]);

      if (response.status >= 400) {
        throw new Error(`HTTP ${response.status}: ${response.text}`);
      }

      // 응답 본문이 유효한 JSON이 아닐 경우(HTML 에러 페이지 등) 대비 보호
      let data: ChatCompletionApiResponse;
      try {
        data = response.json as ChatCompletionApiResponse;
        if (!data || typeof data !== 'object') {
          throw new Error('Response body is empty or not an object');
        }
      } catch {
        const snippet = response.text ? response.text.substring(0, 200).trim() : 'No text body';
        throw new Error(`응답 본문을 파싱할 수 없습니다 (유효한 JSON이 아님). 서버 메시지: ${snippet}`);
      }

      const choice = data.choices?.[0];
      const content = choice?.message?.content || '';
      const totalTimeMs = Date.now() - startTime;
      const usage = data.usage;
      const completionTokens = usage?.completion_tokens ?? Math.round(content.length / 3);
      const tokensPerSec = totalTimeMs > 0 ? Math.round((completionTokens / (totalTimeMs / 1000)) * 10) / 10 : 0;

      return {
        content,
        totalTimeMs,
        tokensPerSec,
        model: data.model || model,
        id: data.id,
        created: data.created,
        system_fingerprint: data.system_fingerprint,
        finish_reason: choice?.finish_reason,
        usage: usage ? {
          prompt_tokens: usage.prompt_tokens,
          completion_tokens: usage.completion_tokens,
          total_tokens: usage.total_tokens,
          prompt_tokens_details: usage.prompt_tokens_details,
          completion_tokens_details: usage.completion_tokens_details,
          ...usage
        } : undefined,
        rawResponse: data,
        providerUsed: 'primary',
        failedOver: false
      };
    } finally {
      // 타이머 및 리스너 정리 (누수 방지)
      if (timeoutId) clearTimeoutSafely(timeoutId);
      if (options?.signal && onAbortRef) {
        options.signal.removeEventListener('abort', onAbortRef);
      }
    }
  }

  /**
   * 지정된 엔드포인트에 대해 연결 테스트를 수행합니다.
   * 다형성 지원: testProvider('primary', locale, timePeriod) 및 testProvider(locale, timePeriod) 모두 지원
   */
  async testProvider(
    arg1: string,
    arg2?: string,
    arg3?: string,
    arg4?: string,
    arg5?: string
  ): Promise<ProviderTestResult> {
    let locale = arg1;
    let timePeriod = arg2 || 'afternoon';
    let overrideKey: string | undefined = arg3;
    let overrideUrl: string | undefined = arg4;

    if (arg1 === 'primary' || arg1 === 'secondary') {
      locale = arg2 || 'English';
      timePeriod = arg3 || 'afternoon';
      overrideKey = arg4;
      overrideUrl = arg5;
    }

    const config = this.config;
    if (!config || !config.baseUrl) {
      return {
        success: false,
        message: '',
        latencyMs: 0,
        model: '',
        error: 'Not configured'
      };
    }

    const effectiveKey = overrideKey !== undefined ? overrideKey : config.apiKey;
    const effectiveUrl = overrideUrl !== undefined ? overrideUrl.replace(/\/+$/, '') : config.baseUrl;
    const effectiveKeySource = overrideKey !== undefined ? 'local' : config.keySource;
    const effectiveUrlSource = overrideUrl !== undefined ? 'local' : config.urlSource;
    const effectiveProfile = (overrideKey !== undefined || overrideUrl !== undefined) ? undefined : config.profileName;
    const isLocal = isLocalEndpoint(effectiveUrl);

    const startTime = Date.now();
    const { system, user } = PromptBuilder.buildGreetingPrompt(locale, timePeriod);

    try {
      // (#42) 공유 config를 변형하지 않고 요청에만 오버라이드를 적용해
      // 테스트 중 다른 작업의 chatCompletion이 테스트용 키·URL을 읽는 경쟁 상태를 제거
      const response = await this.executeSingleProviderRequest([
        { role: 'system', content: system },
        { role: 'user', content: user }
      ], {
        temperature: 0.3,
        max_tokens: 200,
        endpointOverride: {
          apiKey: overrideKey,
          baseUrl: overrideUrl
        }
      });

      const cleanedGreeting = PromptBuilder.cleanGreetingMessage(response.content);

      return {
        success: true,
        message: cleanedGreeting,
        latencyMs: Date.now() - startTime,
        model: response.model,
        keySource: effectiveKeySource,
        urlSource: effectiveUrlSource,
        profileName: effectiveProfile,
        testedKey: effectiveKey ? (effectiveKey.length <= 6 ? '...' : effectiveKey.substring(0, 2) + '...' + effectiveKey.substring(effectiveKey.length - 2)) : '',
        testedUrl: effectiveUrl,
        isLocalhost: isLocal
      };
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      return {
        success: false,
        message: '',
        latencyMs: Date.now() - startTime,
        model: config.model || 'unknown',
        error: errorMsg,
        keySource: effectiveKeySource,
        urlSource: effectiveUrlSource,
        profileName: effectiveProfile,
        testedKey: effectiveKey ? (effectiveKey.length <= 6 ? '...' : effectiveKey.substring(0, 2) + '...' + effectiveKey.substring(effectiveKey.length - 2)) : '',
        testedUrl: effectiveUrl,
        isLocalhost: isLocal
      };
    }
  }

  /**
   * 401 인증 실패 시 등록된 후보 키들을 순차 테스트하여 유효한 키를 자동 탐색합니다.
   */
  async probeWorkingKey(
    arg1: unknown,
    arg2?: unknown,
    arg3?: unknown,
    arg4?: unknown
  ): Promise<{ workingKey: string; result: ProviderTestResult } | null> {
    let locale = 'English';
    let timePeriod = 'afternoon';
    let candidateKeys: string[] = [];

    if (Array.isArray(arg1)) {
      candidateKeys = arg1 as string[];
      if (typeof arg2 === 'string') locale = arg2;
      if (typeof arg3 === 'string') timePeriod = arg3;
    } else if (typeof arg1 === 'string' && (arg1 === 'primary' || arg1 === 'secondary')) {
      if (typeof arg2 === 'string') locale = arg2;
      if (typeof arg3 === 'string') timePeriod = arg3;
      if (Array.isArray(arg4)) candidateKeys = arg4 as string[];
    } else if (typeof arg1 === 'string') {
      locale = arg1;
      if (typeof arg2 === 'string') timePeriod = arg2;
      if (Array.isArray(arg3)) candidateKeys = arg3 as string[];
    }

    for (const key of candidateKeys) {
      if (!key || !key.trim()) continue;
      try {
        const res = await this.testProvider(locale, timePeriod, key.trim());
        if (res.success) {
          return { workingKey: key.trim(), result: res };
        }
      } catch {
        // 다음 키 계속 탐색
      }
    }
    return null;
  }

  /**
   * 로컬 엔드포인트 연결 실패 시 후보 포트들을 순회하여 응답하는 포트를 자동 탐색합니다.
   */
  async probeWorkingPort(
    arg1: unknown,
    arg2?: unknown,
    arg3?: unknown,
    arg4?: unknown
  ): Promise<{ workingPort: number; workingUrl: string; result: ProviderTestResult } | null> {
    let locale = 'English';
    let timePeriod = 'afternoon';
    let candidatePorts: number[] = [];

    if (Array.isArray(arg1)) {
      candidatePorts = arg1 as number[];
      if (typeof arg2 === 'string') locale = arg2;
      if (typeof arg3 === 'string') timePeriod = arg3;
    } else if (typeof arg1 === 'string' && (arg1 === 'primary' || arg1 === 'secondary')) {
      if (typeof arg2 === 'string') locale = arg2;
      if (typeof arg3 === 'string') timePeriod = arg3;
      if (Array.isArray(arg4)) candidatePorts = arg4 as number[];
    } else if (typeof arg1 === 'string') {
      locale = arg1;
      if (typeof arg2 === 'string') timePeriod = arg2;
      if (Array.isArray(arg3)) candidatePorts = arg3 as number[];
    }

    const config = this.config;
    if (!config || !config.baseUrl) return null;

    for (const port of candidatePorts) {
      const testUrl = applyPortOrUrl(config.baseUrl, String(port));
      try {
        const res = await this.testProvider(locale, timePeriod, undefined, testUrl);
        // 통신 성공이거나, 최소한 401(인증 실패)이라도 떴다면 포트가 열려있고 살아있는 서버임
        if (res.success || (res.error && res.error.includes('401'))) {
          return { workingPort: port, workingUrl: testUrl, result: res };
        }
      } catch {
        // 다음 포트 계속 탐색
      }
    }
    return null;
  }

  /**
   * (#59 P5) FreeLLMAPI 엔드포인트 여부를 감지합니다.
   * 통합 인증 키 접두사(`freellmapi-`) 또는 기본 포트(3001) 패턴으로 판별하며,
   * 감지 시 전용 모델 목록 필터(`?available=true`)를 사용해 현재 호출 가능한
   * 모델만 조회합니다.
   */
  private isFreeLLMApiEndpoint(baseUrl: string, apiKey?: string): boolean {
    const key = String(apiKey ?? '').trim().toLowerCase();
    if (key.startsWith('freellmapi-')) return true;
    return /:3001(\/|$)/.test(String(baseUrl || '').toLowerCase());
  }

  /**
   * OpenAI 호환 GET {baseUrl}/models 호출로 사용 가능한 모델 ID 목록을 조회합니다.
   * (#59 P0) 설정 화면의 '모델 목록 가져오기' 버튼에서 사용되며, 성공 시 모델 ID
   * 문자열 배열을, 실패 시 오류 메시지를 반환합니다.
   * (#59 P5) FreeLLMAPI 엔드포인트 감지 시 전용 필터 `?available=true`를 붙여
   * 현재 실제 호출 가능한 모델만 조회하고, 실패하면 일반 /models로 폴백합니다.
   */
  async fetchModels(
    baseUrl: string,
    apiKey?: string,
    signal?: AbortSignal
  ): Promise<{ success: boolean; modelIds: string[]; error?: string }> {
    const effectiveUrl = (baseUrl || this.config?.baseUrl || '').replace(/\/+$/, '');
    if (!effectiveUrl) {
      return { success: false, modelIds: [], error: 'Not configured' };
    }

    const isFreeLLM = this.isFreeLLMApiEndpoint(effectiveUrl, apiKey);
    const primaryUrl = isFreeLLM ? `${effectiveUrl}/models?available=true` : `${effectiveUrl}/models`;

    const requestModelList = async (url: string): Promise<{ success: boolean; modelIds: string[]; error?: string }> => {
      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json'
        };
        const effectiveKey = apiKey ?? this.config?.apiKey;
        if (effectiveKey) {
          headers['Authorization'] = `Bearer ${effectiveKey}`;
        }

        const response: RequestUrlResponse = await requestUrl({
          url,
          method: 'GET',
          headers,
          throw: false
        });

        if (response.status < 200 || response.status >= 300) {
          return {
            success: false,
            modelIds: [],
            error: `HTTP ${response.status}`
          };
        }

        const json = response.json as { data?: Array<{ id?: string }>; id?: string } | null;
        const entries = Array.isArray(json?.data) ? json.data : (json && typeof json === 'object' ? [json] : []);
        const modelIds = entries
          .map((entry) => (entry && typeof entry.id === 'string' ? entry.id : ''))
          .filter((id) => id.length > 0);

        return { success: true, modelIds };
      } catch (err: unknown) {
        const errorMsg = err instanceof Error ? err.message : String(err);
        return { success: false, modelIds: [], error: errorMsg };
      }
    };

    const primary = await requestModelList(primaryUrl);

    // (#59 P5) FreeLLMAPI 전용 필터 호출이 실패하면(오래된 서버 버전 등) 일반 /models로 폴백
    if (isFreeLLM && !primary.success && primaryUrl !== `${effectiveUrl}/models`) {
      return await requestModelList(`${effectiveUrl}/models`);
    }
    return primary;
  }

  /**
   * OpenAI 호환 엔드포인트(/chat/completions)로 챗 완성 요청을 전송합니다.
   */
  async chatCompletion(
    messages: ChatMessage[],
    options?: {
      model?: string;
      temperature?: number;
      max_tokens?: number;
      response_format?: { type: string };
      signal?: AbortSignal;
      providerId?: ProviderId;
    }
  ): Promise<LLMResponse> {
    try {
      return await this.executeSingleProviderRequest(messages, options);
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw err;
      }
      if (options?.signal?.aborted) {
        const abortErr = new Error('Task was cancelled by the user.');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error('[Assistant Emily] LLM request failed:', err);
      throw new Error(`LLM 통신 실패: ${errMsg}`);
    }
  }
}

