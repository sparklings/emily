# Task 5 Brief: Add UI Integration for Queue Management

**Goal:**
Integrate queue management UI into the SidebarView to display and control queued translation jobs.

**Files:**
- Modify: `src/views/sidebarView.ts`
- (Optional) Create: `src/views/queueManager.ts` if modularization is needed

**Interfaces:**
- Consumes: `TranslationJobQueue`, `TranslationJob`, `TranslationEngine`
- Produces: UI elements for displaying pending/processing/completed jobs, chunk-level progress tracking, cancel/retry operations.

**Global Constraints (Verbatim from Plan):**
- Use existing Obsidian API and translation engine interfaces.
- Maintain thread safety for concurrent file operations.
- Ensure chunk-level checkpointing works for all file types.
- Preserve existing error handling and retry logic.

**Report file:** `docs/superpowers/plans/task-5-report.md`
