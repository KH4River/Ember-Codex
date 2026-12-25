import type { Character, CharacterFeatureChoice } from '../models/Character';
import type { Ref } from '../models/ContentPack';
import type { Translate } from '../packs/diagnostics';
import type { GrantSelection } from './grants';
import { readContext, withLists, type LevelUpApi } from './levelUpStore';
import type { LevelUpContext } from './levelUpView';
import { type RestMoment } from './choiceChange';
import {
  applyRestChange,
  draftWithChoices,
  draftWithGrants,
  draftWithSpells,
  draftWithSwap,
  restChangeView,
  swapListClasses,
  type RestChangeView,
} from './restChange';
import { failureOf, type SheetFailure } from './sheetStore';
import type { SpellSelection } from './spells';

export interface RestChangeState {
  context: LevelUpContext | null;
  /** The character with the changes made so far. */
  draft: Character | null;
  moment: RestMoment;
  classRef: Ref;
  busy: boolean;
  failure: SheetFailure | null;
}

export type RestChangeStore = ReturnType<typeof createRestChangeStore>;

/** One character changing what a rest lets it change, and the write. */
export function createRestChangeStore(
  api: LevelUpApi,
  uuid: string,
  t: Translate,
  moment: RestMoment = 'long_rest',
) {
  let state: RestChangeState = {
    context: null,
    draft: null,
    moment,
    classRef: '',
    busy: false,
    failure: null,
  };
  /** The change is written once, even if the screen is slow to leave. */
  let saved = false;
  const listeners = new Set<() => void>();

  function set(change: Partial<RestChangeState>): void {
    state = { ...state, ...change };
    listeners.forEach((listener) => listener());
  }

  function view(): RestChangeView | null {
    const { context, draft, classRef } = state;
    if (context === null || draft === null) return null;
    return restChangeView(context, draft, state.moment, classRef, t);
  }

  /** The other rest when the asked one changes nothing. */
  function open(context: LevelUpContext): void {
    set({ context, draft: context.character });
    const moments = view()?.moments ?? [];
    if (moments.length > 0 && !moments.includes(state.moment)) set({ moment: moments[0] });
  }

  function edit(change: (context: LevelUpContext, draft: Character) => Character): void {
    const { context, draft } = state;
    if (context === null || draft === null) return;
    set({ draft: change(context, draft) });
  }

  async function load(): Promise<void> {
    set({ busy: true, failure: null });
    try {
      const context = await readContext(api, uuid);
      if (context === null) {
        set({ failure: { kind: 'missing' } });
        return;
      }
      open(await withLists(api, context, context.character, swapListClasses(context)));
    } catch (error) {
      set({ failure: failureOf(error) });
    } finally {
      set({ busy: false });
    }
  }

  async function save(): Promise<string | null> {
    const { context, draft, busy } = state;
    const shown = view();
    if (context === null || draft === null || shown === null) return null;
    if (!shown.changed || !shown.complete || busy || saved) return null;
    set({ busy: true, failure: null });
    try {
      const written = await api.save(applyRestChange(context.character, draft));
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
    /** Each rest has its own allowance, so the changes start over. */
    chooseMoment: (next: RestMoment) =>
      set({ moment: next, draft: state.context?.character ?? null }),
    chooseClass: (classRef: Ref) => set({ classRef }),
    setSpells: (picked: SpellSelection) => edit((_, draft) => draftWithSpells(draft, picked)),
    setGrants: (grants: GrantSelection) => edit((_, draft) => draftWithGrants(draft, grants)),
    setFeatureChoices: (choices: CharacterFeatureChoice[]) =>
      edit((context, draft) => draftWithChoices(context, draft, choices)),
    chooseCantrip: (feature: Ref, spell: Ref) =>
      edit((context, draft) => draftWithSwap(context, draft, feature, spell)),
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
