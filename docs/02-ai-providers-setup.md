---
created: 2026-10-25
last_updated: 2026-12-25
tags:
  - assistant-emily
  - freellmapi
  - device-profiles
type: user-manual
order: 2
---

# [제2편] FreeLLMAPI 연동 및 기기별 프로필 설정 매뉴얼

> **Assistant Emily** 는 **FreeLLMAPI** 전용으로 설계된 AI 마크다운 페어 어시스턴트입니다. 전 세계 87개 무료 LLM 프로바이더(월 약 101억 토큰, 1,313개 엔드포인트)를 단 하나의 키로 제로 비용에 활용하며, 여러 기기를 오가며 작업할 때 설정 충돌 없이 최적화하는 기기별 프로필 관리법을 안내합니다.

---

## 📌 설정 화면 구조 (4대 독립 서브탭)

옵시디언의 `설정 > Assistant Emily` 로 이동하면 목적에 따라 세분화된 4개의 독립 탭을 확인할 수 있습니다:

```mermaid
flowchart TD
    Root["Assistant Emily 환경설정"]
    T1["(1) AI 프로바이더<br/>- FreeLLMAPI 엔드포인트 URL & API 키<br/>- 모델 선택 & 헬스 체크<br/>- 기기별 프로필 독립 바인딩"]
    T2["(2) 번역 설정<br/>- 기본 출발어 / 도착어<br/>- 문체 & 스타일 밸런스<br/>- 코드 주석 번역 여부"]
    T3["(3) 교열 & 서식<br/>- 맞춤법/문법/문맥 도구 활성화<br/>- 마크다운 서식 선택적 제거"]
    T4["(4) 일반 & UI<br/>- 플러그인 인터페이스 언어<br/>- 히스토리 보관 수량"]

    Root --> T1
    Root --> T2
    Root --> T3
    Root --> T4
```

---

## 1단계: FreeLLMAPI 연결 설정

### FreeLLMAPI 핵심 개요
**FreeLLMAPI** 는 Assistant Emily의 유일한 전용 AI 프록시입니다. 개인 컴퓨터에 고성능 GPU가 없더라도, 수십 개 글로벌 AI 기업의 무료 티어를 일원화된 엔드포인트로 묶어 무제한 수준의 고품질 번역과 교열을 완전 무료로 제공합니다.

1. **엔드포인트 준비**:
   * 로컬 데스크톱 앱 / 자체 호스팅(Docker): `http://localhost:3001/v1`
   * 홈랩 / LAN 공유 서버(`HOST_BIND=0.0.0.0`): `http://<서버-IP>:3001/v1`
2. **설정값 입력**:
   * 옵시디언 `설정 > Assistant Emily > AI 프로바이더` 로 이동합니다.
   * **API Base URL**: `http://localhost:3001/v1` 입력 (원격 서버 사용 시 해당 서버 주소 입력)
   * **API Key**: 발급받은 FreeLLMAPI 통합 인증 키(`freellmapi-...`) 입력
   * **Model Name**: 원하는 모델을 입력합니다.
     * `dots-3-note-preview:free` (노트 요약 및 가벼운 번역에 최적)
     * `gemini-2.5-flash` (초고속 응답 속도 및 장문 컨텍스트 처리)
     * `deepseek-chat` (탁월한 한국어 어휘력 및 문맥 추론)
3. **연결 확인**:
   * **[연결 테스트]** 버튼을 클릭하여 `✓ 연결 성공` 녹색 뱃지를 확인합니다.
4. **모델 목록 자동 조회**:
   * 프로바이더 아코디언의 **[모델 목록 가져오기]** 버튼을 클릭하면 OpenAI 호환 `GET /models` 엔드포인트로 서버가 제공하는 모델 ID를 자동 조회해 등록 모델에 병합합니다. FreeLLMAPI 엔드포인트가 감지되면(통합 키 `freellmapi-` 접두사 또는 기본 포트 3001) 전용 필터 `GET /models?available=true` 를 사용해 현재 실제 호출 가능한 모델만 조회하고, 실패 시 일반 `GET /models` 로 자동 폴백합니다.
   * 이미 등록된 모델의 표시 이름과 활성화 상태는 그대로 유지되고, 서버에만 존재하는 신규 모델이 활성화 상태로 추가됩니다. 모델 ID를 직접 찾아 입력할 필요가 없습니다.

---

## 2단계: 기기 프로필(Device Profile) 스마트 바인딩

### 문제 배경: 클라우드 보관함 동기화 시 설정 충돌 방지
OneDrive, Google Drive, iCloud, 또는 Obsidian Sync를 통해 여러 대의 컴퓨터(예: 집 데스크톱과 이동용 노트북)에서 동일한 옵시디언 볼트를 사용할 때, 기기마다 다른 FreeLLMAPI 엔드포인트(예: 사내 도커 vs 외부 클라우드)나 모델을 지정하더라도 충돌이 발생하지 않도록 보호합니다.

### 해결책: Assistant Emily의 호스트명(`os.hostname()`) 자동 감지 기반 독립 바인딩
Assistant Emily는 데스크톱 환경에서 `os.hostname()`을 **런타임에 자동 감지·정규화**하여 로컬 설정 분기 키로만 사용합니다(외부 서버·LLM 요청으로 전송하지 않으며 `data.json`에도 현재 호스트명을 자동 저장하지 않습니다). `📍 이 기기에 적용` 버튼은 `deviceMappings[현재 호스트명]`만 독립적으로 갱신하고 전역 `apiBaseUrl`·`apiKey`·`modelName`·`defaultProviderId`를 덮어쓰지 않으므로, OneDrive 등으로 볼트를 동기화해도 PC별 FreeLLMAPI 키가 섞이지 않습니다.

> **수동 기기 식별자의 로컬 전용 저장**: 사용자가 직접 입력한 기기 식별자(`currentDeviceHostname`)는 동기화되는 `data.json`에 저장되지 않고, 볼트 밖 사용자 홈 디렉터리(`~/.assistant-emily-device.json`)에만 저장됩니다. 기존에 `data.json`에 남아 있던 수동 식별자는 로드 시 1회성으로 로컬 전용 파일로 이전·제거되며(해당 PC에 이미 로컬 지정값이 있으면 로컬 값을 우선), 저장 시에도 항상 제거되므로 PC 간 식별자 오염으로 인한 타 PC 키 바인딩 사고가 재발하지 않습니다.

```mermaid
flowchart TD
    Sync["동기화 볼트 (data.json)"]
    subgraph D1 ["데스크톱 A (Office Desktop)"]
        A_ID["기기 ID: PC-DESK-01"]
        A_Conf["프로필: FreeLLMAPI 로컬 도커<br/>http://localhost:3001/v1"]
    end

    subgraph D2 ["노트북 B (Travel Laptop)"]
        B_ID["기기 ID: MAC-LAPTOP-02"]
        B_Conf["프로필: FreeLLMAPI 홈랩/LAN<br/>http://192.168.x.x:3001/v1"]
    end

    Sync <--> D1
    Sync <--> D2
    A_ID --> A_Conf
    B_ID --> B_Conf
```

### 기기 프로필 관리 방법
1. `설정 > Assistant Emily > AI 프로바이더` 로 이동합니다.
2. 상단의 **[기기별 프로필 관리]** 영역에서 현재 기기에 맞춤 이름을 지정합니다.
3. 특정 기기에서 모델이나 엔드포인트를 변경해도 다른 기기의 설정은 전혀 손상되지 않습니다.

4. 프로바이더 아코디언의 **[모두 활성화]** · **[모두 비활성화]** 버튼으로 등록된 챗 모델 전체를 한 번에 켜고 끌 수 있습니다(모델이 없으면 안내 Notice 표시).

> **원자적 키·엔드포인트 해석**: 키와 엔드포인트는 항상 동일한 바인딩 프로바이더 객체에서 함께 선출됩니다. 연결 테스트·포트 자동 진단 중에도 공유 설정이 일시 치환되지 않아(요청 단위 오버라이드), 진단 실행 중 번역·교열을 시작해도 원문이 엉뚱한 키·엔드포인트 조합으로 전송되지 않습니다. 호스트명 감지에 실패하면 401 자동 키 탐색 후보에 타 PC 전용 프로필 키가 포함되지 않습니다.

---

## 3단계: 실시간 헬스 체크 및 모델 목록 갱신

1. 설정 창에서 **[연결 테스트]** 버튼을 누르면 FreeLLMAPI 서버와 즉시 통신하여 연결 지연 시간과 상태를 검증합니다.
2. 모델 입력창 우측의 **[모델 목록 새로고침]** 버튼을 누르면 현재 FreeLLMAPI 서버에서 제공하는 사용 가능한 최신 모델 목록을 드롭다운으로 즉시 불러올 수 있습니다.

---

## 🚀 다음 단계

FreeLLMAPI 연결을 성공적으로 마치셨다면, 이제 실전 번역 기능과 단축키를 활용하는 방법을 살펴보세요:

* ➡️ **[제3편: 스마트 마크다운 번역 & 단축키 실전 활용 매뉴얼](03-translation-and-hotkeys.md)**
