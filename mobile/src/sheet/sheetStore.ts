import type { DatabaseApi } from '../../../shared/api/DatabaseApi';
import { withConcentrationDuration } from '../../../shared/characters/sheetCombat';
import type { Spent } from '../../../shared/characters/sheetRest';
import { toCombatSave } from '../../../shared/characters/sheetSave';
import type { RollPreferences } from '../../../shared/models/Advantage';
import type { SheetData } from '../../../shared/models/Sheet';

const SAVE_DELAY_MS = 400;

export interface SheetState {
  sheet: SheetData | null;
  /** Limited riders already spent this turn and since the last rest. */
  spent: Spent;
  /** The app's advantage habits, under the character's own. */
  defaults: RollPreferences;
  failure: string | null;
}

type SheetApi = Pick<DatabaseApi, 'loadSheet' | 'saveCombatState' | 'getSettings'>;

export type SheetStore = ReturnType<typeof createSheetStore>;

/** One open sheet: what it shows, and the save that follows a change. */
export function createSheetStore(api: SheetApi, uuid: string) {
  let state: SheetState = {
    sheet: null,
    spent: { turn: new Set(), rest: new Set() },
    defaults: {},
    failure: null,
  };
  let unsaved: SheetData | null = null;
  let newest: SheetData | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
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
      set({ failure: null });
    } catch (error) {
      // A newer change carries this one, and its save says how it went.
      if (sheet !== newest) return;
      unsaved = sheet;
      set({ failure: messageOf(error) });
    }
  }

  function schedule(sheet: SheetData): void {
    unsaved = sheet;
    newest = sheet;
    clearTimeout(timer);
    timer = setTimeout(() => void write(), SAVE_DELAY_MS);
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
        set({ failure: `no character ${uuid}` });
        return;
      }
      set({ sheet, defaults: settings.rollPreferences ?? {} });
      update(withConcentrationDuration);
    } catch (error) {
      set({ failure: messageOf(error) });
    }
  }

  return {
    load,
    update,
    state: () => state,
    spend: (spent: Spent) => set({ spent }),
    flush(): Promise<void> {
      clearTimeout(timer);
      return write();
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
