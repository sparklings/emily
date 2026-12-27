import { App, TFile } from 'obsidian';
import { TranslationOptions } from '../types/translation';

export interface TranslationJob {
  file: TFile;
  options: TranslationOptions;
  chunks: string[];
  currentChunkIndex: number;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  lastChunkResult: string | null;
}

export class TranslationJobQueue {
  private app: App;
  private jobs: Map<string, TranslationJob> = new Map();

  constructor(app: App) {
    this.app = app;
  }

  addJob(file: TFile, options: TranslationOptions): void {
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

  processNextJob(_signal?: AbortSignal): TranslationJob | null {
    const pendingJobs = Array.from(this.jobs.values()).filter(job => job.status === 'pending');
    if (pendingJobs.length === 0) return null;

    const job = pendingJobs[0];
    job.status = 'processing';
    return job;
  }

  getPendingJobs(): TranslationJob[] {
    return Array.from(this.jobs.values()).filter(job => job.status === 'pending');
  }

  getJobStatus(file: TFile): 'pending' | 'processing' | 'completed' | 'failed' {
    const job = this.jobs.get(file.path);
    return job ? job.status : 'pending';
  }

  getAllJobs(): TranslationJob[] {
    return Array.from(this.jobs.values());
  }

  updateJobStatus(file: TFile, status: 'pending' | 'processing' | 'completed' | 'failed'): void {
    const job = this.jobs.get(file.path);
    if (job) {
      job.status = status;
    }
  }

  /**
   * Remove (cancel) a job from the queue by file.
   * No-op when the file has no queued job.
   */
  removeJob(file: TFile): void {
    this.jobs.delete(file.path);
  }

  clear(): void {
    this.jobs.clear();
  }
}
