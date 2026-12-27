import { TranslationJobQueue } from '../src/core/translationJobQueue.js';

// Mock App
class MockApp {}

// Mock TFile
class MockTFile {
  constructor(path) {
    this.path = path;
  }
}

// Mock TranslationOptions
const mockOptions = {
  targetLanguage: 'ko',
};

// Test TranslationJobQueue
const app = new MockApp();
const queue = new TranslationJobQueue(app);

// Create mock files
const file1 = new MockTFile('test-file-1.md');
const file2 = new MockTFile('test-file-2.md');

// Test adding jobs
queue.addJob(file1, mockOptions);
queue.addJob(file2, mockOptions);

// Test getting pending jobs
const pendingJobs = queue.getPendingJobs();
console.log('Pending Jobs:', pendingJobs.map(job => job.file.path));

// Test processing next job
const job = queue.processNextJob();
console.log('Processed Job:', job?.file.path);
console.log('Job Status:', job?.status);

// Test updating job status
queue.updateJobStatus(file1, 'completed');
console.log('Updated Job Status:', queue.getJobStatus(file1));

// Test clearing queue
queue.clear();
console.log('Queue Cleared:', queue.getPendingJobs().length === 0);
