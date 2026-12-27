# Assistant Emily

> Intelligent Markdown Proofreading, Context-Aware AI Translation, and Obsidian-Flavored Markdown (OFM) Autonomous Pair-Assistant for Desktop Obsidian.

The formal project name is **Assistant Emily**, and the Obsidian Community Plugin registration identifier is strictly lowercase `assistant-emily`.

`assistant-emily` is an enterprise-grade AI pair-assistant plugin engineered for researchers, technical authors, and knowledge workers in Obsidian desktop environments. Built on an explicit **Syntax Masking Pipeline**, it protects internal WikiLinks, hashtags, LaTeX formulas, callouts, and code blocks by isolating syntax tokens into placeholders prior to LLM processing, while delivering context-aware AI translation and proofreading.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Platform: Desktop Only](https://img.shields.io/badge/Platform-Desktop%20Only-orange.svg)]()
[![Obsidian: v1.7.2+](https://img.shields.io/badge/Obsidian-v1.7.2%2B-purple.svg)](https://obsidian.md)
[![Version: v1.2.4](https://img.shields.io/badge/Version-v1.2.4-green.svg)](CHANGELOG.md)
[![TypeScript: Strict Mode](https://img.shields.io/badge/TypeScript-Strict%20Mode-blue.svg)]()
[![Privacy: Direct Connection](https://img.shields.io/badge/Privacy-Direct%20Connection-success.svg)](SECURITY.md)

---

## Key Features

* **Antigravity-Style Dynamic Workflow**: A clean, borderless streaming interface that replaces bulky status cards with high-contrast typography. Includes real-time Thought Stream with auto-collapse, live target document indicators, unified badge cancel control (`실행 중 X.Xs ✕`), and an action-driven 4-stage session result layout (`[Review Diff ↗]`, `[Copy ⎘]`, `[Open File ↗]`).
* **Hotkey-Driven Selection Translation & Proofreading**: Instantly trigger selection translation (`emily-quick-translate-selection-append`) or selection AI proofreading via customizable Obsidian hotkeys or editor context menu (`editor-menu`) without breaking writing flow.
* **Markdown & OFM Syntax Token Masking**: Internal WikiLinks (`[[Note]]`), hashtags (`#tag`), LaTeX math (`$...$`), callouts (`> [!note]`), and chapter timestamps (`TOCTIME`) are isolated into dedicated placeholders prior to LLM processing to protect document structure and links.
* **Context-Aware Professional Translation & Tone Alignment**: Supports Full Document Translation (default), Selection-Scoped Translation, and Paragraph Bilingual Parallel Alignment (1:1 sentence comparison) with consistent tone rewrites (Academic, Polite, Friendly).
* **Video Clipping Note Partitioning & 1,800-Character Smart Chunking**: Retains Pre-Transcript metadata (video embeds, timestamps, contact lists) with original line breaks intact; only strips timestamps in subtitle transcripts and reflows fragmented speech into coherent paragraphs.
* **FreeLLMAPI & Device-Profile Management**: Built exclusively for **FreeLLMAPI** (87 free providers, 1,313 endpoints, ~10.1B tokens/month) with isolated machine-level device profiles to eliminate cloud vault (OneDrive, iCloud, Obsidian Sync) configuration collisions.

---

## Documentation Hub

Assistant Emily provides comprehensive, step-by-step user manuals and technical guides in the [`/docs`](docs/README.md) directory and the [GitHub Wiki](https://github.com/sparklings/emily/wiki).

| Part | User Manual / Technical Guide | Core Contents & Link |
| :--- | :--- | :--- |
| **Part 1** | [Quick Start & Installation](docs/01-quick-start.md) | 3-minute setup, community plugin installation, hotkey and context menu translation |
| **Part 2** | [FreeLLMAPI & Device Profiles](docs/02-ai-providers-setup.md) | FreeLLMAPI integration, model selection, and isolated multi-device profiles |
| **Part 3** | [Smart Translation & Hotkeys](docs/03-translation-and-hotkeys.md) | Selection append, quick hotkeys, 1,800-char chunking, 1:1 bilingual matching |
| **Part 4** | [Proofreading & Live Diff Review](docs/04-proofreading-and-diff-review.md) | Selection proofreading hotkeys, spelling, grammar, diff review, and live sync |
| **Part 5** | [Video Clipping & Transcripts](docs/05-video-clipping-and-transcripts.md) | Pre-transcript metadata lock, subtitle cleaning, H3 sub-titles, STT disambiguation |
| **Part 6** | [OFM Syntax Masking & Safety](docs/06-syntax-masking-and-safety.md) | 10-element UUID token taxonomy, TOCTIME chapter locking, OFM self-healing |
| **Part 7** | [Troubleshooting & FAQ](docs/07-troubleshooting.md) | Diagnostics, 502/413 error remedies, hotkey customization, and frequently asked questions |
| **Tech 1** | [FreeLLMAPI Architecture & Integration](docs/freellmapi-technical-guide.md) | 87 provider & 1,313 endpoint architecture analysis, fallback routing & Fusion |
| **Tech 2** | [OFM Syntax Masking Pipeline](docs/markdown-syntax-masking-pipeline-technical-guide.md) | Regex UUID token taxonomy, token preservation, self-healing normalization |
| **Index** | [Documentation Hub (README.md)](docs/README.md) | Complete documentation index, reading roadmap, and architecture overview |

---

## Quick Start

### 1) Plugin Installation
Assistant Emily is officially released on the [Obsidian Community Plugins Directory](https://community.obsidian.md/plugins/assistant-emily):
1. In Obsidian, open **Settings ➔ Community plugins**.
2. Ensure **Restricted mode** is disabled, then click **Browse**.
3. Search for **Assistant Emily** and click **Install**, then click **Enable**.

### 2) FreeLLMAPI Configuration
Open Obsidian **Settings ➔ Assistant Emily ➔ AI Providers**:
* **API Base URL**: `http://localhost:3001/v1` (self-hosted local/desktop/Docker instance, or `http://<LAN-IP>:3001/v1`)
* **API Key**: Enter your FreeLLMAPI unified key (`freellmapi-...`)
* **Model**: Enter your preferred model (e.g. `dots-3-note-preview:free`, `gemini-2.5-flash`, `deepseek-chat`)
* Click **[Test connection]** to verify online status.

### 3) Routine Operations
1. Click the sparkles icon (✨) on the left ribbon to reveal the **Assistant Emily Sidebar**.
2. Toggle translation on and select your scope (`Full document`, `Selection only`, `Paragraph bilingual`).
3. Click **[🚀 Start task]** to execute the pipeline with real-time timeline telemetry and restored markdown output.

---

## Quick Feature Reference

| Category | Supported Modes / Options | Description & Key Invariants |
| :--- | :--- | :--- |
| **Translation Scope** | `Full document (all)` | Completely translates H1~H6 headings and body text (default) |
| | `Selection only (selection)` | Atomically translates only the highlighted text block via `replaceRange` |
| | `Paragraph bilingual (bilingual)` | Pairs original paragraphs with translated paragraphs 1:1 for study and review |
| **Proofreading Tools** | `Spelling check` | Detects and fixes spelling typos and orthographic mistakes |
| | `Grammar check` | Resolves subject-predicate mismatches, passive voice, and postposition errors |
| | `Strip timestamps` | Cleans residual subtitle timestamps from video clipping notes (when OFF during translation, preserves original line breaks and uses literal 1:1 translation) |
| **Tone & Style** | `Academic` / `Polite` / `Friendly` | Unifies sentence endings and stylistic registers across the entire document |
| **OFM Normalization** | `Heading newline padding` | Automatically guarantees blank lines around headings (`#`–`######`) |
| | `Callout continuity` | Restores missing `>` quote prefixes across multi-line Obsidian callouts |
| **Workflow & UX** | `Borderless Thought Stream` | Real-time reasoning trace with auto-collapse (`Thought for X.Xs ›`) |
| | `Unified Cancel Badge` | Single-click `✕` cancellation integrated directly inside the running status pill badge |
| | `Selection Hotkeys & Menu` | One-touch hotkeys for selection translation and proofreading with live inline feedback |
| | `Action-Driven Session View` | Clean 4-stage result summary with direct diff review and target file jump links |

---

## Latest Release Information (v1.2.3)

**Unreleased (develop)**:
* **프로바이더 등록 절차 간소화 (#66)**: 등록 시 강제 연결 검증 경고 모달 제거 — 즉시 저장, 연결 테스트는 필요 시 선택적으로 실행.
* **프로바이더 모달 UI 정제 (#64)**: API type 읽기 전용 처리, 샘플 모델 자동 추가 토글 레이블 정렬 (사용자 정의 헤더 여백 정리 잔여).
* **설정 UI 다국어화 (#63)**: 프로바이더 모달 레이블 `t.settings.*` 키화(ko/en), 괄호 병기·불필요 설명 제거.
* **다중 파일 번역 큐 + 청크 체크포인트 (#67)**: `TranslationJobQueue` FIFO 순차 처리·파일별 상태(진행/완료/실패), 청크 단위 체크포인트(`saveChunkResult`/`loadChunkResult`)로 실패 시 남은 청크만 재전송, 사이드바에 파일별 진행률·취소/재시도 버튼 추가.
* **프로바이더 삭제 시 테스트 결과 정리 (#61 Minor 4)**: `providerTestResults` 잔존 기록 제거로 가드 우회 방지.
* **LLM 요청 안정성 (#44)**: 30초 요청 타임아웃 상시 적용, 2xx 비-JSON 응답 파싱 보호, abort 리스너·타이머 정리.
* **수동 기기 식별자 로컬 전용 저장 (#43)**: `currentDeviceHostname`을 볼트 밖 `~/.assistant-emily-device.json`으로 이전(1회성 마이그레이션), 동기화 재유입 차단.
* **LLM 키·엔드포인트 원자적 해석 (#42)**: `testProvider` config 경쟁 상태 제거(`endpointOverride`), 유효 키·URL 선출 원자화, 후보 키 오염 제거.
* **결과 적용 정합성 (#41)**: 적용 시점 좌표 검증·재탐색, `replaceRange` 전환, approved 조건 통일.
* **번역 엔진 경미 결함 (#57)**: 파일 접미사 오탐, 언어코드 화이트리스트 정규화, 재시도 메타데이터 불일치, 교정 필터 생략 수정.
* **대용량 청크 재시도 (#58)**: 502/통신 장애 지수 백오프 자동 재시도 및 청크 스로틀링 방어.
* **통합 테스트**: `npm test` 115개 테스트 모두 통과 (`tsc --noEmit`·`eslint src/` 포함).

* **Security & Release Provenance (#33)**:
  * Hardened `navigator.clipboard.writeText()` with explicit `try/catch` error handling and documented write-only clipboard usage (`readText` never called) in [SECURITY.md](SECURITY.md).
  * Standardized CI-only tag releases via `.github/workflows/release.yml` so GitHub build provenance attestations are atomically generated for `main.js`, `manifest.json`, and `styles.css`.
* **Translation + `Strip timestamps` ON Integration (v1.2.2)**:
  * Integrated `MarkdownFormatter.cleanScriptTimestamps()` preprocessing into `TranslationEngine.runTranslation()` when `Strip timestamps` is ON, enabling seamless timestamp removal and paragraph reflow during both initial translation and same-language re-translation.
  * Made `Transcript` timestamp-preservation prompt rules conditional on `!options.removeTimestamps`, and optimized standalone `Strip timestamps` proofreading to run locally without unnecessary LLM calls.
* **Streamlined Sidebar UX & Unified Cancel Badge (v1.2.1)**:
  * Reordered **Translation** above **Proofreading**, removed the custom instruction textarea and inline task queue stream, integrated a compact `✕` cancel button inside the `실행 중 X.Xs` pill badge, shortened `Open file ↗`, and raised the floating navigator `bottom` offset to `48px`.

For complete release details, see [CHANGELOG.md](CHANGELOG.md).

---

## System Requirements & Prerequisites

* **Obsidian**: v1.7.2 or higher (Desktop only)
* **Operating System**: Windows 10/11, macOS, Linux
* **AI Backend**: FreeLLMAPI (`http://localhost:3001/v1` / [freellmapi.co](https://freellmapi.co))

---

## LLM & AI Agent Indexing (AI Ingestion)

* **Summary Specification**: [`llms.txt`](llms.txt) and [`docs/llms.txt`](docs/llms.txt)
* **Full Architecture Specification**: [`llms-full.txt`](llms-full.txt)
* **AI Coding Agent Rules**: [`.github/copilot-instructions.md`](.github/copilot-instructions.md)
* **Software Citation**: [`CITATION.cff`](CITATION.cff)

---

## Privacy, Security & Disclosures

> **Local-First & Zero-Telemetry Disclosure**: Assistant Emily does not operate intermediate relay servers, collection telemetry, or third-party analytical trackers. All network communication is dispatched directly to the local or cloud endpoint specified in user settings. For details, consult [SECURITY.md](SECURITY.md).

---

## License

Assistant Emily is open-source software licensed under the [MIT License](LICENSE).

---

## 🇰🇷 한국어 요약 안내 (Korean Summary)

Assistant Emily는 옵시디언 데스크톱 환경에서 위키링크, 태그, 수식, 콜아웃 등 옵시디언 고유 문법 요소를 토큰 마스킹으로 보호하며 AI 번역과 교열을 수행하는 공식 커뮤니티 플러그인입니다. FreeLLMAPI 전용으로 설계되어 87개 무료 LLM 프로바이더(1,313개 엔드포인트, 월 약 101억 토큰)를 완전 무료로 제공합니다. 단계별 한국어 사용자 매뉴얼 및 가이드는 [/docs 문서 모음](docs/README.md) 및 [GitHub Wiki](https://github.com/sparklings/emily/wiki)에서 확인하실 수 있습니다.
