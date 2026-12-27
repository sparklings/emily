# Multi-file Translation Queue Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

## Overview

This plan implements a Multi-file TaskQueue system for translation tasks, enabling sequential processing of multiple files with chunk-level checkpointing to recover from failures (e.g., 502 errors).

## Goal

Implement a system that:
- Processes multiple files sequentially in FIFO order.
- Supports chunk-level checkpointing for recovery from failures.
- Tracks job status (pending, processing, completed, failed).

## Architecture

This plan introduces a `TranslationJobQueue` class that manages translation jobs per file, supports chunk-level checkpointing, and allows recovery from failures. The queue system integrates with the existing `TranslationEngine` to process jobs sequentially.

## Tech Stack

- Obsidian API (`TFile`, `App`)
- JavaScript/TypeScript
- GitHub Workflow for task execution
- Temporary storage for chunk caching

## Spec

- Reference: `src/core/translationEngine.ts` (existing chunking logic)
- Reference: `src/api/llmClient.ts` (LLM request handling)

## Global Constraints

- Use existing Obsidian API and translation engine interfaces.
- Maintain thread safety for concurrent file operations.
- Ensure chunk-level checkpointing works for all file types.
- Preserve existing error handling and retry logic.

## Review Focus

- File-level task queue management.
- Chunk-level checkpointing for recovery from failures.
- Concurrent file handling without race conditions.

---

### Task 1: Create `TranslationJobQueue` Class

**Files:**
- Create: `src/core/translationJobQueue.ts`

**Interfaces:**
- Consumes: `TFile`, `TranslationOptions`, `AbortSignal`
- Produces: `TranslationJobQueue` class with methods:
  - `addJob(file: TFile, options: TranslationOptions)`
  - `processNextJob(signal?: AbortSignal)`
  - `getPendingJobs(): TranslationJob[]`
  - `getJobStatus(file: TFile): 'pending' | 'processing' | 'completed' | 'failed'`

```typescript
interface TranslationJob {
  file: TFile;
  options: TranslationOptions;
  chunks: string[];
  currentChunkIndex: number;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  lastChunkResult: string | null;
}
```

- [ ] **Step 1: Write the failing test**
```typescript
def test('TranslationJobQueue should add and retrieve jobs', () => {
  const queue = new TranslationJobQueue(app);
  const file = new TFile('test.md');
  const options = { targetLanguage: 'ko' };
  queue.addJob(file, options);
  expect(queue.getPendingJobs()).toHaveLength(1);
});
```

- [ ] **Step 2: Run test to verify it fails**
Run: `npm test tests/core/translationJobQueue.test.ts::testAddJob`

- [ ] **Step 3: Implement `TranslationJobQueue` class**
```typescript
export class TranslationJobQueue {
  private jobs: Map<string, TranslationJob> = new Map();

  addJob(file: TFile, options: TranslationOptions) {
    const jobId = file.path;
    this.jobs.set(jobId, {
      file,
      options,
      chunks: [],
      currentChunkIndex: 0,
      status: 'pending',
      lastChunkResult: null,
    });
  }

  processNextJob(signal?: AbortSignal) {
    const pendingJobs = Array.from(this.jobs.values()).filter(job => job.status === 'pending');
    if (pendingJobs.length === 0) return null;

    const job = pendingJobs[0];
    job.status = 'processing';
    return job;
  }

  getPendingJobs() {
    return Array.from(this.jobs.values()).filter(job => job.status === 'pending');
  }

  getJobStatus(file: TFile) {
    const job = this.jobs.get(file.path);
    return job ? job.status : 'pending';
  }
}
```

- [ ] **Step 4: Run test to verify it passes**
Run: `npm test tests/core/translationJobQueue.test.ts::testAddJob`

- [ ] **Step 5: Commit**
```bash
git add src/core/translationJobQueue.ts tests/core/translationJobQueue.test.ts
git commit -m "add TranslationJobQueue class"
```

---

### Task 2: Integrate `TranslationJobQueue` with `TranslationEngine`

**Files:**
- Modify: `src/core/translationEngine.ts`
- Test: `tests/core/translationEngine.test.ts`

**Interfaces:**
- Consumes: `TranslationJobQueue`
- Produces: `TranslationEngine` with methods:
  - `addJobToQueue(file: TFile, options: TranslationOptions)`
  - `processNextJob(signal?: AbortSignal)`

```typescript
// Add to TranslationEngine class
private queue: TranslationJobQueue;
private currentJob: TranslationJob | null;

constructor(client: LLMProxyClient, app: App, displayLanguage?: string) {
  this.queue = new TranslationJobQueue(app);
  // ...
}
```

- [ ] **Step 1: Write the failing test**
```typescript
def test('TranslationEngine should queue and process jobs', () => {
  const engine = new TranslationEngine(client, app);
  const file = new TFile('test.md');
  const options = { targetLanguage: 'ko' };
  engine.addJobToQueue(file, options);
  expect(engine.queue.getPendingJobs()).toHaveLength(1);
});
```

- [ ] **Step 2: Run test to verify it fails**
Run: `npm test tests/core/translationEngine.test.ts::testQueueJob`

- [ ] **Step 3: Modify `TranslationEngine` to use `TranslationJobQueue`**
```typescript
// Add to TranslationEngine class
action addJobToQueue(file: TFile, options: TranslationOptions) {
  this.queue.addJob(file, options);
}

async action processNextJob(signal?: AbortSignal) {
  const job = this.queue.processNextJob(signal);
  if (!job) return null;

  this.currentJob = job;
  return job;
}
```

- [ ] **Step 4: Run test to verify it passes**
Run: `npm test tests/core/translationEngine.test.ts::testQueueJob`

- [ ] **Step 5: Commit**
```bash
git add src/core/translationEngine.ts tests/core/translationEngine.test.ts
git commit -m "integrate TranslationJobQueue with TranslationEngine"
```

---

### Task 3: Add Chunk Checkpointing Logic

**Files:**
- Modify: `src/core/translationEngine.ts`
- Test: `tests/core/translationEngine.test.ts`

**Interfaces:**
- Consumes: `TranslationJobQueue`, `AbortSignal`
- Produces: `TranslationEngine` with methods:
  - `saveChunkResult(job: TranslationJob, chunkIndex: number, result: string)`
  - `loadChunkResult(job: TranslationJob, chunkIndex: number): string | null`

```typescript
// Add to TranslationEngine class
private chunkCache: Map<string, Map<number, string>> = new Map();

saveChunkResult(job: TranslationJob, chunkIndex: number, result: string) {
  const cacheKey = job.file.path;
  if (!this.chunkCache.has(cacheKey)) {
    this.chunkCache.set(cacheKey, new Map());
  }
  this.chunkCache.get(cacheKey)!.set(chunkIndex, result);
}

loadChunkResult(job: TranslationJob, chunkIndex: number): string | null {
  const cacheKey = job.file.path;
  if (!this.chunkCache.has(cacheKey)) return null;
  const chunkMap = this.chunkCache.get(cacheKey)!;
  return chunkMap.get(chunkIndex) || null;
}
```

- [ ] **Step 1: Write the failing test**
```typescript
def test('TranslationEngine should save and load chunk results', () => {
  const engine = new TranslationEngine(client, app);
  const file = new TFile('test.md');
  const job = {
    file,
    options: { targetLanguage: 'ko' },
    chunks: [],
    currentChunkIndex: 0,
    status: 'pending',
    lastChunkResult: null
  };
  engine.saveChunkResult(job, 0, 'translated chunk');
  expect(engine.loadChunkResult(job, 0)).toBe('translated chunk');
});
```

- [ ] **Step 4: Run test to verify it passes**
Run: `npm test tests/core/translationEngine.test.ts::testChunkCache`

- [ ] **Step 5: Commit**
```bash
git add src/core/translationEngine.ts tests/core/translationEngine.test.ts
git commit -m "add chunk checkpointing logic"
```

---

### Task 4: Modify `runTranslation` Method to Use Queue and Checkpointing

**Files:**
- Modify: `src/core/translationEngine.ts`

**Interfaces:**
- Consumes: `TranslationJobQueue`, `AbortSignal`
- Produces: `TranslationEngine` with logic to:
  - Process jobs sequentially from the queue.
  - Use checkpointing to resume from where it left off.

```typescript
// Modify runTranslation method
async runTranslation(
  activeFile: TFile,
  markdownContent: string,
  options: TranslationOptions,
  customInstruction?: string,
  onProgress?: (current: number, total: number) => void,
  signal?: AbortSignal
) {
  const job = this.processNextJob(signal);
  if (!job) {
    throw new Error('No jobs in queue');
  }

  // Load previous results from cache
  const cachedResults = this.loadChunkResults(job);
  const processedChunks = cachedResults || [];

  // Process remaining chunks
  const chunks = this.splitIntoSmartChunks(markdownContent, this.CHUNK_SIZE_THRESHOLD);
  const totalChunks = chunks.length;
  let accumulatedTranslatedMarkdown = '';

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const chunkIndex = i + processedChunks.length;

    if (chunkIndex >= processedChunks.length) {
      const { restoredChunk, isValidTranslation } = await this.translateChunkWithTruncationRecovery(
        chunk,
        options,
        customInstruction,
        signal,
        stats,
        0
      );

      if (isValidTranslation) {
        accumulatedTranslatedMarkdown += (accumulatedTranslatedMarkdown ? '\n\n' : '') + restoredChunk.trim();
        this.saveChunkResult(job, chunkIndex, restoredChunk);
      }
    }
  }
}
```

- [ ] **Step 4: Run test to verify integration with queue and checkpointing**
Run: `npm test tests/core/translationEngine.test.ts::testQueueAndCheckpoint`

- [ ] **Step 5: Commit**
```bash
git add src/core/translationEngine.ts tests/core/translationEngine.test.ts
git commit -m "modify runTranslation to use queue and checkpointing"
```

---

### Task 5: Add UI Integration for Queue Management

**Files:**
- Modify: `src/views/sidebarView.ts` (for queue UI)
- Test: `tests/views/sidebarView.test.ts`

**Interfaces:**
- Consumes: `TranslationJobQueue`
- Produces: UI elements for:
  - Queue status display (pending/processing/completed)
  - Chunk-level progress tracking
  - File-level job management (cancel, retry)

```typescript
// Add to sidebarView.ts
private queue: TranslationJobQueue;

constructor(app: App) {
  this.queue = new TranslationJobQueue(app);
  // ...
}

renderQueueStatus() {
  const pendingJobs = this.queue.getPendingJobs();
  if (pendingJobs.length === 0) {
    this.render('No jobs in queue');
  } else {
    pendingJobs.forEach(job => {
      this.render(`Job ${job.file.path}: ${job.status}`);
      if (job.status === 'pending') {
        this.render(`  Chunk ${job.currentChunkIndex + 1}/${job.chunks.length}`);
      }
    });
  }
}
```

- [ ] **Step 1: Write the failing test**
```typescript
def test('SidebarView should render queue status', () => {
  const view = new SidebarView(app);
  view.renderQueueStatus();
  expect(view.queueStatus).toContain('No jobs in queue');
});
```

- [ ] **Step 2: Run test to verify it fails**
Run: `npm test tests/views/sidebarView.test.ts::testQueueStatus`

- [ ] **Step 3: Implement UI integration**
```typescript
// Add to sidebarView.ts
renderQueueStatus() {
  const pendingJobs = this.queue.getPendingJobs();
  if (pendingJobs.length === 0) {
    this.render('No jobs in queue');
  } else {
    pendingJobs.forEach(job => {
      this.render(`Job ${job.file.path}: ${job.status}`);
      if (job.status === 'pending') {
        this.render(`  Chunk ${job.currentChunkIndex + 1}/${job.chunks.length}`);
      }
    });
  }
}
```

- [ ] **Step 4: Run test to verify it passes**
Run: `npm test tests/views/sidebarView.test.ts::testQueueStatus`

- [ ] **Step 5: Commit**
```bash
git add src/views/sidebarView.ts tests/views/sidebarView.test.ts
git commit -m "add queue UI integration"
```