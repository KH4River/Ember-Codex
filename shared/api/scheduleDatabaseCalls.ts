import type { DatabaseApi } from './DatabaseApi';

/** A `job` is a write long enough that screens should not wait for it; it
 *  commits once. A `restore` is a long write that commits more than once. */
/** A `setting` is a write that no character is built from. */
type CallKind = 'read' | 'characterRead' | 'write' | 'setting' | 'job' | 'restore' | 'export';

type Runner = <T>(call: () => Promise<T>) => Promise<T>;

/** Every method, so a new one does not compile until it is classified. */
const CALL_KINDS: Record<keyof DatabaseApi, CallKind> = {
  listAbilities: 'read',
  getSettings: 'read',
  setUiLocale: 'setting',
  setUiScheme: 'setting',
  setUiAccent: 'setting',
  setRollPreference: 'setting',
  listPacks: 'read',
  importPack: 'job',
  exportPack: 'export',
  importTranslation: 'job',
  applyContentLanguage: 'restore',
  removePack: 'job',
  listCharacters: 'read',
  loadCharacter: 'characterRead',
  loadSheet: 'characterRead',
  saveCombatState: 'write',
  saveCharacter: 'write',
  createCustomItem: 'write',
  listItemFormOptions: 'read',
  listPackEntries: 'read',
  loadPackEntry: 'read',
  listAuthoringOptions: 'read',
  createPack: 'write',
  editPack: 'write',
  savePackEntry: 'write',
  deletePackEntry: 'write',
  deleteCharacter: 'write',
  exportCharacter: 'export',
  importCharacter: 'write',
  exportBundle: 'export',
  restoreBundle: 'restore',
  listOrigins: 'read',
  listClasses: 'read',
  listCreationContent: 'read',
  listPremades: 'read',
  listClassOptions: 'read',
  getSpeciesDetail: 'read',
  sqliteVersion: 'read',
};

/** Lets screens read while long work runs.
 *
 *  Over one connection, writes and exports take turns; a write also waits for
 *  the reads asked for before it, and later reads wait for the write, so no
 *  read sees half-written rows. An export only reads, so reads pass it, unless
 *  a save is waiting behind it.
 *
 *  With separate connections exports take turns among themselves and no write
 *  waits for one. Reads wait for a save, so a screen sees it, but not for a job.
 *  While a job runs, other reads also pass a write queued behind it. A character
 *  or sheet is saved back whole, so reading one never passes a queued save of
 *  it, which that would undo. Exports pass no write at all. */
export function scheduleDatabaseCalls(
  api: DatabaseApi,
  { separateConnections = false }: { separateConnections?: boolean } = {}
): DatabaseApi {
  const writes = turns();
  let exports = writes;
  if (separateConnections) exports = turns();
  let gate: Promise<unknown> = Promise.resolve(); // what later reads wait for
  let jobs = 0; // asked for and not finished
  let written: Promise<unknown> = Promise.resolve(); // the last write or setting
  let saved: Promise<unknown> = Promise.resolve(); // the last write, settings aside
  const reading = new Set<Promise<unknown>>();

  function read<T>(call: () => Promise<T>, after = gate): Promise<T> {
    const result = after.then(call);
    const done = settled(result);
    reading.add(done);
    void done.then(() => reading.delete(done));
    return result;
  }

  /** A write waits for the reads asked for before it. */
  function afterReads<T>(call: () => Promise<T>): Promise<T> {
    const before = [...reading];
    return writes(() => Promise.all(before).then(call));
  }

  function holdingReads<T>(call: () => Promise<T>): Promise<T> {
    const result = afterReads(call);
    gate = settled(result);
    return result;
  }

  function setting<T>(call: () => Promise<T>): Promise<T> {
    let result: Promise<T>;
    if (jobs > 0) result = afterReads(call);
    else result = holdingReads(call);
    written = settled(result);
    return result;
  }

  function write<T>(call: () => Promise<T>): Promise<T> {
    const result = setting(call);
    saved = written;
    return result;
  }

  function job<T>(call: () => Promise<T>): Promise<T> {
    jobs++;
    // Counted down before the caller hears of it, so its next save holds reads.
    return afterReads(call).finally(() => jobs--);
  }

  const runners: Record<CallKind, Runner> = {
    read,
    characterRead: (call) => read(call, Promise.all([gate, saved])),
    write,
    setting,
    job,
    restore: holdingReads,
    export: (call) => {
      // Over one connection the shared queue already puts it after them.
      if (!separateConnections) return exports(call);
      const before = written;
      return exports(() => before.then(call));
    },
  };
  if (!separateConnections) {
    runners.job = holdingReads;
  }

  const scheduled: Partial<Record<keyof DatabaseApi, unknown>> = {};
  for (const name of Object.keys(CALL_KINDS) as (keyof DatabaseApi)[]) {
    const run = runners[CALL_KINDS[name]];
    const method = api[name] as (...args: unknown[]) => Promise<unknown>;
    scheduled[name] = (...args: unknown[]) => run(() => method.apply(api, args));
  }
  return scheduled as DatabaseApi;
}

/** A queue that runs one call at a time. */
function turns(): Runner {
  let queue: Promise<unknown> = Promise.resolve();
  return <T>(call: () => Promise<T>): Promise<T> => {
    const result = queue.then(call);
    queue = settled(result);
    return result;
  };
}

function settled(promise: Promise<unknown>): Promise<void> {
  return promise.then(
    () => undefined,
    () => undefined
  );
}
