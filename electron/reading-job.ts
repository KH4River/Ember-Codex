import { basename } from 'node:path';

import type { ReadingState } from '../shared/api/RulebookApi';
import { summaryOf, type DraftFile, type SavedDraft } from './draft-file';

export interface WorkerRequest { path: string; name: string; modelUrl: string | null }
export type WorkerMessage =
  | { type: 'progress'; stage: 'opening' | 'scripts' | 'model'; done: number; total: number; secondsLeft?: number }
  | { type: 'done'; result: Omit<SavedDraft, 'path'> }
  | { type: 'error'; message: string };

export interface RunningModel { url: string; stop(): void }

interface Parts {
  /** Null where the model is not installed. */
  startModel(): Promise<RunningModel | null>;
  startWorker(request: WorkerRequest, send: (message: WorkerMessage) => void): { kill(): void };
  drafts: DraftFile;
  onChange(state: ReadingState): void;
}

export type ReadingJob = ReturnType<typeof createReadingJob>;

/** One rulebook at a time, read outside the process that serves the window. */
export function createReadingJob({ startModel, startWorker, drafts, onChange }: Parts) {
  let state: ReadingState = { status: 'idle' };
  const left = drafts.read();
  if (left) {
    state = { status: 'done', ...summaryOf(left) };
  }
  /** Moves on whenever a reading ends, so nothing late from it is heard. */
  let reading = 0;
  let stops: (() => void)[] = [];

  function set(next: ReadingState): void {
    state = next;
    onChange(state);
  }

  function end(): void {
    reading++;
    stops.forEach((stop) => stop());
    stops = [];
  }

  function hear(path: string, name: string, message: WorkerMessage): void {
    if (message.type === 'progress') {
      const { type, ...progress } = message;
      set({ status: 'running', name, ...progress });
      return;
    }
    end();
    if (message.type === 'done') {
      const saved = { ...message.result, path };
      drafts.write(saved);
      set({ status: 'done', ...summaryOf(saved) });
    } else {
      set({ status: 'failed', name, message: message.message });
    }
  }

  return {
    state: () => state,
    async start(path: string): Promise<void> {
      if (state.status === 'running') {
        return;
      }
      const name = basename(path).replace(/\.pdf$/i, '');
      const mine = reading;
      set({ status: 'running', name, stage: 'opening', done: 0, total: 0 });
      // A model that will not start leaves the scripts to read alone.
      const model = await startModel().catch(() => null);
      if (mine !== reading) {
        model?.stop();
        return;
      }
      const worker = startWorker({ path, name, modelUrl: model?.url ?? null }, (message) => {
        if (mine === reading) {
          hear(path, name, message);
        }
      });
      stops = [() => worker.kill()];
      if (model) {
        stops.push(() => model.stop());
      }
    },
    /** Ends a reading as the app quits; a draft already read stays. */
    stop: end,
    clear(): void {
      end();
      if (state.status === 'done') {
        drafts.remove();
      }
      set({ status: 'idle' });
    },
    /** The player's changes to the draft show in its counts. */
    changed(saved: SavedDraft): void {
      drafts.write(saved);
      set({ status: 'done', ...summaryOf(saved) });
    },
  };
}
