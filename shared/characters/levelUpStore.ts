import type {
  Character,
  ClassChoice,
  ClassOptions,
  CreationContent,
  SpeciesDetail,
} from '../models/Character';
import type { Ref } from '../models/ContentPack';
import { speciesTraits } from './creationPools';
import type { Translate } from './creationSources';
import type { GrantSelection } from './grants';
import { applyLevelUp } from './levelUp';
import {
  levelUpSelection,
  levelUpView,
  type LevelUpChoices,
  type LevelUpContext,
  type LevelUpStepId,
  type LevelUpView,
} from './levelUpView';
import { failureOf, type SheetFailure } from './sheetStore';
import type { SpellSelection } from './spells';

export interface LevelUpApi {
  load(uuid: string): Promise<Character | null>;
  listClasses(): Promise<ClassChoice[]>;
  listClassOptions(classRef: Ref): Promise<ClassOptions>;
  getSpeciesDetail(speciesRef: Ref): Promise<SpeciesDetail | null>;
  /** The installed feats and items, for the hit points they add. */
  listCreationContent(): Promise<CreationContent>;
  /** Returns the uuid that was written. */
  save(character: Character): Promise<string>;
}

export interface LevelUpState {
  context: LevelUpContext | null;
  choices: LevelUpChoices;
  reviewing: boolean;
  /** The step the player last opened. */
  picked: LevelUpStepId | null;
  busy: boolean;
  failure: SheetFailure | null;
}

export type LevelUpStore = ReturnType<typeof createLevelUpStore>;

/** One character gaining one level: the choices made and the write. */
export function createLevelUpStore(api: LevelUpApi, uuid: string, t: Translate) {
  let state: LevelUpState = {
    context: null,
    choices: emptyChoices(),
    reviewing: false,
    picked: null,
    busy: false,
    failure: null,
  };
  /** A level is written once, even if the screen is slow to leave. */
  let saved = false;
  const listeners = new Set<() => void>();

  function set(change: Partial<LevelUpState>): void {
    state = { ...state, ...change };
    listeners.forEach((listener) => listener());
  }

  function choose(change: Partial<LevelUpChoices>): void {
    set({ choices: { ...state.choices, ...change } });
  }

  /** The stored picks and spells again, for a class or subclass just chosen. */
  function restart(classRef: Ref, subclassRef: Ref | null): void {
    if (state.context === null) return;
    const choices = freshChoices(state.context.character, classRef, subclassRef);
    set({ choices: { ...choices, hpRoll: state.choices.hpRoll }, reviewing: false });
  }

  function view(): LevelUpView | null {
    if (state.context === null) return null;
    return levelUpView(state.context, state.choices, t);
  }

  async function load(): Promise<void> {
    set({ busy: true, failure: null });
    try {
      const context = await readContext(api, uuid);
      if (context === null) {
        set({ context: null, failure: { kind: 'missing' } });
        return;
      }
      const { classes } = context.character;
      const entry = classes.find((row) => row.class === state.choices.classRef) ?? classes[0];
      const choices = freshChoices(context.character, entry?.class ?? '', entry?.subclass ?? null);
      set({ context, choices, reviewing: false });
    } catch (error) {
      set({ failure: failureOf(error) });
    } finally {
      set({ busy: false });
    }
  }

  async function confirm(): Promise<string | null> {
    const { context, reviewing, busy, choices } = state;
    const shown = view();
    // Confirming is the point of no return, so only the review step writes.
    if (context === null || shown === null || !reviewing || !shown.ready) return null;
    if (busy || saved) return null;
    set({ busy: true, failure: null });
    try {
      const selection = levelUpSelection(context, shown.plan, choices);
      const written = await api.save(applyLevelUp(context.character, shown.plan, selection, t));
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
    confirm,
    state: () => state,
    chooseClass(ref: Ref): void {
      const entry = state.context?.character.classes.find((row) => row.class === ref);
      restart(ref, entry?.subclass ?? null);
      choose({ hpRoll: null });
    },
    chooseSubclass(ref: string): void {
      let subclassRef: Ref | null = ref;
      if (ref === '') subclassRef = null;
      restart(state.choices.classRef, subclassRef);
    },
    setHpRoll(value: string): void {
      if (value.trim() === '') {
        choose({ hpRoll: null });
        return;
      }
      choose({ hpRoll: Number(value) });
    },
    setGrants: (grants: GrantSelection) => choose({ grants }),
    setSpells: (spells: SpellSelection) => choose({ spells }),
    review(): void {
      if (view()?.ready === true) set({ reviewing: true });
    },
    back: () => set({ reviewing: false }),
    open: (picked: LevelUpStepId) => set({ picked, reviewing: false }),
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function levelUpProblems(
  failure: SheetFailure | null,
  uuid: string,
  t: Translate
): string[] {
  if (failure === null) return [];
  if (failure.kind === 'missing') {
    return [t({ key: 'levelUp.problem.missingCharacter', values: { uuid } })];
  }
  return [failure.message ?? t({ key: 'error.characterOperation' })];
}

async function readContext(api: LevelUpApi, uuid: string): Promise<LevelUpContext | null> {
  const character = await api.load(uuid);
  if (character === null) return null;
  const classes = await api.listClasses();
  const options = await readClassOptions(api, character);
  const species = await api.getSpeciesDetail(character.species);
  const content = await api.listCreationContent();
  return {
    character,
    speciesFeatures: speciesTraits(species, character.variant),
    feats: content.feats ?? [],
    items: content.items,
    classes,
    options,
  };
}

/** The options of the character's classes, with the lists they prepare from. */
export async function readClassOptions(
  api: Pick<LevelUpApi, 'listClassOptions'>,
  character: Character
): Promise<Record<Ref, ClassOptions>> {
  const options: Record<Ref, ClassOptions> = {};
  await Promise.all(
    character.classes.map(async (entry) => {
      options[entry.class] = await api.listClassOptions(entry.class);
    })
  );
  await readPooledLists(api, options);
  return options;
}

/** The lists a class prepares from (Magical Secrets) sit beside its own. */
async function readPooledLists(
  api: Pick<LevelUpApi, 'listClassOptions'>,
  options: Record<string, ClassOptions>
): Promise<void> {
  const pooled = new Set<string>();
  for (const own of Object.values(options)) {
    for (const pool of own.preparedPool ?? []) {
      if (options[pool.classRef] === undefined) pooled.add(pool.classRef);
    }
  }
  await Promise.all(
    [...pooled].map(async (ref) => {
      options[ref] = await api.listClassOptions(ref);
    })
  );
}

function freshChoices(
  character: Character,
  classRef: Ref,
  subclassRef: Ref | null
): LevelUpChoices {
  return {
    classRef,
    subclassRef,
    hpRoll: null,
    grants: { grantPicks: character.grantPicks, asiBonuses: character.asiBonuses },
    spells: { spells: character.spells, cantrips: character.cantrips },
  };
}

function emptyChoices(): LevelUpChoices {
  return {
    classRef: '',
    subclassRef: null,
    hpRoll: null,
    grants: { grantPicks: [], asiBonuses: [] },
    spells: { spells: [], cantrips: [] },
  };
}
