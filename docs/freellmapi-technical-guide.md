---
created: 2026-10-25
last_updated: 2026-12-25
tags:
  - assistant-emily
  - freellmapi
  - llm-proxy
  - architecture
  - self-hosting
  - tutorial
aliases:
  - FreeLLMAPI Integration Technical Guide
  - FreeLLMAPI 연동 기술 가이드
type: technical-report
sources:
  - https://github.com/tashfeenahmed/freellmapi
  - https://freellmapi.co
---

# FreeLLMAPI Integration & Core Architecture Technical Guide

> 🧭 **위키 내비게이션**: [🏠 위키 홈](README.md) · [제1편: 빠른 시작](01-quick-start.md) · [제2편: 연동 설정](02-ai-providers-setup.md) · [제3편: 번역 & 단축키](03-translation-and-hotkeys.md) · [제4편: AI 교열 & 대조](04-proofreading-and-diff-review.md) · [제5편: 유튜브 자막](05-video-clipping-and-transcripts.md) · [제6편: 문법 보호](06-syntax-masking-and-safety.md) · [제7편: FAQ & 해결](07-troubleshooting.md) | [FreeLLMAPI 가이드](freellmapi-technical-guide.md) · [문법 마스킹 가이드](markdown-syntax-masking-pipeline-technical-guide.md)

### 무료 다중 LLM 프로바이더 집약 프록시 연동 및 엔지니어링 가이드

본 문서는 **Assistant Emily** 플러그인 사용자가 로컬 VRAM 제약이나 GPU 인프라의 한계를 극복하고, 87개 무료 LLM 프로바이더 자원(736개 모델 패밀리, 1,313개 무료 엔드포인트)을 단일 OpenAI 호환 엔드포인트로 통합 집약하는 **FreeLLMAPI** 프록시의 아키텍처와 단계별 셀프 호스팅 및 실전 연동 절차를 다룹니다.

---

## 1. 개요 및 기술 선정 배경 (Overview & Architectural Rationale)

### 1.1 로컬 LLM 환경의 이상과 현실적 한계
옵시디언과 같은 개인 지식 관리(PKM) 환경에서 가장 이상적인 AI 파트너십은 **Ollama** 나 **LM Studio** 를 이용한 완전한 온디바이스(On-device) 로컬 LLM 구동입니다. 데이터가 로컬 머신을 벗어나지 않으므로 프라이버시가 완벽하게 보장되기 때문입니다.

그러나 실무 환경에서는 다음과 같은 공학적 한계에 직면합니다:
1. **하드웨어 가속 한계**: 14B~70B 수준의 파라미터를 가진 고성능 모델을 원활하게 실행하려면 최소 16GB~24GB 이상의 전용 VRAM(NVIDIA RTX 4080/4090 이상 또는 Apple Silicon Unified Memory 36GB 이상)이 요구됩니다.
2. **긴 텍스트(Long-Context) 및 대용량 청킹 시 연산 지연**: 유튜브 영상 전체 스크립트(##Transcript)나 수십 페이지에 달하는 논문, 웹 클리핑 기사를 번역 및 교열할 때, 로컬 추론 속도가 급격히 저하되거나 OOM(Out Of Memory) 장애가 발생합니다.
3. **단일 상용 API 의존 시 비용 및 쿼터 제한**: OpenAI(GPT-4o)나 Anthropic(Claude 3.5 Sonnet) 유료 API를 직접 연결할 경우, 대량의 지식 노트를 처리할 때 API 과금 부담이 급증하며 단일 프로바이더의 레이트 리밋(Rate Limit)에 즉시 도달합니다.

### 1.2 왜 수많은 LLM 프록시 중 FreeLLMAPI인가?
오픈소스 생태계에는 다양한 LLM 게이트웨이(LiteLLM, One-API, Portkey 등)가 존재하지만, **Assistant Emily** 팀이 공식 권장 및 1순위 프록시 솔루션으로 **FreeLLMAPI** 를 선정한 이유는 명확합니다:

* **방대한 무료 자원의 극대화**: 전 세계 **87개 무료 LLM 프로바이더**(Google Gemini, Groq, Cerebras, OpenCode Zen, Mistral, OpenRouter, Cloudflare, Cohere, Z.ai/Zhipu, NVIDIA, HuggingFace, ModelScope, Puter, STT AI 등)가 제공하는 무료 티어를 하나로 결합하여 **월간 약 101억 토큰(10.1 Billion Tokens/month)**, **736개 모델 패밀리 / 1,313개 무료 엔드포인트**를 단 하나의 엔드포인트로 노출합니다. (최신 업스트림 `v0.16.78` 기준 60db, Munito, Meldport, VoidAI, ElectronHub, HF Spaces, Cloudinary/Nyckel 등 신규·확장 어댑터 및 410 은퇴 모델 자동 격리 지속 반영)
* **다중 프로토콜 및 OpenAI 완벽 호환 인터페이스**: 표준 `/v1/chat/completions`, `/v1/responses`, `/v1/completions`, `/v1/embeddings`, `/v1/images/generations`, `/v1/videos/generations`, `/v1/audio/speech`, `/v1/audio/transcriptions`, `/v1/models`, `/v1/docs` 규격뿐만 아니라 Anthropic Messages API(`/v1/messages` — 기본값은 라우팅 별칭으로 동작), Gemini(`/v1beta`), 옵트인 Ollama 에뮬레이션 및 MCP 서버(`/mcp`)까지 지원하므로 Assistant Emily의 기존 커스텀 OpenAI 드라이버를 코드 변경 없이 그대로 연결할 수 있습니다.
* **지능형 다중 장애 극복 (Smart Failover & Thompson-sampling Bandit)**: 특정 프로바이더가 429(Too Many Requests) 또는 5xx 서버 에러를 반환하면, 실시간 신뢰도·속도·지능·여유 쿼터를 점수화하여 교차 모델 쿨다운(cross-model cooldown) 적용과 함께 최대 20회 시도 범위 내에서 다음 우선순위 모델로 투명하게 재라우팅합니다. 또한 HTTP 410으로 은퇴된 모델은 카탈로그에서 제외될 때까지 자동 비활성화됩니다.
* **서명된 모델 카탈로그 자동 업데이트**: [freellmapi.co](https://freellmapi.co)에서 Ed25519 서명 검증된 모델 카탈로그를 하루 2회 자동 동기화하여 `git pull` 없이도 신규 무료 모델과 쿼터 변경을 반영합니다. (무료 설치는 30일 주기 월간 스냅샷을 추적하며, 프리미엄 `fla_` 키 사용 시 당일 실시간 피드를 수신합니다.)
* **로컬 우선 보안 아키텍처**: 모든 프로바이더 API 키는 로컬 SQLite 데이터베이스(`server/data/freeapi.db`)에 **AES-256-GCM**으로 암호화되어 보관되며, 요청 시 메모리 내에서만 복호화됩니다. 클라이언트 앱에는 오직 하나의 내부 통합 토큰(`freellmapi-...`)만 발급됩니다.
* **경량성 및 크로스 플랫폼 배포**: Node.js 20+ 기반으로 유휴 메모리 사용량(RSS)이 약 40MB에 불과하며, Windows(Microsoft Store 서명 앱 및 `.exe`/`.zip`), macOS(`.dmg`/`.zip`), Android(Google Play / Termux), iOS, Docker Compose, Linux 데몬 등 어떤 환경에서도 손쉽게 배포할 수 있습니다.

---

## 2. FreeLLMAPI 코어 아키텍처 (Core Architecture Specs)

FreeLLMAPI는 클라이언트와 외부 상용 LLM 무료 티어 프로바이더 사이에 위치하는 고성능 리버스 프록시 라우터입니다.

```mermaid
flowchart TD
    subgraph ObsidianClient ["옵시디언 클라이언트 (Obsidian Desktop)"]
        AE["Assistant Emily 플러그인"]
        Masker["무손실 문법 마스킹 엔진 (MarkdownMasker)"]
        Chunker["스마트 텍스트 청커 (Token/Regex Chunker)"]
        AE --> Masker
        Masker --> Chunker
    end

    subgraph FreeLLMAPIProxy ["FreeLLMAPI 프록시 서버 (Port: 3001)"]
        Endpoint["/v1/chat/completions"]
        AuthShield["AES-256-GCM 인증 검증기 (Unified Key)"]
        SmartRouter["지능형 라우터 (auto / auto:smart / auto:fast)"]
        RateTracker["RPM / RPD / TPM 쿼터 추적기"]
        FailoverEngine["자동 페일오버 및 쿨다운 관리자"]

        Endpoint --> AuthShield
        AuthShield --> SmartRouter
        SmartRouter --> RateTracker
        RateTracker --> SmartRouter
        SmartRouter --> FailoverEngine
    end

    subgraph ProvidersFleet ["87개 무료 LLM 프로바이더 풀 (~10.1B Tokens/Month, 1,313 Endpoints)"]
        P_Google["Google Gemini"]
        P_Groq["Groq"]
        P_Cerebras["Cerebras"]
        P_Mistral["Mistral AI"]
        P_OpenRouter["OpenRouter Free Tier"]
        P_Others["OpenCode Zen, Cloudflare, Cohere, Z.ai, NVIDIA, HF 외 76개사"]
    end

    Chunker -- "HTTP POST (Unified Bearer Token)" --> Endpoint
    FailoverEngine -- "(1) 1차 시도" --> P_Groq
    FailoverEngine -- "(2) 429 감지 시 즉각 우회" --> P_Google
    FailoverEngine -- "(3) 폴백 체인" --> P_Cerebras
    FailoverEngine -- "(4) 폴백 체인" --> P_Mistral
```

### 2.1 라우팅 전략 (Routing Strategies) & Fusion
FreeLLMAPI는 모델 요청 파라미터(`model`)에 접미사 또는 가상 모델명을 지정해 라우팅 알고리즘을 실시간으로 선택할 수 있습니다:

| 라우팅 전략 | 동작 특성 및 추천 활용 시나리오 |
| :--- | :--- |
| `auto` | 사용자가 대시보드의 **Fallback Chain** 에 지정한 순서대로 순차 호출하며 장애 발생 시 다음 모델로 전환합니다. |
| `auto:balanced` | 신뢰도를 최우선으로 두고 속도·지능을 균형 있게 배합하는 기본 알고리즘입니다. |
| `auto:smart` | 활성 풀 중 실시간 지능 지수(벤치마크)가 가장 높은 상위 모델을 선별하여 호출합니다. (복잡한 번역 및 심층 교열에 최적) |
| `auto:fast` | 측정된 처리량(throughput)과 TTFT가 가장 빠른 초고속 추론 엔진(Groq, Cerebras 등)을 우선 호출합니다. (실시간 에디터 교열에 최적) |
| `auto:reliable` | 최근 HTTP 200 성공률이 가장 높은 안정적인 프로바이더를 우선 호출합니다. |
| `auto:cheap` | 저비용 가중치 전략으로, 현재 모든 모델이 무료인 풀에서는 `auto:balanced`와 동일한 배합으로 동작합니다. |
| `auto:<profile>` | 대시보드에서 생성한 커스텀 체인 프로필(예: `auto:coding`, `auto:vision`)을 호출합니다. |
| `fusion` | 가상 모델로, 복수의 무료 모델에 병렬 질의한 뒤 Judge 모델이 최종 답변을 합성(Synthesis)하여 반환합니다. |

> [!TIP]
> **작업 유형 힌트 헤더 (`X-FreeLLM-Task-Type`)**: 요청 헤더에 `X-FreeLLM-Task-Type: code | chat | auto`를 전달하면 코드 작업 시 지능 가중치를 높이고, 일반 대화 시 속도 가중치를 높여 라우팅을 미세 조정할 수 있습니다. (또한 키워드 기반 체인 라우팅 규칙, 모델별 egress/Fetch Relay 설정, Tool-call Rescue, 30분 Sticky Sessions, 옵트인 Prompt Compression 기능도 내장되어 있습니다.)

---

## 3. 단계별 설치 및 셀프 호스팅 가이드 (Step-by-Step Deployment)

사용자의 운영 환경에 맞추어 다음 4가지 방법 중 가장 편리한 방식을 선택하여 배포할 수 있습니다.

### 방법 1: Docker Compose 기반 배포 (권장, 안정적인 상시 구동)

가장 권장되는 표준 배포 방식으로, 데이터베이스 볼륨이 안전하게 격리 보관됩니다.

#### [Windows PowerShell 배포 절차]
```powershell
# 1. 저장소 클론 및 이동
git clone https://github.com/tashfeenahmed/freellmapi.git
cd freellmapi

# 2. 32바이트 보안 암호화 키 생성 (AES-256-GCM용)
$Bytes = New-Object Byte[] 32
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($Bytes)
$ENCRYPTION_KEY = -join ($Bytes | ForEach-Object { "{0:x2}" -f $_ })

# 3. .env 환경 설정 파일 생성 (기본 포트 3001)
"ENCRYPTION_KEY=$ENCRYPTION_KEY`nPORT=3001" | Out-File -Encoding utf8 .env

# 4. 백그라운드 컨테이너 빌드 및 실행
docker compose up -d
```

#### [Linux / macOS Bash 배포 절차]
```bash
# 1. 저장소 클론 및 이동
git clone https://github.com/tashfeenahmed/freellmapi.git
cd freellmapi

# 2. OpenSSL을 활용한 64자리 Hex 암호화 키 생성 및 .env 저장
ENCRYPTION_KEY="$(openssl rand -hex 32)"
printf "ENCRYPTION_KEY=%s\nPORT=3001\n" "$ENCRYPTION_KEY" > .env

# 3. 컨테이너 백그라운드 구동
docker compose up -d
```

> [!TIP]
> **로컬 네트워크(LAN) 타 기기(태블릿, 모바일 등)에서 공유 접속하려는 경우:**  
> 기본 설정은 로컬 루프백(`127.0.0.1`)에만 바인딩됩니다. 가정 내 홈랩 서버나 라즈베리파이에서 구동하여 동일 Wi-Fi 대역의 다른 기기에서도 접근하려면 환경변수에 `HOST_BIND=0.0.0.0` 을 추가하여 구동하십시오:  
> `HOST_BIND=0.0.0.0 docker compose up -d`

---

### 방법 2: Docker 원라이너 자동 스크립트 배포

복잡한 설정 없이 단 한 줄의 명령어로 홈 디렉터리에 설치하고 실행합니다:

```bash
curl -fsSL https://freellmapi.co/install.sh | bash
```

* 스크립트가 자동으로 암호화 키 생성, 최신 컨테이너 이미지 풀, 자동 재시작 설정을 완료합니다.
* 기존 설치 상태에서 재실행해도 `.env` 암호화 키가 안전하게 보존되면서 최신 버전으로 업데이트됩니다.

---

### 방법 3: 데스크톱 앱 활용 (Windows / macOS 가장 간편한 GUI 방식)

Docker 설치가 부담스럽거나 데스크톱 환경에서 가장 간단하게 실행하고 싶은 사용자를 위한 네이티브 트레이/메뉴바 앱입니다.

1. **Windows**: **[Microsoft Store](https://apps.microsoft.com/detail/9PBN6G8K2B7F)** 에서 설치하는 것을 권장합니다 (코드 서명되어 Smart App Control 차단 없이 자동 업데이트 지원). 스토어 이용이 어려운 경우 **[FreeLLMAPI GitHub 공식 릴리즈](https://github.com/tashfeenahmed/freellmapi/releases/latest)** 에서 `FreeLLMAPI-Setup-<version>.exe` 또는 포터블 `FreeLLMAPI-<version>-win.zip`을 다운로드할 수 있습니다.
2. **macOS (12 Monterey 이상)**: **[GitHub 공식 릴리즈](https://github.com/tashfeenahmed/freellmapi/releases/latest)** 에서 `arm64`(Apple Silicon) 또는 `x64`(Intel)용 `.dmg`/`.zip`을 다운로드합니다.
3. 실행 후 시스템 트레이/메뉴바의 FreeLLMAPI 아이콘을 클릭하면 글래스 팝오버 창이 나타나며, 별도 계정/비밀번호 설정 없이 즉시 상태 확인 및 **통합 API 키(Unified API Key)** 복사가 가능합니다.

> [!NOTE]
> 모바일 환경에서는 **Android**(Google Play 및 실험적 Termux 설치)와 **iOS**(App Store) 앱도 공식 제공됩니다.

---

### 방법 4: Node.js 20+ 로컬 빌드 및 PM2 데몬 구동

개발자 또는 초경량 환경을 선호하는 경우 Node.js 환경에서 직접 구동할 수 있습니다:

```bash
# Node.js 20 이상 필요
git clone https://github.com/tashfeenahmed/freellmapi.git
cd freellmapi
npm install

# 암호화 키 생성 및 환경 파일 작성
ENCRYPTION_KEY="$(node -e 'console.log(require("crypto").randomBytes(32).toString("hex"))')"
printf "ENCRYPTION_KEY=%s\nPORT=3001\n" "$ENCRYPTION_KEY" > .env

# 프로덕션 빌드 및 PM2 데몬 실행
npm run build
npm install -g pm2
pm2 start server/dist/index.js --name freellmapi
pm2 save
```

---

## 4. 대시보드 설정 및 통합 API 키 발급 (Dashboard Setup)

배포가 완료되면 웹 브라우저를 열고 `http://localhost:3001` 에 접속합니다. (기본 로컬 바인딩 `127.0.0.1` 환경에서는 첫 방문 시 별도 코드 없이 대시보드 계정을 생성할 수 있으며, `HOST_BIND=0.0.0.0` 또는 리버스 프록시 환경에서는 서버 시작 로그 `docker compose logs freellmapi` 에 출력되는 1회용 설정 코드를 입력합니다.)

### 4.1 한국어 UI 전환
FreeLLMAPI 대시보드는 전 세계 60개 언어를 기본 지원합니다. 첫 접속 시 브라우저 언어를 자동 감지하며, 우측 상단 메뉴(⋯) ➔ **Settings** ➔ **Language** 에서 `한국어 (South Korea)` 를 선택하여 완전한 한국어 인터페이스로 전환할 수 있습니다.

### 4.2 무료 프로바이더 API 키 등록
좌측 네비게이션의 **키 관리(Keys)** 페이지로 이동하여 본인이 소유한 무료 API 키를 등록합니다. 키가 많을수록 풀이 확장되어 분당 요청 한도(RPM)를 완전히 무력화할 수 있습니다:

* **Google AI Studio**: Gemini 2.5 Flash / Gemini 1.5 Pro 무료 키 발급 ([aistudio.google.com](https://aistudio.google.com/))
* **Groq Cloud**: 초당 수백 토큰의 Llama 3.3 70B 무료 키 발급 ([console.groq.com](https://console.groq.com/))
* **Cerebras Cloud**: 고속 Llama 3.1 70B 추론 무료 키 발급 ([cloud.cerebras.ai](https://cloud.cerebras.ai/))
* **Mistral AI**: Codestral 및 Mistral Large 무료 키 발급 ([console.mistral.ai](https://console.mistral.ai/))
* **OpenRouter**: 다양한 오픈소스 모델 무료 엔드포인트 키 발급 ([openrouter.ai](https://openrouter.ai/))

> [!NOTE]
> 등록된 모든 외부 API 키는 서버 로컬의 SQLite에 **AES-256-GCM** 암호화되어 안전하게 기록되며, 외부 서버로 전송되지 않습니다.

### 4.3 통합 API 키(Unified API Key) 확인
**키 관리(Keys)** 페이지 상단 헤더에 표시된 `freellmapi-...` 형태의 마스터 키를 확인하고 **복사(Copy)** 버튼을 클릭합니다. 이 단 하나의 키가 Assistant Emily 플러그인과 통신하는 유일한 인증 수단이 됩니다.

---

## 5. Assistant Emily 플러그인과의 실전 연동 절차

이제 옵시디언의 **Assistant Emily** 플러그인에 방금 구축한 FreeLLMAPI 프록시를 연결합니다.

### 5.1 플러그인 설정 단계
1. 옵시디언 실행 ➔ 좌측 하단 **설정 (Settings, `Ctrl + ,`)** 아이콘 클릭.
2. 커뮤니티 플러그인 목록에서 **Assistant Emily** 설정 메뉴로 이동.
3. **AI 프로바이더 설정 (AI Provider Settings)** 섹션 탐색:
   * **API Provider**: `Custom OpenAI-compatible` (또는 `FreeLLMAPI`) 선택.
   * **API Base URL**: `http://localhost:3001/v1` 입력.
   * **API Key**: 대시보드에서 복사한 `freellmapi-...` 통합 키 입력.
   * **Model Name**: `auto` (또는 지능형 최상위 모델을 원할 경우 `auto:smart`, 고속 처리를 원할 경우 `auto:fast`).
4. **연결 테스트 (Test Connection)** 버튼 클릭:
   * 녹색 안내창과 함께 `"Connection successful! Available models verified."` 메시지가 출력되면 연동 완료.

```
+-----------------------------------------------------------------------+
|  Assistant Emily Settings                                             |
+-----------------------------------------------------------------------+
|  AI Provider:       [ Custom OpenAI-compatible                      v ]|
|  API Base URL:      [ http://localhost:3001/v1                       ]|
|  API Key:           [ freellmapi-9a8b7c6d5e4f3a2b1c... [Show]        ]|
|  Model Name:        [ auto                                           ]|
|                                                                       |
|  [ Test Connection ]  -->  [OK] Successfully connected via FreeLLMAPI |
+-----------------------------------------------------------------------+
```

> [!TIP]
> **다중 PC(OneDrive 동기화) 환경에서의 키 분리**: FreeLLMAPI는 PC마다 고유 통합 키(`freellmapi-...`)를 발급합니다. Assistant Emily는 데스크톱 런타임의 `os.hostname()`을 자동 감지·정규화하여 `deviceMappings[hostname]`에 기기별 프로바이더를 독립 바인딩하므로(`📍 이 기기에 적용` 시 전역 설정을 덮어쓰지 않음), 여러 PC에서 동일한 볼트를 동기화해도 키 충돌 없이 각 PC의 로컬 FreeLLMAPI에 연결할 수 있습니다. 사용자가 직접 지정한 기기 식별자는 동기화되는 `data.json`에 저장되지 않고 볼트 밖 홈 디렉터리의 로컬 전용 파일(`~/.assistant-emily-device.json`)에만 보관되므로, 동기화를 통한 타 PC 식별자 오염도 차단됩니다.

### 5.2 대용량 유튜브 스크립트(##Transcript) 번역 및 교열 실증
유튜브 클리핑 노트의 대용량 텍스트 번역 시 Assistant Emily와 FreeLLMAPI의 결합 동작 방식:
1. 사용자가 `## Transcript` 블록을 지정하고 번역 명령 실행.
2. **Assistant Emily** 가 마크다운 문법(타임스탬프 `03:45`, 위키링크, 코드 블록)을 고유 UUID 토큰으로 무손실 마스킹.
3. 스마트 청커가 텍스트를 최적 토큰 크기로 분할하여 FreeLLMAPI의 `/v1/chat/completions` 로 동시 전송.
4. **FreeLLMAPI** 지능형 라우터가 등록된 최대 87개 프로바이더 풀 중 가장 여유롭고 빠른 모델(예: Groq 또는 Google Gemini)로 자동 분배.
5. 중간에 특정 프로바이더가 429 쿼터 초과를 일으켜도 즉각 다음 프로바이더(Cerebras 등)로 매끄럽게 페일오버.
6. 응답 텍스트를 수신한 Assistant Emily가 UUID 토큰을 본래 마크다운 구문으로 100% 무손실 복원하고 서식을 정규화.

---

## 6. 통신 검증 및 API 테스트 (Verification & Code Examples)

터미널이나 스크립트 환경에서 프록시 서버의 동작을 독립적으로 검증할 수 있습니다.

### 6.1 cURL 검증 요청
```bash
curl http://localhost:3001/v1/chat/completions \
  -H "Authorization: Bearer freellmapi-your-unified-key" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "auto",
    "messages": [
      {"role": "system", "content": "You are Assistant Emily pairing engine."},
      {"role": "user", "content": "Respond with: FreeLLMAPI is online and operational."}
    ]
  }'
```

### 6.2 PowerShell 검증 요청
```powershell
$Headers = @{
    "Authorization" = "Bearer freellmapi-your-unified-key"
    "Content-Type"  = "application/json"
}
$Body = @{
    model = "auto:fast"
    messages = @(
        @{ role = "user"; content = "Hello FreeLLMAPI!" }
    )
} | ConvertTo-Json

$Response = Invoke-RestMethod -Uri "http://localhost:3001/v1/chat/completions" -Method Post -Headers $Headers -Body $Body
$Response.choices[0].message.content
```

### 6.3 응답 헤더 기반 실제 서빙 프로바이더 확인 (`X-Routed-Via`)
FreeLLMAPI는 모든 응답 헤더에 `X-Routed-Via` 값을 포함하여 실제 어떤 프로바이더와 모델이 요청을 처리했는지 투명하게 알려줍니다:
```http
HTTP/1.1 200 OK
Content-Type: application/json
X-Routed-Via: groq/llama-3.3-70b-versatile
X-Fallback-Attempts: 0
X-Response-Time-Ms: 412
```

---

## 7. 운영 모범 사례 및 트러블슈팅 (Best Practices & Diagnostics)

### 7.1 주요 장애 상황 및 해결 지침

| 증상 / 오류 메시지 | 근본 원인 | 해결 절차 |
| :--- | :--- | :--- |
| `All providers exhausted (429)` | 등록된 프로바이더의 무료 일일/분당 쿼터가 일시 소진됨 | 대시보드에서 추가 프로바이더(Cerebras, Mistral, Google 등)의 무료 키를 2~3개 더 등록하여 풀을 확장하십시오. |
| `docker: connect ECONNREFUSED` | Docker 컨테이너가 정상 기동되지 않았거나 포트 충돌 | `docker compose ps` 명령어로 상태 확인 후, 이미 3001 포트를 사용하는 프로세스가 있다면 `.env` 에서 `PORT=3002` 로 변경하십시오. |
| `Invalid Bearer Token (401)` | Assistant Emily에 입력된 API 키가 마스터 키와 불일치 | 대시보드(http://localhost:3001)의 **Keys** 페이지 상단에서 `freellmapi-...` 키를 다시 복사하여 플러그인 설정에 붙여넣으십시오. |
| 호스트 로컬 VPN/프록시 환경에서 연결 실패 | Docker 컨테이너 격리로 호스트의 프록시를 찾지 못함 | `.env` 파일에 `PROXY_URL=socks5h://host.docker.internal:7890` 과 같이 호스트 게이트웨이 주소를 명시하십시오. (VPS 외부 공개 환경에서는 `FREEAPI_BLOCK_PRIVATE_PROVIDER_URLS=true` 설정으로 대시보드 프록시/Fetch Relay의 사설·루프백 URL을 함께 차단할 수 있습니다.) |

### 7.2 안전한 데이터 백업
FreeLLMAPI의 모든 설정, 등록된 키, 통계 데이터는 SQLite 데이터베이스에 저장됩니다. 서버를 이전하거나 백업할 때는 다음 두 가지 요소를 반드시 함께 보관해야 합니다:
1. `.env` 파일에 저장된 `ENCRYPTION_KEY` (이 키가 없으면 저장된 API 키를 영구적으로 복호화할 수 없습니다.)
2. Docker 볼륨 또는 데이터 디렉터리 내의 `server/data/freeapi.db` 파일 (또는 `FREEAPI_DB_PATH`로 지정된 DB 파일 및 `FREEAPI_DB_BACKUP_PATH` 암호화 백업).

---

## 8. 결론 (Conclusion)

**FreeLLMAPI** 는 로컬 VRAM의 물리적 한계로 고성능 대형 모델을 상시 구동하기 어려운 환경에서, 전 세계 무료 LLM 자원을 단 하나의 고신뢰성 엔드포인트로 묶어주는 가장 완벽한 대안 인프라입니다.

**Assistant Emily** 의 **무손실 마크다운 문법 마스킹 파이프라인(Syntax Masking Pipeline)** 과 **FreeLLMAPI** 의 **지능형 다중 프로바이더 자동 우회 라우팅** 을 결합함으로써, 사용자는 비용 걱정이나 레이트 리밋 중단 없이 옵시디언 노트의 대용량 번역, 교열, 서식 자가 치유를 최고 수준의 품질로 누릴 수 있습니다.

---

## 🧭 위키 내비게이션
| 이전 단계 | 현재 페이지 | 다음 단계 |
| :---: | :---: | :---: |
| [◀ 제7편: 장애 진단 & FAQ](07-troubleshooting.md) | **FreeLLMAPI 아키텍처 및 연동 가이드** | [OFM 무손실 문법 마스킹 가이드 ▶](markdown-syntax-masking-pipeline-technical-guide.md) |
