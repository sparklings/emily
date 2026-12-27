# Changelog

All notable changes to the **Assistant Emily** project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

### Improved
* **Provider Model Auto-Fetch (#59 P0)**:
  * Added `LLMProxyClient.fetchModels(baseUrl, apiKey)` — an OpenAI-compatible `GET {baseUrl}/models` call that returns the server's available model IDs (`llmClient.ts`).
  * Provider accordion in settings now offers a **[모델 목록 가져오기 / Fetch model list]** button: it queries the endpoint and merges newly discovered models into `providers[].models` (existing models keep their display names and enabled state; new ones are added enabled), with success/failure/empty `Notice` feedback — no more typing model IDs by hand (`settingsTab.ts`).
  * Added i18n keys (`fetchModelsBtn`, `fetchModelsTesting`, `fetchModelsSuccessNotice`, `fetchModelsFailNotice`, `fetchModelsEmptyNotice`) for ko/en.
  * Added `[TC-105]` integration test (105 tests).

* **Provider Preset Cleanup & Optional Sample Models (#59 P1)**:
  * Removed local-server-only presets (`ollama`, `lmstudio`, `vllm`) from the provider modal preset list — use **Custom (직접 설정)** with the new model auto-fetch instead (`providerModal.ts`).
  * Preset `defaultModels` injection is now opt-in via a **샘플 모델 자동 추가 (Auto-add sample models)** toggle; new providers saved without it start with an empty model list instead of a forced `auto` placeholder model.
  * Editing an existing provider and switching presets now preserves user-entered values (`baseUrl`, `id`, `name`); only the key placeholder hint updates.
  * Added `[TC-106]` integration test (106 tests).

* **Provider ID Immutable After Creation (#59 P2)**:
  * Locked down P2 behavior with regression coverage: `id` input is disabled (with visual `is-disabled` state) when editing an existing provider and can only be set on creation, with the duplicate-ID guard retained; display `name` is independent of `id` (auto-sync from ID stops once the user edits the name manually).
  * Added a hover hint on the locked ID field ("ID는 생성 후 변경할 수 없습니다.") (`providerModal.ts`).
  * Added `[TC-107]` integration test (107 tests).

* **Provider Save Connection Verification Guard (#59 P3)**:
  * Unified provider test results into the shared `plugin.providerTestResults` map so both the settings tab and `ProviderModal` can access test history (`main.ts`, `settingsTab.ts`).
  * Saving a provider without a passing connection test now triggers a warning confirmation modal (`ProviderSaveConfirmModal`) with explicit options: **그래도 저장 (Save anyway)** or **취소 (Cancel)** (`providerModal.ts`).
  * Added `[TC-108]` integration test (108 tests).

* **Batch Model Enable/Disable Buttons (#59 P4)**:
  * Added **모두 활성화 (Enable all)** and **모두 비활성화 (Disable all)** buttons to the provider action row, toggling every registered chat model's `enabled` state at once with save, client refresh, and re-render; an empty model list is guarded with a notice (`settingsTab.ts`).
  * Added `[TC-109]` integration test (109 tests).

* **FreeLLMAPI Dedicated Model List Endpoint (#59 P5)**:
  * `fetchModels` now detects FreeLLMAPI endpoints via the unified key prefix (`freellmapi-`) or the default port pattern (`:3001`) and uses the dedicated filter `GET /models?available=true` to list only models that can actually serve a request right now, falling back to the plain `GET /models` for older server versions (`llmClient.ts`).
  * Added `[TC-110]` integration test (110 tests).

* **Code Review Fixes — Save-Guard Staleness, i18n, Duplicate Model Merge (#61)**:
  * Provider connection test results now snapshot `baseUrl`/`apiKey`; saving a provider whose endpoint or key changed since the last test re-triggers the save-confirmation warning instead of silently trusting the old pass (`main.ts`, `settingsTab.ts`, `providerModal.ts`).
  * The newly added P1/P3/P4 UI strings (batch enable/disable buttons and notices, sample-models toggle, save-confirmation modal) are now fully localized via 11 new i18n keys in `types.ts`/`ko.ts`/`en.ts`.
  * `fetchModels` merge now de-duplicates model ids returned twice by the server (`existingIds.add(id)` inside the merge loop) (`settingsTab.ts`).
  * Added `[TC-111]` integration test (111 tests).

* **Preset Minimization & FreeLLMAPI Dedicated Preset (#61 Refinement)**:
  * Minimized provider presets to 2 essential options: `FreeLLMAPI (Dedicated)` (default) and `OpenAI-compatible / Custom` (removed OpenAI, Gemini, DeepSeek, Groq, Anthropic, OpenRouter, Ollama, LM Studio, vLLM presets).
  * Set `freellmapi` as the default preset with `http://localhost:3001/v1` base URL for new providers (`providerModal.ts`).
  * Added `[TC-112]` integration test (112 tests).

* **Provider Settings i18n & Label Simplification (#63)**:
  * Replaced hard-coded provider modal labels with `t.settings.*` i18n keys (`displayName`, `providerPreset`, `apiKey`, `streamingMode`, `noStainlessHeaders`, etc.) across `types.ts`/`ko.ts`/`en.ts`, removing parenthetical bilingual labels and redundant helper text.
  * Recorded `[TC-114]` coverage inside the integration suite.

* **Provider Delete Test-Result Cleanup (#61 Minor 4)**:
  * Deleting a provider now also removes its entry from `plugin.providerTestResults`, preventing stale passing-test records from bypassing connection-verification guards if the same provider ID is recreated later (`settingsTab.ts`).
  * Added `[TC-115]` integration test.

* **Provider Modal UI Refinement (#64)**:
  * `API type` is now read-only (`readonly` + `is-disabled`) because it is determined by the selected preset (`providerModal.ts`).
  * The sample-models auto-add toggle label is now a semantic `<label class="emily-checkbox-label">` that also toggles the switch on click (TC-116).
  * Remaining item tracked in issue #64: custom headers section typography/whitespace polishing.

* **Streamlined Provider Registration — Immediate Save Without Forced Connection Test (#66)**:
  * Removed the save-time connection-verification warning modal (`ProviderSaveConfirmModal` guard); saving a provider now completes immediately regardless of test history.
  * Connection testing remains available as an optional user-initiated action from the provider settings (`Connectivity Test`), not a prerequisite for registration.
  * Updated `[TC-108]` and added `[TC-117]`; integration suite now covers **115 tests**.

* **Multi-file Translation Queue & Chunk Checkpointing (#67)**: New `TranslationJobQueue` (`translationJobQueue.ts`) runs translation jobs FIFO, one at a time, with per-file status (`pending`/`processing`/`completed`/`failed`) and job removal; `TranslationEngine.addJobToQueue()` / `processNextJob()` expose it (`translationEngine.ts`).
  * Chunk-level checkpointing: each finished chunk is persisted with `saveChunkResult()` and restored by `loadChunkResult()`, so a failed/resumable job re-sends only the remaining chunks instead of the whole file (survives 502/network interruption). `runTranslation()` honours the queue and skips completed chunks.
  * Sidebar UI (`sidebarView.ts`): queue status container with per-job file name, chunk progress (`Chunks: X/Y`), cancel and retry buttons, plus i18n keys (`queuePending`/`queueProcessing`/`queueCompleted`/`queueFailed`/`queueCancelBtn`/`queueRetryBtn`/`noJobsInQueue`) in `types.ts`/`ko.ts`/`en.ts`.
  * Added `[TC-76]`-`[TC-78]` integration tests (queue FIFO/status, checkpoint resume, sidebar queue UI) and a 9-test sidebar view suite; `npm run check`, `npm run lint` and `npm test` all pass (115 TCs, exit 0; the only notes are pre-existing live-LLM network `fetch failed` cases TC-03/TC-04).

* **Target Locked UI Removal (#68 follow-up)**:
  * Removed the `(작업 대상 고정 / Locked)` label and `is-locked` badge from the target file indicator in the sidebar during active task execution; now, only the target file name is displayed for a cleaner look.
  * Updated UI logic to consistently display the active target file regardless of execution state, removing the locked-specific render path.
  * Updated `integration_test.mjs` verification to match the minimal UI.

### Fixed
* **Translation Save & Recovery Data-Loss Prevention (#54)**:
  * Overwrite strategy is now guarded against stale writes: before `vault.modify`, the engine re-reads the document and compares it with the content captured at translation start. If the document changed while the translation was running (user edits over the minutes-long run), the translation is saved to a new file instead of silently overwriting the user's edits, with a `Notice` (`staleConflictNotice`) explaining the conflict.
  * A quality guard protects the overwrite path from saving untranslated source text: when 50% or more chunks fail translation quality validation (untranslated leakage, CoT monologue, etc. — tracked via `stats.failedChunkCount`), the result goes to a new file with a `Notice` (`qualityFallbackNotice`) instead of overwriting the document with leftover source text.
  * Quick-selection translation placeholder cleanup no longer swallows user content: the cancel/recover, success-replace, and error-replace paths now locate the inline status block via exact literal matching (`src/utils/inlinePlaceholder.ts` → `resolveInlinePlaceholderRange`) instead of a backward `lastIndexOf('\n\n> ')` scan, so quote blocks the user adds while a translation is pending are never deleted. If the status line was edited by the user, the fallback removes only the placeholder token's own line.
  * `new_file` same-second path collisions no longer silently overwrite an existing result file; a `_2`, `_3`, … suffix is applied until a free path is found and the file is created fresh.
  * Added `[TC-101]`–`[TC-104]` integration tests (104 tests).

* **Bilingual Formatting & Language Detection Accuracy (#56)**:
  * Bilingual completion detection no longer treats any `---` horizontal rule as an already-formatted bilingual document; it now checks for the actual bilingual marker label (`🌐 **번역**`).
  * Paragraph pairing is only done 1:1 when paragraph counts match exactly. On mismatch, headings/timestamps are used as anchors to align sections; if alignment is unreliable, the whole source document is preserved and the translation is appended as a blockquote instead of risking shifted pairs or lost source text.
  * Korean detection now uses Hangul ratio plus comparison against Latin character count instead of a fixed 11-character threshold, preventing English documents quoting Korean words from being misdetected as Korean.
  * Language detection strips only leading YAML frontmatter via `MarkdownFormatter.extractFrontmatter`, so content between mid-document `---` horizontal rules is no longer removed.
  * Spanish-unique characters (`¿¡ñ`) are checked first, and French-exclusive accents are checked before shared accented vowels, reducing French/Spanish misdetection.
  * Added `[TC-100]` integration test (100 tests).

* **Markdown Invariant Violations — Chunk-Boundary Masking Bypass and Code-Fence Unwrap False Positives (#52)**:
  * `splitIntoSmartChunks` now tracks opening/closing balance of fenced code blocks (` ``` ` / `~~~`), block math (`$$...$$`), Obsidian comments (`%%...%%`), and callouts/quotes (`>`) via atomic block extraction, so chunks are never split inside protection blocks (preventing masked code/math/comments from leaking to the LLM untranslated or damaged at boundaries).
  * Oversized protected blocks are kept intact as a single chunk instead of being force-split, preserving Markdown invariants.
  * LLM output fence unwrapping is now limited to strict outer-wrapper detection: first line an exact fence, last line the matching closing fence, balanced interior fences, and rollback when remaining fence parity is unbalanced. Original chunks that are themselves code blocks keep their fences intact, and both main and self-healing retry paths use the same guard.
  * Added `[TC-99]` integration test covering protected-block chunking, atomic oversized block handling, and fence unwrap safeguards (99 tests).

* **LLM Output Truncation (`finish_reason=length`) Handling (#53)**:
  * A truncated translation response (`finish_reason === 'length'`) is now discarded instead of being silently accepted; the affected chunk is re-split at the nearest paragraph, line, or sentence boundary (with fixed-length hard-split fallback) and re-requested recursively (up to depth 5).
  * The self-healing retry response is also checked for `finish_reason === 'length'`; a truncated retry is not adopted and triggers the same split-and-retry recovery.
  * `splitIntoSmartChunks` now enforces a final hard-split guard so no chunk ever exceeds `maxChunkLength`, even for a single long paragraph with no sentence boundaries.
  * Proofreading responses now check `finish_reason === 'length'` and show a user `Notice` warning that the result may be incomplete instead of silently returning zero items.
  * Added `[TC-98]` integration test covering truncation detection, split/retry wiring, hard-split guard, and proofreading notice (98 tests).

* **LLM Request Stability — Timeout, JSON Parsing Guard, Listener Cleanup (#44)**:
  * Every LLM request (`requestUrl` chat completion) now races a 30-second timeout timer via `Promise.race`, so unresponsive endpoints (including the connection test and the up-to-7-port auto-probe loop) fail with a clear `LLM 요청 타임아웃 (30초)` error instead of hanging the UI indefinitely.
  * 2xx responses with a non-JSON body (HTML error pages, empty bodies) no longer crash with an opaque SyntaxError — parsing is guarded and converted to `응답 본문을 파싱할 수 없습니다 (유효한 JSON이 아님)` with a 200-character server-body snippet for diagnosis.
  * Abort listener leak fixed: the user-cancellation listener is removed via `removeEventListener` in a `finally` block when the request settles before the signal aborts, and the timeout timer is always cleared, so per-request resources no longer live for the remaining lifetime of a shared AbortSignal.
  * Added `[TC-97]` integration test covering the timeout constant and race wiring, the JSON parsing guard with snippet error, and the `finally` timer/listener cleanup (97/97 tests passing).

* **Manual Device Identifier Local-Only Storage (#43)**:
  * The manually specified device identifier (`currentDeviceHostname`) is no longer stored in the OneDrive-synced `data.json` — it now lives exclusively in a local-only file outside the vault (`~/.assistant-emily-device.json` in the user's home directory), restoring the device-key isolation requirement where PC-A's manual binding could leak to PC-B via vault sync.
  * Legacy migration: on load, an identifier still present in `data.json` is moved once to the local-only file (existing local values win if already present) and stripped from the synced settings; `saveSettings` also always strips the field before writing, so a re-synced value from another PC can never re-introduce it.
  * `getDeviceHostname` now resolves the manual identifier from an in-memory cache fed by the local-only file, falling back to runtime `os.hostname()` detection — identical to the effective resolvers, so hostname-bound profiles and 401 auto-probe candidates stay per-device.
  * Added `[TC-96]` integration test covering the local-only file load/save, removal of the settings-field reference in `getDeviceHostname`, legacy migration with strip, `loadSettings` wiring, and save-time removal (96/96 tests passing).

* **LLM Key·Endpoint Atomic Resolution (#42)**:
  * `testProvider` no longer temporarily mutates the shared singleton llmClient config (`config.apiKey`/`baseUrl`); test and port auto-probe requests now pass a per-request `endpointOverride` (`{ baseUrl, apiKey }`) through `executeSingleProviderRequest`, eliminating the race where a translation/proofread run started during key/port diagnostics (several seconds) could read the test override and send user content to the wrong provider key·endpoint combination.
  * Introduced a single shared effective-source election (`electEffectiveSource`) in `deviceKeyManager.ts`: `resolveEffectiveApiKey` and `resolveEffectiveEndpoint` now always derive the key and the URL from the same elected provider/profile object, removing the key-URL fallback mismatch where a bound provider's empty `apiKey` was adopted but an empty `baseUrl` fell through to the next tier ('key from P, endpoint from Q' leakage). A bound provider with an empty URL now inherits the global URL instead of switching to another provider.
  * `getCandidateKeys` no longer pollutes the 401 auto-probe candidate list with other PCs' dedicated legacy profile keys when the device hostname cannot be detected — the host now resolves to `'default'` (consistent with the effective resolvers) so hostname-bound profiles are excluded.
  * `initServices` in `main.ts` replaced the `||`-chain fallback (which could pair an empty provider key with the global cloud key) with the atomic `resolveEffectiveEndpoint`/`resolveEffectiveApiKey`/`getEffectiveModelForDevice` resolvers, so URL·key·model all come from one consistent resolution.
  * Added `[TC-95]` integration test covering the config-mutation removal, per-request endpoint override, shared election function, atomic provider key·URL adoption, hostname-pollution guard, and initServices fallback removal (95/95 tests passing).

* **Result Application Consistency — User Edit Loss Prevention (#41)**:
  * Added a pure editor-range resolver (`src/utils/editorRangeResolver.ts`) that verifies coordinates captured before LLM execution still match the original text at apply time, falls back to text-search-based coordinate re-location (choosing the occurrence closest to the captured position), and returns `null` when the original text cannot be found.
  * Proofread diff modal: stale-coordinate overwriting removed — when the captured selection range no longer matches (user edited the document while the LLM was running), the apply now warns and aborts instead of silently clobbering user edits with `replaceRange` at outdated coordinates.
  * Selection translation (overwrite/append): the selection's `from`/`to` coordinates are captured before the pipeline runs and applied via `replaceRange` with range verification/re-location, instead of `replaceSelection` on whatever happens to be selected at completion time (previously, selecting other text while waiting replaced unrelated content or inserted the translation at the wrong position).
  * Proofread diff modal: unified the approved-item condition (`approved !== false`) with the checkbox display logic (`approved ?? true`) so checked items are no longer silently skipped by "Apply Selected" when `approved` is `undefined`.
  * Added `[TC-94]` integration test covering the range resolver, conflict-abort warnings, `replaceRange` conversion, and approved-condition unification (94/94 tests passing).

* **Translation Engine Minor Defect Bundle (#57)**:
  * Fixed `getLanguageSuffix()` false-positive file extensions by replacing substring checks (`chinese` → `es`, `french` → `en`, `portuguese` → `es`) with word-boundary exact token matching, and reordered `zh-tw` detection before `zh` so Traditional Chinese files no longer get the `zh` (Simplified) suffix.
  * Hardened `normalizeLanguageCode()` in `languageDetector.ts` with a whitelist normalization: locale variants (`zh-cn`/`zh-tw`) unify to `zh`, and unsupported codes (e.g. `pt`) now return an empty string so `isSameLanguage()` no longer false-positives distinct languages as identical.
  * Fixed self-healing retry metadata mismatch: when a retried chunk response fails quality validation and is not adopted, the originally adopted response's model/telemetry metadata is restored instead of leaking the rejected retry's metadata.
  * Fixed progress reporting for (defensive) empty chunk skipping so the `[current/total]` progress counter only increments for actually processed chunks.
  * Fixed the proofreading category whitelist filter being skipped when no category was selected and no custom instruction existed — filtering now always applies (except with custom instructions), preventing unvalidated LLM suggestions from passing through.
  * Clarified the `restoreTimestampTokenNewlines()` branch comment that incorrectly implied it detects pre-existing `

` before a timestamp token (the regex cannot match across `

`, so such lines are naturally preserved).
  * Added `[TC-93]` integration test covering the suffix token matching, zh-tw ordering, language-code whitelist, retry metadata restore, progress counter, and proofread filter edge (93/93 tests passing).

### Added
* **Chunk Translation Resilience & Retry Defense (#58)**:
  * Added `executeWithRetry` exponential backoff wrapper in `TranslationEngine` to automatically retry transient LLM Proxy/network failures (`502 Bad Gateway`, `503 Service Unavailable`, `504 Gateway Timeout`, `fetch failed`, `ECONNREFUSED`, `ETIMEDOUT`) up to 3 times per chunk with 1s/2s/4s progressive backoff delays.
  * Added inter-chunk throttling guard (`CHUNK_THROTTLE_MS = 250ms`) between sequential chunk requests to prevent FreeLLMAPI proxy overload and rate-limit throttling.
  * Ensured `AbortSignal` user cancellation immediately interrupts retry backoff delays and network attempts.
  * Added `[TC-92]` integration test verifying chunk retry wrapper, exponential backoff math, throttling, and abort propagation (92/92 tests passing).

---

## [1.2.4] - 2026-12-24

### Added
* **Obsidian Community Plugin Approval**:
  * Passed the Obsidian Community Plugin review and listed in the official community plugin directory.

### Changed
* **FreeLLMAPI Technical Guide Sync (`v0.16.78`) (#35)**:
  * Updated `docs/freellmapi-technical-guide.md` to reflect upstream `tashfeenahmed/freellmapi` `v0.16.78` changes (new/expanded adapters including 60db, Munito, Meldport, VoidAI, ElectronHub, HF Spaces, and Cloudinary/Nyckel; cross-model cooldown and 410-retired model handling; keyword chain routing, egress/Fetch Relay, and `FREEAPI_BLOCK_PRIVATE_PROVIDER_URLS` proxy checks; plus Assistant Emily `os.hostname()` multi-PC isolation guidance).

### Fixed
* **Local ESLint Zero-Warning Cleanup (#39)**:
  * Unified brand casing across provider/model UI strings and their source button labels: `[+ Add provider]` → `[+ Add Provider]` and `[+ Add chat model]` → `[+ Add Chat Model]` in the ko/en locales (`addProviderBtn`, `addChatModelBtn`) and the settings-tab empty-state guidance texts, plus `No stainless headers` → `No Stainless headers` and `모델 활성화 (enable this model)` → `모델 활성화 (enable this Model)`.
  * Extracted the `http://localhost:11434/v1` URL placeholder and the `예: qwen2.5:32b, gemini-2.5-flash` model-ID placeholder into constants so the type-aware `obsidianmd/ui/sentence-case` rule (which restricts disabling) no longer flags lowercase-correct URL schemes and API model identifiers, keeping the user-visible text unchanged.
  * Set `reportUnusedDisableDirectives: 'off'` in `eslint.config.mjs` so the review-environment-only disable directive (#38) does not surface as an unused-directive warning locally, achieving `0 errors / 0 warnings` on `npm run lint`.
* **Review Follow-up: Eliminate Residual `no-unsafe-*` Warnings on `os.hostname()` (#38)**:
  * Added a justified inline ESLint exception (`no-unsafe-assignment`, `no-unsafe-call`) around the single `osHostname()` call in `getDetectedOsHostname()`, eliminating the two remaining type-aware lint warnings raised by the community plugin review environment, where `@types/node` is not resolved and the `os` module falls back to an `error`/`any` type.
  * Runtime safety is unchanged: the existing `try/catch` still guarantees an empty-string fallback when host detection fails.
* **Automatic Hostname Detection & Isolated Device Provider Binding (#34)**:
  * Connected `getDeviceHostname()` to runtime `os.hostname()` detection with consistent normalization (`normalizeHostname`, trimming `.local` and trailing dots) without writing the detected hostname into synced `data.json`.
  * Removed global setting overwrites (`defaultProviderId`, `apiBaseUrl`, `apiKey`, `modelName`) from `setDeviceProviderBinding()` and the `이 기기에 적용` button handler in `settingsTab.ts` so OneDrive-synced vaults no longer mix up per-PC FreeLLMAPI keys.
  * Scoped `getCandidateKeys()` for 401 auto-probe to the current device's effective provider and matching legacy profile hostnames only.
  * Added a current device hostname/binding summary bar to the AI Provider dashboard and documented local-only hostname usage in `SECURITY.md` and `docs/02-ai-providers-setup.md`.

### Removed
* **Unused OG Image Tooling (#36)**:
  * Removed `scripts/generate_og_image.py` and its outputs (`docs/og-image.png`, `docs/og-image.jpg`). The social preview image was unreferenced anywhere in the repository, and the generator hardcoded an outdated version badge (`v1.1.2`) and Windows-only font paths.

---

## [1.2.3] - 2026-12-06

### Security & Release
* **Clipboard Write-Only Safety & Disclosure (#33)**:
  * Wrapped `navigator.clipboard.writeText()` in `EmilySidebarView` with explicit `try/catch` error handling while keeping it strictly write-only and triggered solely by clicking the `Copy` (`복사 ⎘`) button.
  * Documented the write-only clipboard policy and `1.2.x` support in `SECURITY.md`.
* **CI-Only Artifact Attestation Release Flow (#33)**:
  * Standardized tag-push-only releases in `AGENTS.md` so `.github/workflows/release.yml` generates cryptographic build provenance attestations (`actions/attest-build-provenance@v2`) before publishing release assets (`main.js`, `manifest.json`, `styles.css`).

---

## [1.2.2] - 2026-12-06

### Fixed & Improved
* **Translation + `Strip timestamps` ON Integration & Local Proofreading Optimization (#30)**:
  * Integrated `MarkdownFormatter.cleanScriptTimestamps()` preprocessing into `TranslationEngine.runTranslation()` when `options.removeTimestamps` is `true`, ensuring re-translating or translating timestamped notes with `Strip timestamps` ON removes transcript timestamps and reflows fragmented lines into coherent paragraphs.
  * Made the `Transcript` timestamp-preservation instruction in `PromptBuilder.buildTranslationPrompt()` conditional on `!options.removeTimestamps`.
  * Optimized `ProofreadingEngine.runProofreading()` so standalone `Strip timestamps` runs locally via `cleanScriptTimestamps()` without an LLM call, and delegated timestamp cleaning exclusively to `cleanScriptTimestamps()` when combined with other proofreading options.

---

## [1.2.1] - 2026-12-05

### Fixed
* **Simplified `Open file ↗` Result Action Button (#28)**:
  * Shortened the result action button from `파일 열기: {file} ↗` (`Open file: {file} ↗`) to `파일 열기 ↗` (`Open file ↗`) matching `대조 검토 ↗` and `복사 ⎘`, preventing horizontal overflow/scrollbar in the sidebar while keeping the full output filename in the button's `title` tooltip.
* **Flexible Whitespace Matching for Bold Timestamp Delimiters (#27)**:
  * Updated `MarkdownFormatter.preserveTimestampLineBreaks()` to match optional whitespace (`\s*`) between timestamp cores (`**0:26**`, `0:26`, `[00:26]`) and delimiters (`·`, `:`, `-`), ensuring line-break restoration succeeds even after `fixEastAsianBoldSpacing()` strips spaces before `·`.
* **Reading View Paragraph Separation for Preserved Timestamps (#26)**:
  * Enhanced `TranslationEngine.restoreTimestampTokenNewlines()` and `MarkdownFormatter.preserveTimestampLineBreaks()` to guarantee `

` before non-bullet line-start timestamps (and `
` before bulleted timestamps) when `Strip timestamps` is OFF, preventing Obsidian Reading View from collapsing single-newline transcript lines into a single paragraph.
* **Floating Navigator Bottom Clearance (#25)**:
  * Increased `.emily-sidebar-navigator` `bottom` offset from `16px` to `48px` in `styles.css` so the floating navigation buttons no longer overlap Obsidian's bottom status bar.
* **Deterministic Line-Break Preservation When `Strip timestamps` Is OFF (#24)**:
  * Fixed `splitIntoSmartChunks` collapsing multi-line transcript paragraphs into spaces when splitting chunks over `maxChunkLength`, preserving original `
` line breaks.
  * Added deterministic line-break restoration before `__EMILY_TIMESTAMP_N__` placeholders and `MarkdownFormatter.preserveTimestampLineBreaks()` post-processing so timestamps originally at line starts are never merged into preceding sentences when `Strip timestamps` is OFF.

### Removed
* **Sidebar Task Queue Stream UI & Background Queue Logic (#22)**:
  * Removed the inline task queue stream (`● RUNNING` / `◌ QUEUED` rows, `.emily-task-queue-stream`, `.emily-queue-*` styles) and background `QueuedTask` / `taskQueue` / `queueTimerInterval` logic from `EmilySidebarView`, keeping single-flight execution and the unified `실행 중 X.Xs ✕` cancel badge intact.

### Changed
* **Sidebar Section Order & Streamlined Action Area (#21)**:
  * Placed the **Translation** menu section above the **Proofreading** menu section in the right sidebar so translation options can be selected first.
  * Removed the free-form custom instruction textarea (`promptPlaceholder`) and its character counter from the sidebar action area for a cleaner, option-focused workflow.
* **Unified Running Badge Cancel Button (#21)**:
  * Removed the standalone gray cancel button next to the running status pill badge and integrated a compact `✕` cancel button directly inside the end of the `실행 중 X.Xs` pill badge.
* **Concise Thought Stream Step Labels (#23)**:
  * Simplified step 1 language detection description (`detectDoneDesc`) to display just the language name word (`{lang}`) instead of `문서 언어: {lang} 감지 완료`.
  * Removed duplicate `({current}/{total})` chunk counter from step 2 description (`runningChunkDesc`), keeping `[current/total]` cleanly in the step title.
* **Timestamp-Preserving Literal Translation Mode (#21)**:
  * When the Proofreading `Strip timestamps` (`타임스탬프 삭제`) toggle is OFF and a note contains timestamps, translation now preserves original line breaks without reflowing/merging lines and prioritizes literal 1:1 line-by-line translation.
* **FreeLLMAPI Technical Guide & Documentation Synchronization**:
  * Updated `docs/freellmapi-technical-guide.md`, `README.md`, `docs/README.md`, `docs/01-quick-start.md`, `docs/02-ai-providers-setup.md`, `docs/07-troubleshooting.md`, `llms.txt`, and `docs/llms.txt` to match the latest `tashfeenahmed/freellmapi` release (87 free providers, 736 model families, 1,313 endpoints, ~10.1B tokens/month, 7 routing strategies + `fusion`, `/v1/messages` / `/v1beta` / `/mcp` surfaces, Ed25519 signed catalog sync, default port `3001`, `freellmapi-...` unified key, `server/dist/index.js`, and `server/data/freeapi.db`).

---

## [1.2.0] - 2026-11-21

### Added
* **Antigravity-Style Borderless Stream UI & Thought Stream (#15, #16)**:
  * Overhauled the heavy card and boxed container architecture into a minimalist, borderless typography stream.
  * Added real-time Thought Stream with 1.5px vertical guide line during inference (`parse` ➔ `mask` ➔ `infer` ➔ `restore`), automatically collapsing into a single line summary (`Thought for X.Xs ›`) upon completion with interactive toggle expansion.
  * Converted legacy `.emily-session-card` into direct typography canvas with high-contrast text and zero border clutter.
* **Inline Task Queue Stream (FIFO) (#13, #14)**:
  * Implemented background FIFO task queue manager supporting multi-hotkey continuous triggering without loss.
  * Added high-density inline stream indicators (`● RUNNING`, `◌ QUEUED`) with individual task dismissal (`✕`) and active task cancellation (`Cancel`).
* **Minimalist Target Document Indicator (#12)**:
  * Replaced bulky target document status boxes with an inline bullet (`•`) and active file name.
  * Added real-time character count badge for selected text ranges (`(선택 영역 (N자))`).
  * Added locked target indicator (`(작업 대상 고정)`) during active pipeline execution.
* **Action-Driven 4-Stage Session Result View (#17)**:
  * Unified session header dividers (`──────── 작업 세션 #N · ● 번역 완료 (시간) ∨ ────────`).
  * Added target file focus navigation links (`• 파일명.md`).
  * Restructured result actions to direct inline buttons (`대조 검토 ↗`, `복사 ⎘`, `파일 열기 ↗`), removing redundant full markdown text previews.
  * Added separated active form divider (`──────── 다음 작업 지시 (Next Task) ────────`).
* **Comprehensive Integration Test Suite Expansion (TC-76 ~ TC-81)**:
  * Added automated tests for task queue FIFO management, target document indicator auto-hide, inline queue stream, thought stream auto-collapse, typography result view, and 4-stage action layout.

### Fixed
* **Obsidian Community Plugin Audit Compliance (#19)**:
  * Completely eliminated direct style assignments (`element.style.display = '...'`) in favor of Obsidian idiomatic `.is-hidden` CSS classes, passing `obsidianmd/no-static-styles-assignment` with 0 errors.
  * Removed all 3 occurrences of `!important` in `styles.css` (`.emily-target-file-indicator.is-hidden`, `.emily-task-queue-stream.is-hidden`, `.emily-timeline-steps.is-collapsed`) by leveraging natural selector specificity.
  * Cleaned duplicate CSS properties (`padding: 2px 0` duplicate in `.emily-session-empty-notice`).

---

## [1.1.2] - 2026-10-25

### Added
* **Obsidian Native Hotkey & Context Menu Integration**:
  * Implemented `emily-quick-translate-selection-append` using Obsidian's official `addCommand` (customizable in Hotkeys settings, leaving default unassigned to prevent key conflicts per review guidelines).
  * Registered editor context menu (`editor-menu`) item for quick selection translation.
  * Added live inline status block (`> ⏳ [Assistant Emily] 번역 진행 중...`) directly beneath the selected editor text during background translation.
* **Synchronized Live Pipeline & User Cancellation**:
  * Connected quick translation directly to `EmilySidebarView`, rendering a live streaming status box, 3-step progress timeline, and millisecond elapsed timer.
  * Added live `❌ 작업 취소` (Cancel) button powered by `AbortController.signal`, enabling instant cancellation of in-flight LLM requests.
  * Implemented deterministic rollback of the editor inline placeholder upon cancellation, restoring the document to its original state without residue.
* **Live In-Place Document Replacement in Translation Diff Modal**:
  * Directly synchronizes edits saved in `TranslationDiffModal` into the active Markdown editor view buffer and vault file.
  * Dynamically updates the primary modal action button according to preservation strategy (`문서에 수정 내용 저장` for append, `문서에 수정 내용 덮어쓰기` for overwrite).
  * Automatically synchronizes modal edits with sidebar session cards (`RollingSessionData`) and plugin session cache.
* **YouTube Transcript Chapter Sub-titles (H3) & Reflow**:
  * Segments YouTube video transcripts into H3 sub-headings based on chapter boundaries while cleaning timestamps and reflowing subtitle sentences into cohesive paragraphs.
* **Comprehensive Test Suite Expansion (TC-69 ~ TC-75)**:
  * Expanded automated test suite from 68 to 75 comprehensive tests covering STT disambiguation, hotkey safety, live diff replacement, and pipeline cancellation.

### Fixed
* **Security & Platform Compliance (Rogue Keydown Hook Removal)**:
  * Completely eliminated global DOM `keydown` listener, removing security violation risk and fully complying with Obsidian Community Plugin developer guidelines.
* **STT Number Concatenation Disambiguation**:
  * Added pre-processing disambiguation and auto-healing regex to prevent spoken numbers without punctuation from merging (e.g. `101 13 lessons` ➔ `101: 13 lessons` instead of `10113 lessons`).
* **UI/UX Visual Noise & Tooltip Collisions**:
  * Eliminated excessive information icons across sidebar categories and buttons to achieve a clean, distraction-free minimalist interface.
  * Resolved duplicate `alt`/`title` and tooltip hover collisions on action buttons.

### Changed
* **Homepage Reset**:
  * Replaced GitHub Pages landing page (`docs/index.html`) with a blank page pending project roadmap review.

---

## [1.1.1] - 2026-10-25

### Fixed
* **Community Plugin Review Compliance**:
  * Removed unnecessary escape character `\)` in regex character class (`[^)
]+`) in `MarkdownFormatter.extractVideoEmbeds`.
  * Completely eliminated all 8 occurrences of `!important` in `styles.css` using mutually exclusive specificity selectors.
  * Overhauled `README.md` into comprehensive, professional English to comply with the Obsidian Community Plugin Directory English text requirements.

---

## [1.1.0] - 2026-10-24

### Added
* **TOC Chapter Timestamp Masking Lock (`TOCTIME`)**:
  * Implemented `__EMILY_TOCTIME_n__` immutable token masking in `MarkdownMasker` for table of contents chapter timestamps (e.g. `0:00 Intro`, `1:57 BEGINNER`, `25:17 Summary`).
  * Enforces bullet-list (`- `) item preservation, preventing LLMs from stripping times or collapsing chapter tables into a single line.
* **Intelligent Video Clipping Note Section Partitioning (`MarkdownFormatter`)**:
  * Segmented video clipping documents into Pre-Transcript Meta (title, video embed, timestamps, `Connect:`, `About`) and `## Transcript` body.
  * Preserves metadata and contact lines with 100% original line breaks.
  * Automatically detects general web clippings and news articles without subtitle timestamps, bypassing timestamp pre-processing to keep paragraphs intact.
* **Deterministic Video Embed Post-Restoration (`ensureVideoEmbedsPreserved`)**:
  * Deterministically extracts video embeds (`![](https://www.youtube.com/...)`, `<iframe...>`, player URLs) before translation and re-injects them into the translated document if the LLM drops them.
* **Korean Ratio & Untranslated English Block Interception**:
  * Validates translated chunks for untranslated English text (blocks >200 chars with >75% Latin characters) and executes self-healing retries.
* **Chinese Cross-Lingual Leakage Sanitization**:
  * Intercepts and transliterates leaked Chinese simplified tokens (e.g. `我们所拥有的` ➔ `우리가 가진 것`) caused by latent space cross-lingual leakage in multilingual LLMs.
* **Responsive Live Status Header UI/UX (Narrow Sidebar Compact Mode)**:
  * Automatically converts the live pipeline cancel button into a compact 22px icon-only button in narrow sidebars (<380px) to prevent layout overflows.
* **Obsidian Flavored Markdown (OFM) Self-Healing Normalizer (`normalizeObsidianMarkdown`)**:
  * Automatically ensures newline padding before and after headings (`#`–`######`).
  * Restores missing `>` quote prefixes in Obsidian callouts.
  * Transpiles leaked HTML tags (`<br>`, `<b>`, `<strong>`, `<i>`, `<em>`, `<mark>`) into native Markdown and Obsidian highlights (`==...==`).
* **Test Suite Expansion (TC-59 ~ TC-68)**:
  * Expanded automated integration test suite to 68 test cases covering OFM masking, video embed restoration, TOC protection, and responsive UI with 100% PASS rate.

### Changed
* **Graceful Translation Resilience & Fatal Error Elimination**:
  * Eliminated fatal error interrupts when using lightweight/free models (`dots-3-note-preview:free`, auto proxies), ensuring translations complete and output files are generated even if an individual chunk requires sanitization.
* **Smart Chunking Threshold Optimization**:
  * Optimized chunk size threshold from 2,500 to 1,800 characters to prevent token context truncation on small or free models.
* **Prompt Refinement & Echoing Prevention**:
  * Purged negative prompt examples that previously triggered prompt echoing/monologues in small LLMs, replacing them with direct positive translation directives.
* **Error Retry Button Visual Lockout**:
  * Immediately disables the retry button upon click, updates its label to `⏳ 재시작 진행 중...`, and displays a restart badge on the error header.
* **Default Translation Scope Optimization**:
  * Set "Full Document Translation (`all`)" as the default scope upon plugin initialization.

---

## [1.0.1] - 2026-10-18

### Added
* Selection-Scoped Proofreading (`replaceRange`) with real-time sidebar character count badge.
* Interactive Diff Review Modal using Needleman-Wunsch algorithm with checkbox approval.
* Code block comment-only translation toggle.
* Telemetry & detailed LLM resource usage collapsible badge in sidebar.

### Changed
* Refactored settings tab into 4 distinct sub-tabs (AI Providers, Translation, Proofreading & Formatting, General & UI).
* Added device-profile endpoint isolation for OneDrive/cloud vault synchronization.

---

## [1.0.0] - 2026-09-14

### Added
* Initial public release of Assistant Emily for Obsidian.
* Syntax Masking Pipeline for WikiLinks (`[[...]]`), Tags (`#tag`), LaTeX math (`$...$`), Callouts (`> [!NOTE]`), and Code Blocks.
* 3-tier translation scope: Full Document, Selection, and Paragraph Bilingual (1:1 Parallel Alignment).
* Tone (Academic, Polite, Friendly) and Style (Literal, Balanced, Free Natural) rewriting engine.
* Multi-provider OpenAI-compatible proxy and local LLM client support.
