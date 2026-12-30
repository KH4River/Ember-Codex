import type { DatabaseApi } from '../api/DatabaseApi';
import type { CharacterImage } from '../models/Character';
import { withConcentrationDuration } from './sheetCombat';
import type { Spent } from './sheetRest';
import { toCombatSave } from './sheetSave';
import type { RollPreferences } from '../models/Advantage';
import type { SheetData } from '../models/Sheet';
import type { Translate } from '../packs/diagnostics';

const SAVE_DELAY_MS = 400;

/** Why the sheet could not be read or written; each app words it. */
export type SheetFailure =
  | { kind: 'missing' }
  /** `message` is null when what was thrown is not an Error. */
  | { kind: 'error'; message: string | null };

export interface SheetState {
  sheet: SheetData | null;
  /** Limited riders already spent this turn and since the last rest. */
  spent: Spent;
  /** The app's advantage habits, under the character's own. */
  defaults: RollPreferences;
  failure: SheetFailure | null;
}

/** What a failure says: the missing character, else what was thrown. */
export function failureText(failure: SheetFailure, uuid: string, t: Translate): string {
  if (failure.kind === 'missing') {
    return t({ key: 'sheet.noCharacter', values: { uuid } });
  }
  return failure.message ?? t({ key: 'error.saveSheet' });
}

type SheetApi = Pick<
  DatabaseApi,
  'loadSheet' | 'saveCombatState' | 'getSettings' | 'loadCharacter' | 'saveCharacter'
>;

export type SheetStore = ReturnType<typeof createSheetStore>;

/** The riders each character has spent, held past its sheet: a rest clears
 *  them, not leaving the screen. Keyed by the api, which an app has one of. */
const spentRiders = new WeakMap<SheetApi, Map<string, Spent>>();

function ridersOf(api: SheetApi): Map<string, Spent> {
  let riders = spentRiders.get(api);
  if (riders === undefined) {
    riders = new Map();
    spentRiders.set(api, riders);
  }
  return riders;
}

/** One open sheet: what it shows, and the save that follows a change. */
export function createSheetStore(api: SheetApi, uuid: string) {
  const riders = ridersOf(api);
  let state: SheetState = {
    sheet: null,
    spent: riders.get(uuid) ?? { turn: new Set(), rest: new Set() },
    defaults: {},
    failure: null,
  };
  let unsaved: SheetData | null = null;
  let newest: SheetData | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let writing: Promise<unknown> = Promise.resolve();
  const listeners = new Set<() => void>();

  function set(change: Partial<SheetState>): void {
    state = { ...state, ...change };
    listeners.forEach((listener) => listener());
  }

  async function write(): Promise<void> {
    const sheet = unsaved;
    if (sheet === null) return;
    unsaved = null;
    try {
      await api.saveCombatState(uuid, toCombatSave(sheet));
      if (sheet === newest) set({ failure: null });
    } catch (error) {
      // A newer change carries this one, and its save says how it went.
      if (sheet !== newest) return;
      unsaved = sheet;
      set({ failure: failureOf(error) });
    }
  }

  function schedule(sheet: SheetData): void {
    unsaved = sheet;
    newest = sheet;
    clearTimeout(timer);
    timer = setTimeout(() => void flush(), SAVE_DELAY_MS);
  }

  function update(change: (sheet: SheetData) => SheetData): void {
    if (state.sheet === null) return;
    const next = change(state.sheet);
    if (next === state.sheet) return;
    schedule(next);
    set({ sheet: next });
  }

  async function load(): Promise<void> {
    set({ failure: null });
    try {
      const [sheet, settings] = await Promise.all([api.loadSheet(uuid), api.getSettings()]);
      if (sheet === null) {
        set({ failure: { kind: 'missing' } });
        return;
      }
      set({ sheet, defaults: settings.rollPreferences ?? {} });
      update(withConcentrationDuration);
    } catch (error) {
      set({ failure: failureOf(error) });
    }
  }

  /** Writes the unsaved changes, stores the image on the character, and reads
   *  the sheet again so every view shows it. */
  async function setPortrait(image: CharacterImage): Promise<void> {
    await flush();
    const character = await api.loadCharacter(uuid);
    if (character === null) return;
    await api.saveCharacter({ ...character, image });
    await load();
  }

  /** A change to what is worn or wielded, which the rows of attacks are read
   *  from: it is saved and the sheet read again. */
  async function updateGear(change: (sheet: SheetData) => SheetData): Promise<void> {
    update(change);
    await flush();
    if (unsaved !== null) return;
    try {
      const sheet = await api.loadSheet(uuid);
      if (sheet !== null && unsaved === null) set({ sheet });
    } catch (error) {
      set({ failure: failureOf(error) });
    }
  }

  function flush(): Promise<void> {
    clearTimeout(timer);
    const written = write();
    writing = Promise.all([writing, written]);
    return written;
  }

  /** The last write on the way out: what to tell the player when the changes
   *  are still unsaved, since no view of the sheet is left to say it. */
  async function close(t: Translate): Promise<string | null> {
    flush();
    // Also the one the timer started, which may still be under way.
    await writing;
    const { failure, sheet } = state;
    if (unsaved === null || failure === null) return null;
    const values = { name: sheet?.character.name ?? '', reason: failureText(failure, uuid, t) };
    return t({ key: 'sheet.saveLost', values });
  }

  return {
    load,
    update,
    updateGear,
    setPortrait,
    state: () => state,
    spend(spent: Spent) {
      riders.set(uuid, spent);
      set({ spent });
    },
    flush,
    close,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function failureOf(error: unknown): SheetFailure {
  if (error instanceof Error) return { kind: 'error', message: error.message };
  return { kind: 'error', message: null };
}
