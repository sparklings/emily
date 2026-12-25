import { hostname as osHostname, homedir as osHomedir } from 'os';
import * as fs from 'fs';
import * as path from 'path';
import { EmilySettings, DeviceKeyProfile, AIProviderConfig } from '../types/settings';

/**
 * 호스트명을 정규화합니다. (앞뒤 공백 제거, 소문자 통일, macOS '.local' 및 끝 점 제거)
 * - 로컬 설정 분기 키로만 사용되며 외부 서버·LLM 요청·로그로 전송하지 않습니다.
 */
export function normalizeHostname(raw: string): string {
  return raw.trim().toLowerCase().replace(/\.local$/i, '').replace(/\.$/, '');
}

/**
 * 런타임에서 OS 호스트명을 자동 감지하여 정규화한 값을 반환합니다.
 * - 동기화되는 data.json에 저장하지 않고 매번 런타임에 계산합니다.
 */
export function getDetectedOsHostname(): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call -- 심사 환경의 타입 체커가 @types/node를 해석하지 못해 os 모듈이 error/any 타입으로 처리되어 발생하는 오탐 제거 (런타임 안전성은 하위 try/catch로 보장)
    const raw: string = osHostname();
    return raw ? normalizeHostname(raw) : '';
  } catch {
    return '';
  }
}

/**
 * 등록된 전체 AI 프로바이더 목록을 반환합니다.
 */
export function getRegisteredProviders(settings: EmilySettings): AIProviderConfig[] {
  return settings.providers || [];
}

/**
 * 특정 기기(호스트명)에 유효하게 바인딩된 AI 프로바이더를 선출합니다. (OneDrive 다중 PC 동기화 충돌 방지 핵심)
 * 1순위: settings.deviceMappings[hostname]?.providerId
 * 2순위: settings.defaultProviderId
 * 3순위: settings.providers[0]
 */
export function getEffectiveProviderForDevice(
  settings: EmilySettings,
  customHost?: string
): AIProviderConfig | null {
  const providers = settings.providers || [];
  if (providers.length === 0) return null;

  const currentHost = normalizeHostname(customHost || getDeviceHostname(settings) || 'default');
  const mappings = settings.deviceMappings || {};

  // 1. 해당 기기의 독립 바인딩 맵 확인
  if (currentHost && mappings[currentHost]?.providerId) {
    const boundId = mappings[currentHost].providerId;
    if (boundId === '__global__') {
      return null;
    }
    const found = providers.find((p) => p.id === boundId);
    if (found) return found;
  }

  // 2. 'default' 바인딩 맵 확인
  if (mappings['default']?.providerId) {
    const boundId = mappings['default'].providerId;
    if (boundId !== '__global__') {
      const found = providers.find((p) => p.id === boundId);
      if (found) return found;
    }
  }

  // 3. 기본 프로바이더 ID 확인
  if (settings.defaultProviderId && settings.defaultProviderId !== '__global__') {
    const defaultProv = providers.find((p) => p.id === settings.defaultProviderId);
    if (defaultProv) return defaultProv;
  }

  // 4. 첫 번째 프로바이더 Fallback
  return providers[0];
}

/**
 * 특정 기기(호스트명)에 유효하게 바인딩된 기본 모델 ID를 선출합니다.
 */
export function getEffectiveModelForDevice(
  settings: EmilySettings,
  customHost?: string
): string {
  const currentHost = normalizeHostname(customHost || getDeviceHostname(settings) || 'default');
  const mappings = settings.deviceMappings || {};

  // 1. 기기 바인딩에 명시된 모델 ID
  if (currentHost && mappings[currentHost]?.modelId) {
    return mappings[currentHost].modelId;
  }
  if (mappings['default']?.modelId) {
    return mappings['default'].modelId;
  }

  // 2. 활성 프로바이더에서 첫 번째 활성화된(enabled) 모델 ID
  const activeProv = getEffectiveProviderForDevice(settings, customHost);
  if (activeProv && activeProv.models && activeProv.models.length > 0) {
    const enabledModel = activeProv.models.find((m) => m.enabled);
    if (enabledModel) return enabledModel.id;
    return activeProv.models[0].id;
  }

  // 3. 전역 기본 모델명
  return settings.modelName || 'auto';
}

/**
 * 현재 기기(또는 지정된 호스트명)에 활성화할 프로바이더 및 모델을 독립적으로 바인딩합니다.
 * - 전역 defaultProviderId, modelName, apiBaseUrl, apiKey를 덮어쓰지 않고
 *   오직 deviceMappings[currentHost]만 갱신하여 OneDrive 다중 PC 동기화 충돌을 방지합니다.
 */
export function setDeviceProviderBinding(
  settings: EmilySettings,
  providerId: string,
  modelId?: string,
  customHost?: string
): void {
  const currentHost = normalizeHostname(customHost || getDeviceHostname(settings) || 'default');
  if (!settings.deviceMappings) {
    settings.deviceMappings = {};
  }
  const existing = settings.deviceMappings[currentHost] || { providerId };
  let resolvedModelId = modelId !== undefined ? modelId : existing.modelId;

  const prov = (settings.providers || []).find((p) => p.id === providerId.trim());
  if (prov && !resolvedModelId && prov.models && prov.models.length > 0) {
    const enabledModel = prov.models.find((m) => m.enabled);
    resolvedModelId = enabledModel ? enabledModel.id : prov.models[0].id;
  }

  settings.deviceMappings[currentHost] = {
    providerId: providerId.trim(),
    modelId: resolvedModelId
  };
}

/**
 * 기존 단일 설정 및 레거시 deviceProfiles를 신규 YOLO 스타일 providers 및 deviceMappings 구조로 마이그레이션합니다.
 */
export function migrateLegacySettingsToProviders(settings: EmilySettings): boolean {
  let modified = false;

  if (!settings.providers) {
    settings.providers = [];
  }

  // 1. 등록된 프로바이더가 전혀 없는 경우 기존 단일 설정을 Default Provider로 승격
  if (settings.providers.length === 0) {
    const defaultProv: AIProviderConfig = {
      id: 'default-provider',
      name: 'Default Provider',
      preset: 'custom',
      apiType: 'openai-compatible',
      baseUrl: settings.apiBaseUrl || 'https://api.openai.com/v1',
      apiKey: settings.apiKey || '',
      models: [
        {
          id: settings.modelName || 'auto',
          displayName: settings.modelName && settings.modelName !== 'auto' ? settings.modelName : 'Default Model',
          enabled: true
        }
      ]
    };
    settings.providers.push(defaultProv);
    settings.defaultProviderId = defaultProv.id;
    modified = true;
  }

  // 2. 기존 deviceProfiles가 있는 경우 프로바이더 풀 및 기기 바인딩으로 통합 마이그레이션
  if (settings.deviceProfiles && settings.deviceProfiles.length > 0) {
    if (!settings.deviceMappings) {
      settings.deviceMappings = {};
    }
    for (const prof of settings.deviceProfiles) {
      const existingProv = settings.providers.find((p) => p.id === prof.id);
      if (!existingProv) {
        const prov: AIProviderConfig = {
          id: prof.id,
          name: prof.name,
          preset: 'custom',
          apiType: 'openai-compatible',
          baseUrl: prof.url || settings.apiBaseUrl || 'https://api.openai.com/v1',
          apiKey: prof.apiKey || settings.apiKey || '',
          models: [
            {
              id: prof.modelName || settings.modelName || 'auto',
              displayName: prof.modelName || settings.modelName || 'Default Model',
              enabled: true
            }
          ]
        };
        settings.providers.push(prov);
        modified = true;
      }

      if (prof.hostname) {
        const h = normalizeHostname(prof.hostname);
        if (!settings.deviceMappings[h]) {
          settings.deviceMappings[h] = {
            providerId: prof.id,
            modelId: prof.modelName
          };
          modified = true;
        }
      }
    }
  }

  // 3. 프로바이더 이름 점검 및 단일 한글 자모(IME 오타 등) 자동 복구
  if (settings.providers && settings.providers.length > 0) {
    for (const prov of settings.providers) {
      if (!prov.name || /^[ㄱ-ㅣ]$/.test(prov.name.trim())) {
        if (prov.id && !/^[ㄱ-ㅣ]$/.test(prov.id.trim())) {
          prov.name = prov.id;
          modified = true;
        }
      }
    }
  }

  return modified;
}

/**
 * 현재 기기의 활성 프로필 ID를 플러그인 설정(Obsidian Plugin Data API)에서 조회합니다.
 */
export function getActiveProfileId(settings?: EmilySettings): string {
  if (settings && settings.activeProfileId && settings.activeProfileId.trim().length > 0) {
    return settings.activeProfileId.trim();
  }
  return '';
}

/**
 * 현재 기기의 활성 프로필 ID를 플러그인 설정(Obsidian Plugin Data API)에 저장합니다.
 * - '__global__'로 지정 시 전역 기본값 강제 사용
 * - 빈 문자열 지정 시 바인딩 해제
 */
export function setActiveProfileId(profileId: string, settings?: EmilySettings): void {
  const trimmed = profileId.trim();
  if (settings) {
    settings.activeProfileId = trimmed;
  }
}

/**
 * 현재 기기에 활성화된 프로필 객체를 반환합니다.
 * 1순위: 활성 프로필 ID 매칭 프로필
 * 2순위: 호스트명 매칭 프로필
 * 없거나 전역 기본값 선택 시 null 반환
 */
export function getActiveProfile(settings: EmilySettings): DeviceKeyProfile | null {
  const activeId = getActiveProfileId(settings);
  const profiles = settings.deviceProfiles || [];
  if (activeId === '__global__') {
    return null;
  }
  if (activeId && profiles.length > 0) {
    const found = profiles.find((p) => p.id === activeId);
    if (found) return found;
  }
  const currentHost = normalizeHostname(getDeviceHostname(settings));
  if (currentHost && profiles.length > 0) {
    const found = profiles.find((p) => normalizeHostname(p.hostname || '') === currentHost);
    if (found) return found;
  }
  return null;
}

/**
 * 현재 기기의 식별자(호스트명)를 정규화하여 반환합니다.
 * 1순위: 사용자가 수동으로 지정한 식별자 (볼트 밖 로컬 전용 파일에만 저장 — data.json 동기화 금지)
 * 2순위: 런타임 OS 호스트명 자동 감지 (os.hostname()) — data.json에 저장하지 않음
 * - 호스트명은 로컬 설정 분기 키로만 사용되며 외부로 전송되지 않습니다. (isDesktopOnly: true)
 */

/** 수동 지정 기기 식별자의 로컬 전용 저장 파일 이름 (os.homedir() 하위, 볼트 동기화 영향 없음) */
const MANUAL_HOSTNAME_FILE = '.assistant-emily-device.json';

/** 수동 지정 기기 식별자 런타임 캐시 (data.json 동기화 대상이 아님) */
let manualHostnameOverride = '';

/** 수동 지정 기기 식별자를 런타임 캐시에 반영합니다 (정규화 수행) */
export function setManualHostnameOverride(value: string): void {
  manualHostnameOverride = normalizeHostname(value || '');
}

/** 수동 지정 기기 식별자 런타임 캐시 조회 (미설정 시 빈 문자열) */
export function getManualHostnameOverride(): string {
  return manualHostnameOverride;
}

/** 수동 지정 기기 식별자가 저장된 로컬 전용 파일 경로 */
function getManualHostnameFilePath(): string {
  return path.join(osHomedir(), MANUAL_HOSTNAME_FILE);
}

/** 수동 지정 기기 식별자의 로컬 전용 파일 존재 여부 */
export function manualHostnameFileExists(): boolean {
  try {
    return fs.existsSync(getManualHostnameFilePath());
  } catch {
    return false;
  }
}

/** 수동 지정 기기 식별자를 로컬 전용 파일에서 읽어 런타임 캐시에 반영합니다 (실패 시 조용히 무시) */
export function loadManualHostnameFromDisk(): void {
  try {
    const filePath = getManualHostnameFilePath();
    if (!fs.existsSync(filePath)) return;
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as { currentDeviceHostname?: string };
    setManualHostnameOverride((parsed && parsed.currentDeviceHostname) || '');
  } catch {
    // 읽기 실패 시 런타임 감지 호스트명만 사용 (기능 저하 없음)
  }
}

/** 수동 지정 기기 식별자를 볼트 밖 로컬 전용 파일에 저장하고 런타임 캐시에도 반영합니다 (실패 시 조용히 무시) */
export function saveManualHostnameToDisk(value: string): void {
  try {
    const payload = JSON.stringify({ currentDeviceHostname: normalizeHostname(value || '') }, null, 2);
    fs.writeFileSync(getManualHostnameFilePath(), payload, 'utf8');
    setManualHostnameOverride(value || '');
  } catch {
    // 저장 실패 시에도 런타임 캐시는 유지 (data.json으로 폴백하지 않음)
  }
}

/**
 * 동기화되는 data.json에 저장된 레거시 수동 식별자(currentDeviceHostname)를
 * 볼트 밖 로컬 전용 파일로 1회성 이전하고 data.json에서는 제거합니다.
 * - 로컬 전용 파일이 이미 존재하면(해당 PC 기존 지정값) 로컬 값을 우선하고 동기화값은 버립니다.
 * @returns data.json 변경(식별자 제거)이 발생했으면 true
 */
export function migrateManualDeviceIdentifier(settings: EmilySettings): boolean {
  const legacy = (settings.currentDeviceHostname || '').trim();
  if (legacy.length === 0) return false;
  if (!manualHostnameFileExists()) {
    saveManualHostnameToDisk(legacy);
  }
  settings.currentDeviceHostname = '';
  return true;
}

export function getDeviceHostname(settings?: EmilySettings): string {
  if (manualHostnameOverride.length > 0) {
    return manualHostnameOverride;
  }
  return getDetectedOsHostname();
}


/**
 * 현재 기기의 대표 식별자 이름 반환 (설정된 식별자 > 'Local Device')
 */
export function getDeviceDisplayName(settings?: EmilySettings): string {
  const host = getDeviceHostname(settings);
  if (host) return host;
  return 'Local Device';
}

/**
 * 주어진 URL에서 포트 번호를 추출합니다.
 */
export function extractPort(url: string): string | null {
  if (!url) return null;
  try {
    const full = /^https?:\/\//i.test(url) ? url : `http://${url}`;
    const parsed = new URL(full);
    return parsed.port ? parsed.port : null;
  } catch {
    const match = url.match(/:(\d+)(?:\/|$)/);
    return match ? match[1] : null;
  }
}

/**
 * 기본 URL에 새로운 포트 또는 전체 URL을 지능적으로 대입합니다.
 * - portOrUrl이 숫자(예: '11434', ':11434')인 경우: baseEndpoint의 호스트 및 경로(/v1 등)를 유지하며 포트만 교체
 * - portOrUrl이 전체 URL(http:// 또는 https://)인 경우: 전체 URL로 치환
 */
export function applyPortOrUrl(baseEndpoint: string, portOrUrl: string): string {
  if (!portOrUrl || !portOrUrl.trim()) return baseEndpoint.replace(/\/+$/, '');
  const trimmed = portOrUrl.trim();

  // 1. 전체 URL 형식 (http:// 또는 https://)
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed.replace(/\/+$/, '');
  }

  // 2. 포트 번호 형식 (예: '11434' 또는 ':11434')
  const portMatch = trimmed.match(/^:?(\d+)$/);
  if (portMatch) {
    const targetPort = portMatch[1];
    try {
      const full = /^https?:\/\//i.test(baseEndpoint) ? baseEndpoint : `http://${baseEndpoint}`;
      const urlObj = new URL(full);
      urlObj.port = targetPort;
      return urlObj.toString().replace(/\/+$/, '');
    } catch {
      // URL 파싱 불가 시 정규식 교체 fallback
      if (/:\d+/.test(baseEndpoint)) {
        return baseEndpoint.replace(/:\d+/, `:${targetPort}`).replace(/\/+$/, '');
      } else {
        return baseEndpoint.replace(/^([a-z]+:\/\/[^/]+)/i, `$1:${targetPort}`).replace(/\/+$/, '');
      }
    }
  }

  // 기타 문자열은 공백 및 슬래시 정규화 후 반환
  return trimmed.replace(/\/+$/, '');
}

/**
 * 로컬 엔드포인트(localhost, 127.0.0.1, 0.0.0.0) 여부 확인
 */
export function isLocalEndpoint(url: string): boolean {
  if (!url) return false;
  return /localhost|127\.0\.0\.1|0\.0\.0\.0|::1/i.test(url);
}

/**
 * 레거시 기기 프로필(provider1Url, provider1Key 등)을 단일 url / apiKey 구조로 1회성 마이그레이션합니다.
 * 변경 사항이 발생하면 true를 반환합니다.
 */
export function migrateDeviceProfiles(settings: EmilySettings): boolean {
  if (!settings.deviceProfiles || !Array.isArray(settings.deviceProfiles)) {
    return false;
  }
  let modified = false;
  for (const prof of settings.deviceProfiles) {
    if (!prof.url && prof.provider1Url) {
      prof.url = prof.provider1Url;
      modified = true;
    }
    if (!prof.apiKey && prof.provider1Key) {
      prof.apiKey = prof.provider1Key;
      modified = true;
    }
  }
  return modified;
}

export interface EffectiveApiKeyResult {
  key: string;
  source: 'profile' | 'global';
  profileName?: string;
  hostnameMatched?: string;
}

/**
 * 2-Tier 분기 전략에 따라 현재 환경에서 최우선으로 유효한 API Key를 판별합니다.
 * 1순위: 기기 식별자(호스트명)와 일치하는 기기 프로필 키 (data.json 동기화)
 * 2순위: data.json에 동기화된 전역 기본 키
 */
/**
 * (#42) 키와 URL을 항상 동일한 프로바이더/프로필 객체에서 원자적으로 해석하기 위한
 * effective 소스 선출. 선출 기준은 "어떤 객체가 선택되었는가"이며 필드 존재 여부가 아님.
 * resolveEffectiveApiKey와 resolveEffectiveEndpoint가 동일한 선출 결과를 공유해
 * '키는 P, 엔드포인트는 Q' 유출을 원천 차단한다.
 */
type EffectiveSourceElection =
  | { kind: 'global'; hostMatched?: string }
  | { kind: 'provider'; provider: AIProviderConfig; hostMatched?: string }
  | { kind: 'legacyProfile'; profile: DeviceKeyProfile; hostMatched?: string };

function electEffectiveSource(
  settings: EmilySettings,
  customHost?: string
): EffectiveSourceElection {
  // 기기별 분기 기능이 비활성화된 경우 전역 사용
  if (settings.useDeviceKeyOverride === false) {
    return { kind: 'global' };
  }

  const currentHost = normalizeHostname(customHost || getDeviceHostname(settings) || 'default');
  const mappings = settings.deviceMappings || {};
  const providers = settings.providers || [];

  // 0순위: 신규 YOLO 프로바이더 독립 매핑 (deviceMappings) — 키·URL 동일 선출
  if (providers.length > 0 && currentHost && mappings[currentHost]?.providerId) {
    const boundId = mappings[currentHost].providerId;
    if (boundId === '__global__') {
      return { kind: 'global', hostMatched: currentHost };
    }
    const found = providers.find((p) => p.id === boundId);
    if (found) {
      return { kind: 'provider', provider: found, hostMatched: currentHost };
    }
  }

  if (providers.length > 0 && mappings['default']?.providerId) {
    const boundId = mappings['default'].providerId;
    if (boundId === '__global__') {
      return { kind: 'global', hostMatched: 'default' };
    }
    const found = providers.find((p) => p.id === boundId);
    if (found) {
      return { kind: 'provider', provider: found, hostMatched: 'default' };
    }
  }

  const profiles = settings.deviceProfiles || [];

  // 1순위: 활성 프로필 ID (명시적 customHost가 없을 때 최우선)
  if (!customHost) {
    const activeId = getActiveProfileId(settings);
    if (activeId === '__global__') {
      return { kind: 'global' };
    }
    if (activeId && profiles.length > 0) {
      const activeProf = profiles.find((p) => p.id === activeId);
      if (activeProf) {
        return { kind: 'legacyProfile', profile: activeProf, hostMatched: activeProf.hostname };
      }
    }
  }

  // 2순위: 기기 프로필 목록에서 호스트명 매칭 확인
  if (profiles.length > 0 && currentHost) {
    const matchedProfile = profiles.find((p) => {
      const pHost = (p.hostname || '').trim().toLowerCase();
      return pHost && pHost === currentHost;
    });
    if (matchedProfile) {
      return { kind: 'legacyProfile', profile: matchedProfile, hostMatched: matchedProfile.hostname };
    }
  }

  // 3순위: 신규 프로바이더 기본값 (defaultProviderId)
  if (providers.length > 0 && settings.defaultProviderId && settings.defaultProviderId !== '__global__') {
    const defProv = providers.find((p) => p.id === settings.defaultProviderId);
    if (defProv) {
      return { kind: 'provider', provider: defProv };
    }
  }

  // 4순위: 전역
  return { kind: 'global' };
}

export function resolveEffectiveApiKey(
  settings: EmilySettings,
  customHost?: string
): EffectiveApiKeyResult {
  const globalKey = settings.apiKey || '';
  const election = electEffectiveSource(settings, customHost);

  if (election.kind === 'global') {
    return { key: globalKey, source: 'global' };
  }

  if (election.kind === 'provider') {
    // (#42) 선출된 프로바이더의 키는 빈 문자열(로컬 LLM 등)이어도 채택한다.
    // 다음 순위로 넘어가면 URL은 프로바이더 P, 키는 다른 소스가 되는 쌍 불일치가 발생한다.
    return {
      key: (election.provider.apiKey ?? '').trim(),
      source: 'profile',
      profileName: election.provider.name,
      hostnameMatched: election.hostMatched
    };
  }

  // 레거시 프로필: 프로필 키가 없으면 전역 키로 완결
  // (레거시 URL도 전역 URL 기준 포트 오버라이드이므로 전역 키와 한 쌍이 설계 의도다)
  const pKey = election.profile.apiKey || election.profile.provider1Key;
  if (pKey && pKey.trim().length > 0) {
    return {
      key: pKey.trim(),
      source: 'profile',
      profileName: election.profile.name,
      hostnameMatched: election.hostMatched
    };
  }
  return { key: globalKey, source: 'global' };
}

export interface CandidateKeyItem {
  key: string;
  label: string;
  source: 'profile' | 'global';
  profileId?: string;
}

/**
 * 401 오류 시 자동 시도(Auto-Probe)를 위한 후보 키 목록을 중복 없이 추출합니다.
 * - 다른 PC의 기기 전용 키가 혼용되지 않도록 현재 기기에 바인딩된 프로바이더 키,
 *   현재 호스트명과 일치하는 레거시 프로필 키, 그리고 전역 기본 키만 후보로 반환합니다.
 */
export function getCandidateKeys(
  settings: EmilySettings
): CandidateKeyItem[] {
  const results: CandidateKeyItem[] = [];
  const seenKeys = new Set<string>();
  // (#42) 호스트명 감지 실패 시 'default'로 완결해 타 PC 전용 레거시 프로필 키가
  // 401 진단 후보에 오염되는 것을 방지 (resolveEffective*와 동일한 완결 기준)
  const currentHost = normalizeHostname(getDeviceHostname(settings) || 'default');

  const addKey = (k: string | null | undefined, label: string, source: 'profile' | 'global', profileId?: string) => {
    if (!k) return;
    const clean = k.trim();
    if (clean.length > 0 && !seenKeys.has(clean)) {
      seenKeys.add(clean);
      results.push({ key: clean, label, source, profileId });
    }
  };

  // 1. 현재 기기에 바인딩(또는 유효 선출)된 프로바이더의 키만 추가
  const effectiveProvider = getEffectiveProviderForDevice(settings);
  if (effectiveProvider && effectiveProvider.apiKey) {
    addKey(effectiveProvider.apiKey, `${effectiveProvider.name} (Provider)`, 'profile', effectiveProvider.id);
  }

  // 2. 현재 호스트명과 일치(또는 호스트명 미지정)하는 레거시 기기 프로필의 키만 추가
  const profiles = settings.deviceProfiles || [];
  for (const prof of profiles) {
    const profHost = normalizeHostname(prof.hostname || '');
    if (profHost && currentHost && profHost !== currentHost) {
      continue;
    }
    const k = prof.apiKey || prof.provider1Key;
    if (k) {
      addKey(k, `${prof.name}${prof.hostname ? ` (${prof.hostname})` : ''}`, 'profile', prof.id);
    }
  }

  // 3. 전역 기본 키
  const globalKey = settings.apiKey;
  if (globalKey) {
    addKey(globalKey, '기본 공용 키 (Global Synced)', 'global');
  }

  return results;
}

export interface EffectiveEndpointResult {
  url: string;
  source: 'profile' | 'global';
  profileName?: string;
  hostnameMatched?: string;
  isPortOverride?: boolean;
  port?: string;
}

/**
 * 2-Tier 분기 전략에 따라 현재 환경에서 최우선으로 유효한 엔드포인트 URL/포트를 판별합니다.
 * 0순위: 기기 식별자(호스트명)와 독립 매핑된 신규 프로바이더 URL (OneDrive 다중 PC 격리)
 * 1순위: 기기 식별자(호스트명)와 일치하는 기기 프로필의 URL/포트 (data.json 동기화)
 * 2순위: 신규 프로바이더 기본값 (defaultProviderId)
 * 3순위: data.json에 동기화된 전역 기본 URL
 */
export function resolveEffectiveEndpoint(
  settings: EmilySettings,
  customHost?: string
): EffectiveEndpointResult {
  const globalUrl = settings.apiBaseUrl || 'https://api.openai.com/v1';
  const cleanGlobalUrl = globalUrl.trim().replace(/\/+$/, '');
  const globalResult = (): EffectiveEndpointResult => ({
    url: cleanGlobalUrl,
    source: 'global',
    port: extractPort(cleanGlobalUrl) || undefined
  });

  // (#42) 키 해석과 동일한 선출 함수를 공유해 키·URL이 항상 같은 객체에서 나온다
  const election = electEffectiveSource(settings, customHost);

  if (election.kind === 'global') {
    return globalResult();
  }

  if (election.kind === 'provider') {
    // 선출된 프로바이더의 URL이 비어 있으면 전역 URL을 상속한다(다른 프로바이더로 넘어가지 않음)
    const cleanUrl = election.provider.baseUrl
      ? election.provider.baseUrl.trim().replace(/\/+$/, '')
      : cleanGlobalUrl;
    return {
      url: cleanUrl,
      source: election.provider.baseUrl ? 'profile' : 'global',
      profileName: election.provider.name,
      hostnameMatched: election.hostMatched,
      port: extractPort(cleanUrl) || undefined
    };
  }

  // 레거시 프로필: 전역 URL 기준 포트/URL 오버라이드 (전역 키와 한 쌍)
  const pUrl = election.profile.url || election.profile.provider1Url;
  if (pUrl && pUrl.trim().length > 0) {
    const effective = applyPortOrUrl(cleanGlobalUrl, pUrl);
    const isPortOnly = /^\d+$/.test(pUrl.trim().replace(/^:/, ''));
    return {
      url: effective,
      source: 'profile',
      profileName: election.profile.name,
      hostnameMatched: election.hostMatched,
      isPortOverride: isPortOnly,
      port: extractPort(effective) || undefined
    };
  }
  return globalResult();
}

/**
 * 주요 로컬 LLM 프록시 및 서버 대표 포트 목록
 */
export const COMMON_LOCAL_PORTS = [31416, 11434, 1234, 8000, 8080, 5000, 9999];

/**
 * 자동 포트 탐색(Port Auto-Probe)을 위한 후보 포트 목록을 중복 없이 추출합니다.
 */
export function getCandidatePorts(settings: EmilySettings, currentUrl?: string): number[] {
  const portsSet = new Set<number>();

  if (currentUrl) {
    const currentPort = extractPort(currentUrl);
    if (currentPort) portsSet.add(parseInt(currentPort, 10));
  }

  // 신규 프로바이더 목록에서 추출
  for (const prov of settings.providers || []) {
    if (prov.baseUrl) {
      const p = extractPort(prov.baseUrl);
      if (p) portsSet.add(parseInt(p, 10));
    }
  }

  // 프로필에 등록된 포트/URL에서 추출 (하위 호환)
  for (const prof of settings.deviceProfiles || []) {
    for (const u of [prof.url, prof.provider1Url, prof.provider2Url]) {
      if (u && u.trim()) {
        const clean = u.trim().replace(/^:/, '');
        if (/^\d+$/.test(clean)) {
          portsSet.add(parseInt(clean, 10));
        } else {
          const p = extractPort(clean);
          if (p) portsSet.add(parseInt(p, 10));
        }
      }
    }
  }

  // 주요 로컬 대표 포트 병합
  for (const p of COMMON_LOCAL_PORTS) {
    portsSet.add(p);
  }

  return Array.from(portsSet).filter((p) => !isNaN(p) && p > 0 && p <= 65535);
}

