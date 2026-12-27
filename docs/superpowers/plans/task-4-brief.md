# Task 4 Brief: Modify runTranslation Method

**Goal:**
Modify `runTranslation` in `TranslationEngine` to:
1. Fetch the next job from the `TranslationJobQueue`.
2. Load cached chunk results using `loadChunkResult` before translation.
3. Save translated chunk results using `saveChunkResult` after translation.

**Files:**
- Modify: `src/core/translationEngine.ts`

**Interfaces:**
- Consumes: `TranslationJobQueue`, `TranslationJob`
- Produces: Updated `runTranslation` logic.

**Global Constraints (Verbatim from Plan):**
- Use existing Obsidian API and translation engine interfaces.
- Maintain thread safety for concurrent file operations.
- Ensure chunk-level checkpointing works for all file types.
- Preserve existing error handling and retry logic.

**Report file:** `docs/superpowers/plans/task-4-report.md`
