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

describe('scheduling calls over separate connections', () => {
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
    api = scheduleDatabaseCalls(
      {
        exportBundle: call('export'),
        exportPack: call('pack export'),
        saveCombatState: call('save'),
        loadSheet: call('read'),
        importPack: call('import'),
        restoreBundle: call('restore'),
        listPacks: call('packs'),
        listCharacters: call('list'),
        setUiAccent: call('accent'),
      } as unknown as DatabaseApi,
      { separateConnections: true },
    );
  });

  const save = () => api.saveCombatState('a', {} as never);
  const read = () => api.loadSheet('a');
  const startImport = () => api.importPack('{}');

  it('saves while an export is running', async () => {
    void api.exportBundle();
    void save();
    await tick();
    expect(started).toEqual(['export', 'save']);
  });

  it('runs exports one at a time', async () => {
    void api.exportBundle();
    void api.exportPack('a');
    await tick();
    expect(started).toEqual(['export']);
  });

  it('holds a read while a save is running', async () => {
    void save();
    void read();
    await tick();
    expect(started).toEqual(['save']);
    gates['save'].resolve();
    await tick();
    expect(started).toEqual(['save', 'read']);
  });

  it('reads while an import is running', async () => {
    void startImport();
    await tick();
    void read();
    await tick();
    expect(started).toEqual(['import', 'read']);
  });

  it('lists content past a save that waits for an import', async () => {
    void startImport();
    await tick();
    void save();
    void api.listPacks();
    await tick();
    expect(started).toEqual(['import', 'packs']);
  });

  // The sheet is saved back whole, so reading it before the save lands would
  // overwrite that save with the old values.
  it('holds a sheet read until a save waiting behind an import lands', async () => {
    void startImport();
    await tick();
    void save();
    void read();
    await tick();
    gates['import'].resolve();
    await tick();
    expect(started).toEqual(['import', 'save']);
    gates['save'].resolve();
    await tick();
    expect(started).toEqual(['import', 'save', 'read']);
  });

  // Neither is saved back, so neither has to wait.
  it('lists characters past a save that waits for an import', async () => {
    void startImport();
    await tick();
    void save();
    void api.listCharacters();
    await tick();
    expect(started).toEqual(['import', 'list']);
  });

  it('opens a sheet past a setting that waits for an import', async () => {
    void startImport();
    await tick();
    void api.setUiAccent('ember');
    void read();
    await tick();
    expect(started).toEqual(['import', 'read']);
  });

  it('exports a setting changed before it was asked for', async () => {
    void startImport();
    await tick();
    void api.setUiAccent('ember');
    void api.exportBundle();
    await tick();
    expect(started).toEqual(['import']);
  });

  it('exports what was saved before it was asked for', async () => {
    void startImport();
    await tick();
    void save();
    void api.exportBundle();
    await tick();
    expect(started).toEqual(['import']);
    gates['import'].resolve();
    await tick();
    gates['save'].resolve();
    await tick();
    expect(started).toEqual(['import', 'save', 'export']);
  });

  it('holds reads again once the import is done', async () => {
    const imported = startImport();
    await tick();
    gates['import'].resolve();
    await imported;
    void save();
    void read();
    await tick();
    expect(started).toEqual(['import', 'save']);
  });

  it('holds a read while a restore is running', async () => {
    void api.restoreBundle('{}');
    void read();
    await tick();
    expect(started).toEqual(['restore']);
  });

  it('holds a write until a running read ends', async () => {
    void read();
    void save();
    await tick();
    expect(started).toEqual(['read']);
    gates['read'].resolve();
    await tick();
    expect(started).toEqual(['read', 'save']);
  });
});
