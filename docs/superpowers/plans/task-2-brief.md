# Task 2 Brief: Integrate TranslationJobQueue with TranslationEngine

**Goal:**
Integrate the `TranslationJobQueue` class into `TranslationEngine` to allow sequential processing of translation jobs.

**Files:**
- Modify: `src/core/translationEngine.ts`
- Test: `tests/core/translationEngine.test.ts`

**Interfaces:**
- Consumes: `TranslationJobQueue`
- Produces: `TranslationEngine` with methods:
  - `addJobToQueue(file: TFile, options: TranslationOptions)`
  - `processNextJob(signal?: AbortSignal)`

**Global Constraints (Verbatim from Plan):**
- Use existing Obsidian API and translation engine interfaces.
- Maintain thread safety for concurrent file operations.
- Ensure chunk-level checkpointing works for all file types.
- Preserve existing error handling and retry logic.
