# Task 3 Brief: Add Chunk Checkpointing Logic

**Goal:**
Implement chunk-level checkpointing in `TranslationEngine` to support recovery from translation failures (e.g., LLM network errors).

**Files:**
- Modify: `src/core/translationEngine.ts`
- Test: `tests/core/translationEngine.test.ts`

**Interfaces:**
- Consumes: `TranslationJobQueue`, `AbortSignal`
- Produces: `TranslationEngine` with methods:
  - `saveChunkResult(job: TranslationJob, chunkIndex: number, result: string)`
  - `loadChunkResult(job: TranslationJob, chunkIndex: number): string | null`

**Global Constraints (Verbatim from Plan):**
- Use existing Obsidian API and translation engine interfaces.
- Maintain thread safety for concurrent file operations.
- Ensure chunk-level checkpointing works for all file types.
- Preserve existing error handling and retry logic.

**Report file:** `docs/superpowers/plans/task-3-report.md`
