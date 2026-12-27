import { describe, expect, it, vi } from 'vitest';

import type { SavedDraft } from './draft-file';
import { createReadingJob, type WorkerMessage, type WorkerRequest } from './reading-job';

const result: Omit<SavedDraft, 'path'> = {
  draft: {
    name: 'Lamps',
    source: { key: 'lamps', name: 'Lamps', version: '1', license: null, attribution: null },
    entries: [{ id: 'feats:0', kind: 'feats', entry: { key: 'glow', name: 'Glow' }, page: 1, status: 'check', notes: [] }],
  },
  pageCount: 4, modelUsed: true, unread: 0,
};
const summary = { name: 'Lamps', good: 0, check: 1, missing: 0, modelUsed: true, unread: 0 };

function setup(
  startModel = vi.fn(async () => ({ url: 'http://model', stop: vi.fn() })),
  saved: SavedDraft | null = null,
) {
  const workers: { request: WorkerRequest; send: (message: WorkerMessage) => void; kill: () => void }[] = [];
  const drafts = { read: vi.fn(() => saved), write: vi.fn(), remove: vi.fn() };
  const job = createReadingJob({
    startModel,
    startWorker: (request, send) => {
      const worker = { request, send, kill: vi.fn() };
      workers.push(worker);
      return worker;
    },
    drafts,
    onChange: () => undefined,
  });
  return { job, workers, startModel, drafts };
}

describe('a reading job', () => {
  it('reads with the model, reports progress, then keeps the draft', async () => {
    const { job, workers, startModel, drafts } = setup();
    await job.start('C:/books/Lamps.pdf');
    expect(workers[0]!.request).toEqual({ path: 'C:/books/Lamps.pdf', name: 'Lamps', modelUrl: 'http://model' });
    workers[0]!.send({ type: 'progress', stage: 'model', done: 1, total: 4, secondsLeft: 300 });
    expect(job.state()).toMatchObject({ status: 'running', name: 'Lamps', done: 1, secondsLeft: 300 });
    workers[0]!.send({ type: 'done', result });
    expect(drafts.write).toHaveBeenCalledWith({ ...result, path: 'C:/books/Lamps.pdf' });
    expect(job.state()).toEqual({ status: 'done', ...summary });
    expect((await startModel.mock.results[0]!.value).stop).toHaveBeenCalled();
  });

  it('starts with a draft left from before', () => {
    const { job } = setup(undefined, { ...result, path: 'Lamps.pdf' });
    expect(job.state()).toEqual({ status: 'done', ...summary });
  });

  it('reads with the scripts alone where there is no model', async () => {
    const { job, workers } = setup(vi.fn(async () => null as never));
    await job.start('Lamps.pdf');
    expect(workers[0]!.request.modelUrl).toBeNull();
  });

  it('starts no second reading while one runs', async () => {
    const { job, workers } = setup();
    await job.start('Lamps.pdf');
    await job.start('Other.pdf');
    expect(workers).toHaveLength(1);
  });

  it('stops the worker and the model when cleared, and ignores what arrives late', async () => {
    const { job, workers, startModel, drafts } = setup();
    await job.start('Lamps.pdf');
    job.clear();
    workers[0]!.send({ type: 'done', result });
    expect(job.state()).toEqual({ status: 'idle' });
    expect(drafts.write).not.toHaveBeenCalled();
    expect(workers[0]!.kill).toHaveBeenCalled();
    expect((await startModel.mock.results[0]!.value).stop).toHaveBeenCalled();
  });

  it('drops the draft when cleared once read, and keeps it on quitting', async () => {
    const { job, drafts } = setup(undefined, { ...result, path: 'Lamps.pdf' });
    job.stop();
    expect(drafts.remove).not.toHaveBeenCalled();
    job.clear();
    expect(drafts.remove).toHaveBeenCalled();
  });

  it('starts no worker when cleared while the model is still loading', async () => {
    const stop = vi.fn();
    const { job, workers } = setup(vi.fn(async () => ({ url: 'http://model', stop })));
    const starting = job.start('Lamps.pdf');
    job.clear();
    await starting;
    expect(workers).toHaveLength(0);
    expect(stop).toHaveBeenCalled();
  });

  it('keeps what went wrong', async () => {
    const { job, workers } = setup();
    await job.start('Lamps.pdf');
    workers[0]!.send({ type: 'error', message: 'not a PDF' });
    expect(job.state()).toEqual({ status: 'failed', name: 'Lamps', message: 'not a PDF' });
  });
});
