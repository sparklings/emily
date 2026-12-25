import { TranslationScope, PreservationStrategy, TranslationTone, TranslationStyle } from './translation';

/**
 * YOLO 스타일 AI 프로바이더 등록 모델 항목
 */
export interface ProviderModelConfig {
  /** 모델 식별자 (calling ID, 예: 'qwen2.5:32b', 'gpt-4o', 'gemini-2.5-flash') */
  id: string;
  /** 사용자 친화적 표시 이름 (예: 'Qwen 2.5 32B') */
  displayName: string;
  /** 해당 모델 활성화 여부 */
  enabled: boolean;
}

/**
 * YOLO 스타일 등록된 AI 서비스 프로바이더 구성 인터페이스
 */
export interface AIProviderConfig {
  /** 고유 프로바이더 ID (예: 'goodus-primary', 'Home', 'Gemini') */
  id: string;
  /** 표시 이름 */
  name: string;
  /** 프로바이더 프리셋 ('openai' | 'gemini' | 'ollama' | 'anthropic' | 'vllm' | 'custom' 등) */
  preset: string;
  /** API 타입 ('openai-compatible' 등) */
  apiType: string;
  /** Base URL (예: 'http://10.201.21.65:8000/v1') */
  baseUrl: string;
  /** 인증용 API Key (로컬 LLM인 경우 빈 값 허용) */
  apiKey?: string;
  /** 이 프로바이더에 등록된 모델 목록 */
  models: ProviderModelConfig[];
  /** 사용자 정의 HTTP 헤더 목록 */
  customHeaders?: Record<string, string>;
  /** Stainless 라이브러리 전용 헤더 억제 여부 */
  noStainlessHeaders?: boolean;
  /** 네트워크 요청 방식 ('requestUrl' | 'fetch') */
  requestMethod?: 'requestUrl' | 'fetch';
  /** 응답 스트리밍 모드 ('sse' | 'chunk') */
  streamingMode?: 'sse' | 'chunk';
}

/**
 * 기기 식별자별 프로바이더 및 모델 바인딩 정보 (OneDrive 동기화 충돌 방지용)
 */
export interface DeviceBinding {
  /** 해당 기기에서 활성화할 프로바이더 ID */
  providerId: string;
  /** 해당 기기에서 기본으로 선택된 모델 ID (선택 사항) */
  modelId?: string;
}

/**
 * 다중 기기(집/회사 노트북) 로컬 LLM Proxy API Key 프로필
 */
export interface DeviceKeyProfile {
  /** 고유 식별자 */
  id: string;
  /** 기기 사용자 친화적 명칭 (예: '집 서재 PC', '회사 노트북 1', '작업실 PC 3') */
  name: string;
  /** OS 호스트명 매칭값 (예: 'G2300227', 'HOME-PC', 'DESKTOP-4PC') */
  hostname?: string;
  /** 기기 전용 Base URL 또는 포트 번호 (예: 'http://127.0.0.1:11434/v1' 또는 '11434') */
  url?: string;
  /** 기기 전용 로컬 API 키 */
  apiKey?: string;
  /** 기기 전용 모델 오버라이드 (선택 사항) */
  modelName?: string;
  // 하위 호환성 마이그레이션용 옵셔널 필드
  provider1Key?: string;
  provider2Key?: string;
  provider1Url?: string;
  provider2Url?: string;
}

/**
 * Assistant Emily 플러그인 전역 설정 인터페이스
 * - 옵시디언 데이터 저장소(data.json)에 영구 보존되는 사용자 구성 값
 */
export interface EmilySettings {
  /** OpenAI 호환 API 엔드포인트 URL (예: https://api.openai.com/v1, http://localhost:11434/v1) */
  apiBaseUrl: string;
  /** 설정 직렬화 시 호환성을 위한备用 baseUrl (data.json 로드 시 기본값 적용) */
  baseUrl?: string;
  /** LLM API 인증 토큰 (로컬 오프라인 LLM 사용 시 빈 문자열 허용) */
  apiKey: string;
  /** 사용할 LLM 모델 식별자 (auto, gpt-4o, gemini-3.6-flash 등) */
  modelName: string;

  // YOLO 스타일 AI 서비스 프로바이더 및 모델 관리 풀
  /** 등록된 AI 서비스 프로바이더 목록 (OneDrive 클라우드 동기화 풀) */
  providers?: AIProviderConfig[];
  /** 기기별(호스트명 키) 독립 프로바이더 및 모델 바인딩 맵 (다중 PC 동기화 충돌 방지 핵심) */
  deviceMappings?: Record<string, DeviceBinding>;
  /** 프로바이더 전역 기본값 ID */
  defaultProviderId?: string;

  // 다중 기기 환경설정 (Multi-Device Localhost Proxy Support - 하위 호환성 유지)
  /** 기기별 API Key 매핑 프로필 목록 (클라우드 동기화됨) */
  deviceProfiles?: DeviceKeyProfile[];
  /** 기기별 키 분기 기능 활성화 여부 */
  useDeviceKeyOverride?: boolean;
  /** 401 인증 실패 시 등록된 후보 키 자동 진단(Auto-Probe) 여부 */
  autoProbeCandidateKeys?: boolean;
  /** (Deprecated) 수동 기기 식별자는 볼트 밖 로컬 전용 파일로 이전됨 — data.json에는 저장 금지(항상 빈 값 유지) */
  currentDeviceHostname?: string;
  /** 현재 활성화된 기기 프로필 ID (Obsidian Plugin Data API로 저장) */
  activeProfileId?: string;

  /** 플러그인 UI 표시 언어 (auto: 옵시디언 언어 추종, ko: 한국어, en: 영어) */
  language: 'auto' | 'ko' | 'en';
  /** 한글/동아시아 마크다운 볼드(**) 공백 규칙 자동 교정 활성화 여부 */
  autoProofreadKoreanBold: boolean;
  /** 사이드바 우측 하단 플로팅 상하 스크롤 이동 버튼 표시 여부 */
  showFloatingScrollButtons: boolean;

  // 교열 기본 설정 (Proofreading Preferences)
  /** 사이드바 실행 시 맞춤법 검사 기본 선택 여부 */
  defaultProofreadSpelling: boolean;
  /** 사이드바 실행 시 문법 검사 기본 선택 여부 */
  defaultProofreadGrammar: boolean;
  /** 사이드바 실행 시 비디오 타임스탬프 삭제 기본 선택 여부 */
  defaultProofreadTimestamp: boolean;

  // 번역 기본 설정 (Translation Preferences)
  /** 번역 기능 기본 활성화 여부 */
  defaultTranslationEnabled: boolean;
  /** 기본 출발 언어 코드 (auto: 자동 감지) */
  defaultTranslationSource: string;
  /** 기본 도착 언어 코드 */
  defaultTranslationTarget: string;
  /** 번역 범위 정책 (selection: 선택 영역, all: 전체 문서, paragraph_bilingual: 단락별 1:1 병기) */
  defaultTranslationScope: TranslationScope;
  /** 번역 결과 보존 전략 (new_file: 새 파일 생성, append: 원문 하단 추가, overwrite: 원문 덮어쓰기) */
  defaultPreservationStrategy: PreservationStrategy;
  /** 번역 문체 (academic: 학술체, polite: 경어체, friendly: 친근체) */
  defaultTranslationTone: TranslationTone;
  /** 번역 스타일 (literal: 직역, balanced: 균형, natural: 의역) */
  defaultTranslationStyle: TranslationStyle;
  /** 코드 블록 내부 주석만 번역하고 코드는 보존할지 여부 */
  defaultTranslateCodeComments: boolean;
  /** DeepL 스타일 연속 단축키 (Ctrl+C+C 또는 Cmd+C+C) 빠른 선택 영역 번역 활성화 여부 */
  enableDoubleCtrlCTranslate?: boolean;

  // 편집 및 서식 제거 기본 설정 (Editing & Format Removal Preferences)
  /** 볼드체(**, __) 서식 제거 기본 선택 여부 */
  defaultStripBold: boolean;
  /** 기울이기(*, _) 서식 제거 기본 선택 여부 */
  defaultStripItalic: boolean;
  /** 취소선(~~) 서식 제거 기본 선택 여부 */
  defaultStripStrikethrough: boolean;
  /** 하이라이트(==) 서식 제거 기본 선택 여부 */
  defaultStripHighlight: boolean;
}

/**
 * 플러그인 최초 설치 시 적용되는 기본 설정값
 * - 개인정보 및 보안 토큰은 하드코딩되지 않으며 빈 값으로 초기화됩니다.
 */
export const DEFAULT_SETTINGS: EmilySettings = {
  apiBaseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  modelName: 'auto',

  // YOLO 스타일 프로바이더 및 기기 매핑 기본값
  providers: [],
  deviceMappings: {},
  defaultProviderId: '',

  // 다중 기기 환경 기본값 (하위 호환)
  deviceProfiles: [],
  useDeviceKeyOverride: true,
  autoProbeCandidateKeys: true,
  currentDeviceHostname: '',
  activeProfileId: '',

  language: 'auto',
  autoProofreadKoreanBold: true,
  showFloatingScrollButtons: true,

  // 교열 기본값
  defaultProofreadSpelling: false,
  defaultProofreadGrammar: false,
  defaultProofreadTimestamp: false,

  // 번역 기본값
  defaultTranslationEnabled: false,
  defaultTranslationSource: 'auto',
  defaultTranslationTarget: '',
  defaultTranslationScope: 'all',
  defaultPreservationStrategy: 'new_file',
  defaultTranslationTone: 'academic',
  defaultTranslationStyle: 'balanced',
  defaultTranslateCodeComments: false,
  enableDoubleCtrlCTranslate: true,

  // 편집 및 서식 제거 기본값
  defaultStripBold: false,
  defaultStripItalic: false,
  defaultStripStrikethrough: false,
  defaultStripHighlight: false
};
