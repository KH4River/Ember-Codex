import type { Character } from '../models/Character';
import type { Ref } from '../models/ContentPack';
import type { Translate } from '../packs/diagnostics';
import { readClassOptions, type LevelUpApi } from './levelUpStore';
import {
  applyPreparedChange,
  preparedChangeView,
  restCasters,
  type PreparedChangeContext,
  type PreparedChangeView,
} from './preparedChange';
import { failureOf, type SheetFailure } from './sheetStore';
import type { SpellSelection } from './spells';

export type PreparedChangeApi = Pick<
  LevelUpApi,
  'load' | 'listClasses' | 'listClassOptions' | 'save'
>;

export interface PreparedChangeState {
  context: PreparedChangeContext | null;
  classRef: Ref;
  spells: SpellSelection;
  busy: boolean;
  failure: SheetFailure | null;
}

export type PreparedChangeStore = ReturnType<typeof createPreparedChangeStore>;

/** One character changing its prepared spells: the picks and the write. */
export function createPreparedChangeStore(api: PreparedChangeApi, uuid: string, t: Translate) {
  let state: PreparedChangeState = {
    context: null,
    classRef: '',
    spells: { spells: [], cantrips: [] },
    busy: false,
    failure: null,
  };
  /** The change is written once, even if the screen is slow to leave. */
  let saved = false;
  const listeners = new Set<() => void>();

  function set(change: Partial<PreparedChangeState>): void {
    state = { ...state, ...change };
    listeners.forEach((listener) => listener());
  }

  function view(): PreparedChangeView | null {
    if (state.context === null) return null;
    return preparedChangeView(state.context, state.classRef, state.spells, t);
  }

  function open(character: Character, context: PreparedChangeContext): void {
    set({
      context,
      classRef: restCasters(context)[0]?.ref ?? '',
      spells: { spells: character.spells, cantrips: character.cantrips },
    });
  }

  async function load(): Promise<void> {
    set({ busy: true, failure: null });
    try {
      const character = await api.load(uuid);
      if (character === null) {
        set({ failure: { kind: 'missing' } });
        return;
      }
      const classes = await api.listClasses();
      const options = await readClassOptions(api, character);
      open(character, { character, classes, options });
    } catch (error) {
      set({ failure: failureOf(error) });
    } finally {
      set({ busy: false });
    }
  }

  async function save(): Promise<string | null> {
    const { context, spells, busy } = state;
    if (context === null || view()?.changed !== true || busy || saved) return null;
    set({ busy: true, failure: null });
    try {
      const written = await api.save(applyPreparedChange(context.character, spells));
      saved = true;
      return written;
    } catch (error) {
      set({ failure: failureOf(error) });
      return null;
    } finally {
      set({ busy: false });
    }
  }

  return {
    load,
    save,
    view,
    state: () => state,
    chooseClass: (classRef: Ref) => set({ classRef }),
    setSpells: (spells: SpellSelection) => set({ spells }),
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
