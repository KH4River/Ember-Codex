import type { DatabaseApi } from './DatabaseApi';

type CallKind = 'read' | 'write' | 'export';

type Runner = <T>(call: () => Promise<T>) => Promise<T>;

/** Every method, so a new one does not compile until it is classified. */
const CALL_KINDS: Record<keyof DatabaseApi, CallKind> = {
  listAbilities: 'read',
  getSettings: 'read',
  setUiLocale: 'write',
  setUiScheme: 'write',
  setUiAccent: 'write',
  setRollPreference: 'write',
  listPacks: 'read',
  importPack: 'write',
  exportPack: 'export',
  importTranslation: 'write',
  applyContentLanguage: 'write',
  removePack: 'write',
  listCharacters: 'read',
  loadCharacter: 'read',
  // Also trims the character's roll log; nothing an export reads, so it stays
  // a read and a sheet still opens during a backup.
  loadSheet: 'read',
  saveCombatState: 'write',
  saveCharacter: 'write',
  createCustomItem: 'write',
  listItemFormOptions: 'read',
  deleteCharacter: 'write',
  exportCharacter: 'export',
  importCharacter: 'write',
  exportBundle: 'export',
  restoreBundle: 'write',
  listOrigins: 'read',
  listClasses: 'read',
  listCreationContent: 'read',
  listPremades: 'read',
  listClassOptions: 'read',
  getSpeciesDetail: 'read',
  sqliteVersion: 'read',
};

/** Lets screens read while a long export runs. Writes and exports take turns;
 *  a write also waits for the reads asked for before it, and later reads wait
 *  for the write, so no read sees half-written rows. An export only reads, so
 *  reads pass it, unless a save is waiting behind it. */
export function scheduleDatabaseCalls(api: DatabaseApi): DatabaseApi {
  let queue: Promise<unknown> = Promise.resolve(); // writes and exports, in turn
  let gate: Promise<unknown> = Promise.resolve(); // the last write asked for
  const reading = new Set<Promise<unknown>>();

  function read<T>(call: () => Promise<T>): Promise<T> {
    const result = gate.then(call);
    const done = settled(result);
    reading.add(done);
    void done.then(() => reading.delete(done));
    return result;
  }

  function inTurn<T>(call: () => Promise<T>): Promise<T> {
    const result = queue.then(call);
    queue = settled(result);
    return result;
  }

  /** Reads asked for after this write wait for it, so a screen reloaded after
   *  a save sees the save; the write waits only for reads asked for before. */
  function write<T>(call: () => Promise<T>): Promise<T> {
    const before = [...reading];
    const result = inTurn(() => Promise.all(before).then(call));
    gate = settled(result);
    return result;
  }

  const runners: Record<CallKind, Runner> = { read, write, export: inTurn };
  const scheduled: Partial<Record<keyof DatabaseApi, unknown>> = {};
  for (const name of Object.keys(CALL_KINDS) as (keyof DatabaseApi)[]) {
    const run = runners[CALL_KINDS[name]];
    const method = api[name] as (...args: unknown[]) => Promise<unknown>;
    scheduled[name] = (...args: unknown[]) => run(() => method.apply(api, args));
  }
  return scheduled as DatabaseApi;
}

function settled(promise: Promise<unknown>): Promise<void> {
  return promise.then(
    () => undefined,
    () => undefined,
  );
}
