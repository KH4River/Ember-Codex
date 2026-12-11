import type { DatabaseApi } from './DatabaseApi';
import { scheduleDatabaseCalls } from './scheduleDatabaseCalls';

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('scheduling database calls', () => {
  let started: string[];
  let gates: Record<string, ReturnType<typeof deferred>>;
  let api: DatabaseApi;

  beforeEach(() => {
    started = [];
    gates = {};
    const call = (name: string) => () => {
      started.push(name);
      gates[name] = deferred();
      return gates[name].promise;
    };
    api = scheduleDatabaseCalls({
      exportBundle: call('export'),
      saveCombatState: call('save'),
      loadSheet: call('read'),
    } as unknown as DatabaseApi);
  });

  it('runs a read while an export is running', async () => {
    void api.exportBundle();
    void api.loadSheet('a');
    await tick();
    expect(started).toEqual(['export', 'read']);
  });

  it('holds a write until the export ends', async () => {
    void api.exportBundle();
    void api.saveCombatState('a', {} as never);
    await tick();
    expect(started).toEqual(['export']);
    gates['export'].resolve();
    await tick();
    expect(started).toEqual(['export', 'save']);
  });

  it('holds a read while a write is running', async () => {
    void api.saveCombatState('a', {} as never);
    void api.loadSheet('a');
    await tick();
    expect(started).toEqual(['save']);
    gates['save'].resolve();
    await tick();
    expect(started).toEqual(['save', 'read']);
  });

  it('holds a write until a running read ends', async () => {
    void api.loadSheet('a');
    void api.saveCombatState('a', {} as never);
    await tick();
    expect(started).toEqual(['read']);
    gates['read'].resolve();
    await tick();
    expect(started).toEqual(['read', 'save']);
  });

  it('holds a read asked for after a save that waits behind an export', async () => {
    void api.exportBundle();
    void api.saveCombatState('a', {} as never);
    void api.loadSheet('a');
    await tick();
    expect(started).toEqual(['export']);
    gates['export'].resolve();
    await tick();
    gates['save'].resolve();
    await tick();
    expect(started).toEqual(['export', 'save', 'read']);
  });

  it('carries on after a failed write', async () => {
    const failed = api.saveCombatState('a', {} as never);
    await tick();
    gates['save'].reject(new Error('no'));
    await expect(failed).rejects.toThrow('no');
    void api.loadSheet('a');
    await tick();
    expect(started).toEqual(['save', 'read']);
  });
});
