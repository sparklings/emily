import { App, TFile, WorkspaceLeaf } from 'obsidian';
import { EmilySidebarView } from '../../src/views/sidebarView';
import { TranslationJobQueue } from '../../src/core/translationJobQueue';
import { TranslationOptions } from '../../src/types/translation';

/*───────────────────────────────────────────────────────────────────────────
  Minimal fake DOM element (no real DOM in node).
  Supports only the Obsidian element API used by renderQueueStatus().
───────────────────────────────────────────────────────────────────────────*/
class FakeElement {
  children: FakeElement[] = [];
  cls: string;
  text: string;
  title = '';
  onclick: ((e?: unknown) => void) | null = null;

  constructor(cls = '', text = '') {
    this.cls = cls;
    this.text = text;
  }

  createDiv(opts?: { cls?: string }): FakeElement {
    const el = new FakeElement(opts?.cls ?? '', '');
    this.children.push(el);
    return el;
  }

  createSpan(opts?: { text?: string; cls?: string }): FakeElement {
    const el = new FakeElement(opts?.cls ?? '', opts?.text ?? '');
    this.children.push(el);
    return el;
  }

  createEl(tag: string, opts?: { text?: string; cls?: string }): FakeElement {
    const el = new FakeElement(opts?.cls ?? '', opts?.text ?? '');
    el.children = [];
    (el as unknown as { tag: string }).tag = tag;
    this.children.push(el);
    return el;
  }

  empty(): void {
    this.children = [];
  }

  addEventListener(): void {
    /* no-op */
  }

  querySelector(selector: string): FakeElement | null {
    return this.findFirst(selector.replace(/^\./, ''));
  }

  findFirst(cls: string): FakeElement | null {
    for (const child of this.children) {
      if (child.cls?.split(/\s+/).includes(cls)) return child;
      const found = child.findFirst(cls);
      if (found) return found;
    }
    return null;
  }

  allText(): string {
    return [this.text, ...this.children.map((c) => c.allText())].filter(Boolean).join(' ');
  }
}

const mockOptions: TranslationOptions = {
  targetLanguage: 'ko',
} as TranslationOptions;

function createView(queue?: TranslationJobQueue): { view: EmilySidebarView; root: FakeElement; queue: TranslationJobQueue } {
  const root = new FakeElement();
  const plugin = {
    settings: { language: 'en' },
    app: new App(),
    getSessionHistory: () => [],
  } as unknown as never; // minimal plugin surface used by the constructor

  const view = new EmilySidebarView(new WorkspaceLeaf(), plugin);
  const q = queue ?? new TranslationJobQueue(new App());
  (view as unknown as { contentScrollEl: unknown }).contentScrollEl = root;
  (view as unknown as { queue: TranslationJobQueue }).queue = q;
  return { view, root, queue: q };
}

describe('EmilySidebarView.renderQueueStatus', () => {
  test('renders no queue container when queue has no jobs', () => {
    const { view, root } = createView();
    view.renderQueueStatus();
    expect(root.findFirst('emily-queue-status-container')).toBeNull();
    expect(root.allText()).not.toContain('No translation jobs in queue');
  });

  test('renders pending job with chunk progress and cancel button', () => {
    const { view, root, queue } = createView();
    const file = new TFile('docs/pending.md');
    queue.addJob(file, mockOptions);
    const job = queue.getAllJobs()[0];
    job.chunks = ['a', 'b', 'c'];
    job.currentChunkIndex = 1;

    view.renderQueueStatus();

    expect(root.allText()).toContain('pending.md');
    expect(root.allText()).toContain('Chunks: 2/3');
    const cancelBtn = root.findFirst('emily-queue-cancel-btn');
    expect(cancelBtn).not.toBeNull();
  });

  test('cancel button removes the job from the queue and re-renders', () => {
    const { view, root, queue } = createView();
    const file = new TFile('docs/cancel-me.md');
    queue.addJob(file, mockOptions);

    view.renderQueueStatus();
    const cancelBtn = root.findFirst('emily-queue-cancel-btn');
    expect(cancelBtn).not.toBeNull();
    (cancelBtn as FakeElement).onclick?.({ stopPropagation() {} });

    expect(queue.getAllJobs()).toHaveLength(0);
  });

  test('renders failed job with retry button; retry resets it to pending', () => {
    const { view, root, queue } = createView();
    const file = new TFile('docs/failed.md');
    queue.addJob(file, mockOptions);
    queue.updateJobStatus(file, 'failed');

    view.renderQueueStatus();

    const retryBtn = root.findFirst('emily-queue-retry-btn');
    expect(retryBtn).not.toBeNull();
    expect(root.allText()).toContain('Failed');

    (retryBtn as FakeElement).onclick?.({ stopPropagation() {} });
    expect(queue.getJobStatus(file)).toBe('pending');
  });

  test('renders processing job with chunk progress and retry button', () => {
    const { view, root, queue } = createView();
    const file = new TFile('docs/processing.md');
    queue.addJob(file, mockOptions);
    queue.updateJobStatus(file, 'processing');
    const job = queue.getAllJobs()[0];
    job.chunks = ['a', 'b'];
    job.currentChunkIndex = 0;

    view.renderQueueStatus();

    expect(root.allText()).toContain('Processing');
    expect(root.allText()).toContain('Chunk 1/2');
    expect(root.findFirst('emily-queue-retry-btn')).not.toBeNull();
  });

  test('renders completed job without action buttons', () => {
    const { view, root, queue } = createView();
    const file = new TFile('docs/done.md');
    queue.addJob(file, mockOptions);
    queue.updateJobStatus(file, 'completed');
    const job = queue.getAllJobs()[0];
    job.chunks = ['a', 'b'];
    job.currentChunkIndex = 2;

    view.renderQueueStatus();

    expect(root.allText()).toContain('Completed');
    expect(root.allText()).toContain('Chunks: 2/2');
    expect(root.findFirst('emily-queue-cancel-btn')).toBeNull();
    expect(root.findFirst('emily-queue-retry-btn')).toBeNull();
  });

  test('re-render replaces previous content instead of duplicating', () => {
    const { view, root, queue } = createView();
    const file = new TFile('docs/once.md');
    queue.addJob(file, mockOptions);

    view.renderQueueStatus();
    view.renderQueueStatus();

    expect(root.findFirst('emily-queue-status-container')).not.toBeNull();
    const names = root.allText().split(' ').filter((s) => s === 'once.md');
    expect(names).toHaveLength(1);
  });
});

describe('TranslationJobQueue.removeJob', () => {
  test('removes the job for a file', () => {
    const queue = new TranslationJobQueue(new App());
    const file = new TFile('a.md');
    queue.addJob(file, mockOptions);
    expect(queue.getAllJobs()).toHaveLength(1);

    queue.removeJob(file);

    expect(queue.getAllJobs()).toHaveLength(0);
  });

  test('is a no-op for unknown files', () => {
    const queue = new TranslationJobQueue(new App());
    const file = new TFile('a.md');
    queue.addJob(file, mockOptions);

    queue.removeJob(new TFile('unknown.md'));

    expect(queue.getAllJobs()).toHaveLength(1);
    expect(queue.getPendingJobs()).toHaveLength(1);
  });
});
