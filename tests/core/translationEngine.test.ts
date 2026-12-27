import { App, TFile } from 'obsidian';
import { LLMProxyClient } from '../../src/api/llmClient';
import { TranslationEngine } from '../../src/core/translationEngine';
import { TranslationJob } from '../../src/core/translationJobQueue';
import { TranslationOptions } from '../../src/types/translation';

// Mock App
const mockApp = new App();

// Mock LLMProxyClient (체크포인트 저장/로드 테스트에는 LLM 호출이 없음)
const mockClient = {} as LLMProxyClient;

// Mock TFile
class MockTFile extends TFile {
  constructor(path: string) {
    super(path);
  }
}

// Mock TranslationOptions
const mockOptions: TranslationOptions = {
  targetLanguage: 'ko',
};

function createMockJob(path: string): TranslationJob {
  return {
    file: new MockTFile(path),
    options: mockOptions,
    chunks: [],
    currentChunkIndex: 0,
    status: 'processing',
    lastChunkResult: null,
  };
}

/*───────────────────────────────────────────────────────────────────────────
  Task 4: runTranslation – queue integration & chunk checkpointing tests
───────────────────────────────────────────────────────────────────────────*/

// Node 환경에서는 window.setTimeout을 위한 가상 window 객체 제공
(globalThis as unknown as { window: { setTimeout: typeof setTimeout } }).window = {
  setTimeout: (callback: (...args: unknown[]) => void, ms?: number) => setTimeout(callback, ms)
};

// 간단한 가짜 LLM 클라이언트
function createMockClient(failOnCallIndex?: number): LLMProxyClient {
  const calls: Array<{ system: string; user: string }> = [];
  const client = {
    async chatCompletion(messages: Array<{ role: string; content: string }>) {
      const callIndex = calls.length;
      calls.push({ system: messages[0].content, user: messages[1].content });
      if (failOnCallIndex !== undefined && callIndex === failOnCallIndex) {
        throw new Error('boom: non-transient LLM failure');
      }
      return {
        content: `이것은 ${callIndex}번째 청크의 한국어 번역입니다.`,
        finish_reason: 'stop',
        model: 'mock-model',
        totalTimeMs: 5,
        usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 }
      };
    }
  };
  (client as unknown as { calls: MockChatCall[] }).calls = calls;
  return client as unknown as LLMProxyClient;
}

interface MockChatCall {
  system: string;
  user: string;
}

function getMockCalls(client: LLMProxyClient): MockChatCall[] {
  return (client as unknown as { calls: MockChatCall[] }).calls;
}

function buildMultiChunkMarkdown(): string {
  const paragraph = (label: string, length: number) =>
    `${label} This is a plain English paragraph used to exercise smart chunking. ${'x'.repeat(length)}`;
  return [
    paragraph('ONE', 800),
    paragraph('TWO', 1100),
    paragraph('THREE', 800)
  ].join('\n\n');
}

/**
 * mockVaultApp: applyPreservationStrategy(preservation='new_file')가 필요로 하는
 * app.vault.read/modify/create/getAbstractFileByPath 인터페이스를 제공합니다.
 */
const mockVaultApp = {
  vault: {
    read: async () => '',
    modify: async () => {},
    create: async (_path: string, _data: string) => ({ path: _path }),
    getAbstractFileByPath: () => null
  }
} as unknown as App;

/**
 * TranslationEngine 인스턴스 생성 헬퍼
 */
function createEngine(client: LLMProxyClient): TranslationEngine {
  return new TranslationEngine(client, mockVaultApp, 'ko');
}

describe('TranslationEngine runTranslation queue & checkpointing', () => {
  test('fetches the next queued job, translates all chunks and marks the job completed', async () => {
    const client = createMockClient();
    const engine = createEngine(client);
    const file = new MockTFile('queued-run.md');
    const options: TranslationOptions = {
      targetLanguage: '한국어',
      sourceLanguage: '언어 감지',
      scope: 'all',
      preservation: 'new_file'
    };

    engine.addJobToQueue(file, options);

    const markdown = buildMultiChunkMarkdown();
    const expectedChunks = engine.splitIntoSmartChunks(markdown, 1800).length;

    const response = await engine.runTranslation(file, markdown, options);

    // 번역 결과가 있고,
    expect(response.result.translatedMarkdown.length).toBeGreaterThan(0);
    // LLM 호출 횟수가 예상된 청크 수와 일치하고,
    const calls = getMockCalls(client);
    expect(calls.length).toBe(expectedChunks);
    // 작업이 completed 상태로 마무리되었습니다(엔진 내부 큐 상태 확인).
    // currentJob이 null인 것은 번역 후 정리 됐음을 의미합니다.
    expect(engine.processNextJob()).toBeNull();
  });

  test('runs standalone by auto-registering a job when the queue has none for the file', async () => {
    const client = createMockClient();
    const engine = createEngine(client);
    const file = new MockTFile('standalone-run.md');
    // job를 사전에 등록하지 않은 채 runTranslation을 호출합니다.
    // Tasks 1-3 패턴과 호환되도록 큐가 없는 경우 자동으로 job을 등록합니다.
    const markdown = buildMultiChunkMarkdown();

    const response = await engine.runTranslation(file, markdown, {
      targetLanguage: '한국어',
      sourceLanguage: '언어 감지',
      scope: 'all',
      preservation: 'new_file'
    });

    expect(response.result.translatedMarkdown.length).toBeGreaterThan(0);
    expect(engine.processNextJob()).toBeNull();
  });

  test('loads cached chunk checkpoints and skips LLM calls for completed chunks', async () => {
    const client = createMockClient();
    const engine = createEngine(client);
    const file = new MockTFile('resume-from-checkpoint.md');
    engine.addJobToQueue(file, {
      targetLanguage: '한국어',
      sourceLanguage: '언어 감지',
      scope: 'all',
      preservation: 'new_file'
    });

    const job = engine.processNextJob();
    const markdown = buildMultiChunkMarkdown();
    const chunks = engine.splitIntoSmartChunks(markdown, 1800);

    // 2번 째 청크(인덱스 1)까지만 체크포인트 저장하고, 0번 청크는 실제 LLM 번역됨
    engine.saveChunkResult(job!, 0, '첫 번째 체크포인트 결과'); // 인덱스 0 저장

    // 첫 번째 청크 인덱스는 0이지만 processNextJob 직후에는 chunks가 아직 engine에 없음 →
    // runTranslation 내부에서 chunks 배열을 job에 sync할 것이므로 인덱스 1은 job.chunks[1]에 대응
    // 실제 검증을 위해 첫 번째 청크만 saveChunkResult 실행하고 runTranslation 호출
    // 그러면 engine 내부에서 job.chunks = chunks 를 하여 인덱스 매핑을 맞춥니다.
    // 두 번째 청크(인덱스 1)부터 LLM 호출 예정

    // runTranslation 실행: cached chunk(인덱스 0)를 제외하고 인덱스 1,2에 대해 LLM 호출됨
    const response = await engine.runTranslation(file, markdown, {
      targetLanguage: '한국어',
      sourceLanguage: '언어 감지',
      scope: 'all',
      preservation: 'new_file'
    });

    const calls = getMockCalls(client);
    // 총 3 chunk중 첫 번째는 cached → LLM 호출은 2회(인덱스 1, 2)
    expect(calls.length).toBe(2);
    expect(response.result.translatedMarkdown).toContain('첫 번째 체크포인트 결과');
  });

  test('saves each translated chunk result as it goes and resumes after failure', async () => {
    const client = createMockClient(1); // 2번째 LLM 호출 시 실패(비영속 에러)
    const engine = createEngine(client);
    const file = new MockTFile('resume-after-failure.md');
    engine.addJobToQueue(file, {
      targetLanguage: '한국어',
      sourceLanguage: '언어 감지',
      scope: 'all',
      preservation: 'new_file'
    });

    const job = engine.processNextJob()!;
    const markdown = buildMultiChunkMarkdown();

    // chunk 1(두 번째)에서 LLM이 실패하도록 설정됨: client가 callIndex 1일 때 에러 throw
    await expect(engine.runTranslation(file, markdown, {
      targetLanguage: '한국어',
      sourceLanguage: '언어 감지',
      scope: 'all',
      preservation: 'new_file'
    })).rejects.toThrow('boom: non-transient LLM failure');

    // 체크포인트: 첫 번째 청크 결과는 저장됨
    const saved0 = engine.loadChunkResult(job, 0);
    expect(saved0).not.toBeNull();
    expect(typeof saved0).toBe('string');
    // 두 번째 청크(인덱스 1)는 저장되지 않음 (LLM 에러로 인해 재시도조차 안 됨)
    const saved1 = engine.loadChunkResult(job, 1);
    expect(saved1).toBeNull();

    // job 상태가 failed로 전환되었습니다 (파일 경로 기준)
    // 재실행 시 저장된 체크포인트가 재사용됩니다.
    // 체크포인트 캐시는 엔진 인스턴스별 인메모리이므로 동일 엔진에서 재실행하되,
    // 이후 호출은 실패하지 않도록 클라이언트의 chatCompletion을 정상 응답으로 교체합니다.
    (client as unknown as { chatCompletion: unknown }).chatCompletion = createMockClient().chatCompletion;
    const reResponse = await engine.runTranslation(file, markdown, {
      targetLanguage: '한국어',
      sourceLanguage: '언어 감지',
      scope: 'all',
      preservation: 'new_file'
    });
    // 재실행에서 첫 번째 청크는 체크포인트에서 로드 → 신규 LLM 호출은 2회(인덱스 1,2)만 수행
    // (호출 카운트는 교체된 클라이언트 기준 0부터 시작하므로, 재실행 중 LLM 호출은 총 2회)
    // 결과물에 첫 번째 청크의 체크포인트 결과가 포함되어야 합니다
    expect(reResponse.result.translatedMarkdown).toContain(saved0!);
    // 재실행 후 작업이 completed로 정리됨: 큐에 pending 작업이 없어야 합니다
    expect(engine.processNextJob()).toBeNull();
  });
});

describe('TranslationEngine chunk checkpointing', () => {
  let engine: TranslationEngine;
  let job: TranslationJob;

  beforeEach(() => {
    engine = new TranslationEngine(mockClient, mockApp, 'ko');
    job = createMockJob('test-file.md');
  });

  test('should save a chunk result and load it back', () => {
    engine.saveChunkResult(job, 0, 'translated chunk');
    expect(engine.loadChunkResult(job, 0)).toBe('translated chunk');
  });

  test('should save chunk results per file path', () => {
    const otherJob = createMockJob('other-file.md');
    engine.saveChunkResult(job, 0, 'result for test-file');
    engine.saveChunkResult(otherJob, 0, 'result for other-file');

    expect(engine.loadChunkResult(job, 0)).toBe('result for test-file');
    expect(engine.loadChunkResult(otherJob, 0)).toBe('result for other-file');
  });

  test('should save chunk results per chunk index', () => {
    engine.saveChunkResult(job, 0, 'chunk 0 result');
    engine.saveChunkResult(job, 1, 'chunk 1 result');

    expect(engine.loadChunkResult(job, 0)).toBe('chunk 0 result');
    expect(engine.loadChunkResult(job, 1)).toBe('chunk 1 result');
  });

  test('should overwrite a chunk result when saved again for the same chunk', () => {
    engine.saveChunkResult(job, 0, 'stale result');
    engine.saveChunkResult(job, 0, 'fresh result');

    expect(engine.loadChunkResult(job, 0)).toBe('fresh result');
  });

  test('should return null when no result is saved for the chunk index', () => {
    expect(engine.loadChunkResult(job, 99)).toBeNull();
  });

  test('should return null when the job has no cached results at all', () => {
    const freshJob = createMockJob('never-translated.md');
    expect(engine.loadChunkResult(freshJob, 0)).toBeNull();
  });

  test('should support empty-string chunk results as valid checkpoints', () => {
    engine.saveChunkResult(job, 2, '');
    expect(engine.loadChunkResult(job, 2)).toBe('');
  });
});
