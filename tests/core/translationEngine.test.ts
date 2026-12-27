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
