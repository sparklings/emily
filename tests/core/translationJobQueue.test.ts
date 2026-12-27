import { App } from 'obsidian';
import { TranslationJobQueue } from '../../src/core/translationJobQueue';
import { TFile } from 'obsidian';
import { TranslationOptions } from '../../src/types/translation';

// Mock App
const mockApp = new App();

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

describe('TranslationJobQueue', () => {
  let queue: TranslationJobQueue;
  let mockFile: MockTFile;

  beforeEach(() => {
    queue = new TranslationJobQueue(mockApp);
    mockFile = new MockTFile('test-file.md');
  });

  test('should add a job to the queue', () => {
    queue.addJob(mockFile, mockOptions);
    const pendingJobs = queue.getPendingJobs();
    expect(pendingJobs.length).toBe(1);
    expect(pendingJobs[0].file.path).toBe('test-file.md');
    expect(pendingJobs[0].status).toBe('pending');
  });

  test('should return pending jobs', () => {
    queue.addJob(mockFile, mockOptions);
    const pendingJobs = queue.getPendingJobs();
    expect(pendingJobs.length).toBe(1);
    expect(pendingJobs[0].status).toBe('pending');
  });

  test('should process the next job and change its status to processing', () => {
    queue.addJob(mockFile, mockOptions);
    const job = queue.processNextJob();
    expect(job).not.toBeNull();
    expect(job?.status).toBe('processing');
  });

  test('should return null if no jobs are in the queue', () => {
    const job = queue.processNextJob();
    expect(job).toBeNull();
  });

  test('should return the status of a job', () => {
    queue.addJob(mockFile, mockOptions);
    const job = queue.processNextJob();
    expect(job?.status).toBe('processing');
    expect(queue.getJobStatus(mockFile)).toBe('processing');
  });
});