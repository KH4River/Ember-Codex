import type { DatabaseApi } from '../api/DatabaseApi';
import type {
  AbilityMethod,
  Character,
  CharacterCreationRules,
  ClassOptions,
  PremadeChoice,
  SpeciesDetail,
} from '../models/Character';
import type { Ref } from '../models/ContentPack';
import type { RandomSource } from './abilityScores';
import { methodChange } from './creationAbilities';
import {
  addCreatedItem,
  setAbilities,
  setBaseData,
  type CreationEdit,
} from './creationChanges';
import { parseDraft, type CharacterDraft, type DraftStorage } from './creationDraft';
import { missingRequirements } from './creationRequirements';
import { experienceUnder, initialRules, rulesOf, withRules } from './creationRules';
import {
  emptyClassOptions,
  emptyContent,
  featureScopes,
  spellListClasses,
  type CreationContext,
  type Translate,
} from './creationSources';
import type { CreationMode, CreationSheet } from './creationSummary';
import { projectChoices, syncAll } from './creationSync';
import { emptyCharacter } from './emptyCharacter';
import { quickBuildCharacter, quickBuildNeeds, type QuickBuildChoice } from './quickBuild';

const DRAFT_DELAY_MS = 300;

export interface CreationApi
  extends Pick<
    DatabaseApi,
    | 'listOrigins'
    | 'listClasses'
    | 'listCreationContent'
    | 'listPremades'
    | 'listClassOptions'
    | 'getSpeciesDetail'
  > {
  load(uuid: string): Promise<Character | null>;
  /** Returns the uuid that was written. */
  save(character: Character): Promise<string>;
}

export interface CreationState extends CreationSheet {
  premades: readonly PremadeChoice[];
  /** A new character picks a starting point before any of the steps appear. */
  mode: CreationMode | null;
  /** Quick build and premade reveal the steps once they produce a character. */
  hasGenerated: boolean;
  /** A generated character's form is open again. */
  rebuilding: boolean;
  offeredDraft: CharacterDraft | null;
  contentLoading: boolean;
  problems: readonly string[];
  notice: string | null;
  notes: readonly string[];
  busy: boolean;
}

export type CreationStore = ReturnType<typeof createCreationStore>;

/** One character being built or edited. */
export function createCreationStore(
  api: CreationApi,
  drafts: DraftStorage,
  uuid: string | null,
  t: Translate
) {
  const isNew = uuid === null || uuid === '';
  let state: CreationState = {
    character: emptyCharacter(crypto.randomUUID()),
    rules: initialRules(),
    origins: { species: [], backgrounds: [] },
    content: emptyContent(),
    classes: [],
    classOptions: {},
    speciesDetail: null,
    premades: [],
    mode: null,
    hasGenerated: false,
    rebuilding: false,
    offeredDraft: null,
    contentLoading: true,
    problems: [],
    notice: null,
    notes: [],
    busy: false,
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let undrafted = false;
  let saved = false;
  let speciesRequest = 0;
  let speciesAsked = '';
  const classesAsked = new Set<string>();
  const listeners = new Set<() => void>();

  function set(change: Partial<CreationState>): void {
    state = { ...state, ...change };
    listeners.forEach((listener) => listener());
  }

  function context(): CreationContext {
    return { ...state, isNew };
  }

  function report(error: unknown): void {
    let message = t({ key: 'error.characterOperation' });
    if (error instanceof Error) message = error.message;
    set({ problems: [message] });
  }

  function draftSoon(): void {
    if (!isNew || saved) return;
    undrafted = true;
    clearTimeout(timer);
    timer = setTimeout(() => void writeDraft(), DRAFT_DELAY_MS);
  }

  async function writeDraft(): Promise<void> {
    if (!undrafted) return;
    cancelDraft();
    const draft: CharacterDraft = {
      character: state.character,
      rules: state.rules,
      mode: state.mode ?? 'step-by-step',
      step: 0,
      updatedAt: Date.now(),
    };
    // Accepting the earlier draft now would replace this work.
    set({ offeredDraft: null });
    await drafts.write(JSON.stringify(draft));
  }

  function cancelDraft(): void {
    clearTimeout(timer);
    undrafted = false;
  }

  /** The character owns the XP total; the rules screen shows it. */
  function change(character: Character): void {
    const experiencePoints = character.experiencePoints ?? undefined;
    set({ character, rules: { ...state.rules, experiencePoints } });
    draftSoon();
  }

  async function readClassOptions(ref: string): Promise<ClassOptions> {
    const options = await api.listClassOptions(ref);
    set({ classOptions: { ...state.classOptions, [ref]: options } });
    return options;
  }

  async function loadClassOptions(ref: string): Promise<void> {
    classesAsked.add(ref);
    try {
      const options = await readClassOptions(ref);
      for (const pool of options.preparedPool ?? []) {
        if (!classesAsked.has(pool.classRef)) void loadClassOptions(pool.classRef);
      }
    } catch (error) {
      classesAsked.delete(ref);
      set({ classOptions: { ...state.classOptions, [ref]: emptyClassOptions() } });
      report(error);
    }
  }

  /** A slow answer for an earlier choice must not replace the current one. */
  async function loadSpecies(ref: string): Promise<SpeciesDetail | null> {
    speciesRequest += 1;
    const request = speciesRequest;
    speciesAsked = ref;
    if (ref === '') {
      set({ speciesDetail: null });
      return null;
    }
    try {
      const detail = await api.getSpeciesDetail(ref);
      if (request !== speciesRequest) return null;
      set({ speciesDetail: detail });
      return detail;
    } catch (error) {
      if (request !== speciesRequest) return null;
      speciesAsked = '';
      set({ speciesDetail: null });
      report(error);
      return null;
    }
  }

  /** What the character needs read before its steps can be drawn. */
  function readNeeded(): void {
    const features = featureScopes(state, state.character).map((scope) => scope.feature);
    const choices = features.flatMap((feature) => feature.choices ?? []);
    const lists = spellListClasses(choices, state.classes);
    for (const ref of [...state.character.classes.map((entry) => entry.class), ...lists]) {
      if (classesAsked.has(ref)) continue;
      void loadClassOptions(ref);
    }
    if (state.character.species !== speciesAsked) void loadSpecies(state.character.species);
  }

  /** The old species' picks go once the new traits are here. */
  async function changeSpecies(ref: string): Promise<void> {
    const detail = await loadSpecies(ref);
    if (state.character.species !== ref) return;
    if (ref !== '' && detail === null) return;
    change(syncAll(state.character, context()));
    readNeeded();
  }

  function edit(apply: CreationEdit): void {
    const before = state.character;
    const next = apply(before, context());
    if (next === before) return;
    change(next);
    if (next.species !== before.species) void changeSpecies(next.species);
    else if (next.variant !== before.variant) change(syncAll(state.character, context()));
    readNeeded();
  }

  /** The character carries the equipment rule, so the findings see it. */
  function withEquipmentRule(character: Character, rules: CharacterCreationRules): Character {
    const { allowCustomEquipment } = rules;
    return { ...character, rules: { ...character.rules, allowCustomEquipment } };
  }

  function setRules(rules: CharacterCreationRules): void {
    const experiencePoints = experienceUnder(rules, state.character);
    set({ rules });
    change({ ...withEquipmentRule(state.character, rules), experiencePoints });
  }

  function patchRules(patch: Partial<CharacterCreationRules>): void {
    setRules({ ...state.rules, ...patch });
  }

  function setAbilityMethod(method: AbilityMethod): void {
    const next = methodChange(state.character.abilities, state.rules.abilityMethod, method);
    if (next === null) return;
    patchRules({ abilityMethod: next.method });
    if (next.abilities !== null) edit(setAbilities(next.abilities));
  }

  async function loadContent(): Promise<void> {
    try {
      const [origins, classes, content, premades] = await Promise.all([
        api.listOrigins(),
        api.listClasses(),
        api.listCreationContent(),
        api.listPremades(),
      ]);
      set({ origins, classes, content, premades });
    } catch (error) {
      report(error);
    } finally {
      set({ contentLoading: false });
    }
  }

  async function offerDraft(): Promise<void> {
    set({ offeredDraft: parseDraft(await drafts.read()) });
  }

  async function loadCharacter(stored: string): Promise<void> {
    try {
      const character = await api.load(stored);
      if (character === null) {
        const message = t({ key: 'creation.problem.noCharacter', values: { uuid: stored } });
        set({ problems: [message] });
        return;
      }
      set({ character, rules: rulesOf(character) });
      readNeeded();
    } catch (error) {
      report(error);
    }
  }

  async function load(): Promise<void> {
    let opening: Promise<void>;
    if (uuid === null || uuid === '') opening = offerDraft();
    else opening = loadCharacter(uuid);
    await Promise.all([loadContent(), opening]);
    // A stored character's feats may name spell lists that only the content shows.
    readNeeded();
  }

  function resumeDraft(): void {
    const draft = state.offeredDraft;
    if (draft === null) return;
    set({
      rules: draft.rules,
      mode: draft.mode,
      hasGenerated: true,
      offeredDraft: null,
      notice: t({ key: 'creation.notice.resumed' }),
    });
    change(draft.character);
    readNeeded();
  }

  function discardDraft(): void {
    cancelDraft();
    set({ offeredDraft: null });
    void drafts.remove();
  }

  /** The lists a feat's spells are picked from, whichever feat is built. */
  async function readFeatLists(): Promise<Record<string, ClassOptions>> {
    const feats = (state.content.feats ?? []).map((feat) => feat.choices ?? []);
    for (const ref of spellListClasses(feats.flat(), state.classes)) {
      if (state.classOptions[ref] === undefined) await readClassOptions(ref);
    }
    return state.classOptions;
  }

  async function build(choice: QuickBuildChoice, random: RandomSource | undefined): Promise<void> {
    const name = state.character.name.trim();
    const options =
      state.classOptions[choice.classRef] ?? (await readClassOptions(choice.classRef));
    const species = await loadSpecies(choice.speciesRef);
    const spellLists = await readFeatLists();
    const result = quickBuildCharacter(
      { ...choice, uuid: state.character.uuid, name, random },
      { classes: state.classes, content: state.content, options, species, spellLists },
      t
    );
    if (result === null) {
      const values = { ref: choice.classRef };
      set({ problems: [t({ key: 'creation.quick.noClass', values })] });
      return;
    }
    const built = projectChoices(result.character, result.character.featureChoices, context());
    const rules: CharacterCreationRules = { ...state.rules, abilityMethod: 'standard' };
    let notice = t({ key: 'creation.quick.rolled' });
    if (random === undefined) notice = t({ key: 'creation.quick.built' });
    set({ rules, hasGenerated: true, notes: result.notes, notice });
    change(withEquipmentRule(built, rules));
    readNeeded();
  }

  /** Quick Build and Randomize write the ordinary state, so every step shows
   *  the result and save() stays the only write path. */
  async function generate(
    choice: QuickBuildChoice,
    random: RandomSource | undefined
  ): Promise<void> {
    set({ rebuilding: false });
    if (state.busy) return;
    const needs = quickBuildNeeds(state.character.name, choice, t);
    if (needs.length > 0) {
      set({ problems: needs });
      return;
    }
    set({ busy: true, problems: [], notice: null, notes: [] });
    try {
      await build(choice, random);
    } catch (error) {
      report(error);
    } finally {
      set({ busy: false });
    }
  }

  /** A premade pins the name, class, species, variant and background; the
   *  generator supplies everything else at level 1. */
  function usePremade(premade: PremadeChoice): Promise<void> {
    const { image } = state.character;
    edit(
      setBaseData({
        name: premade.name,
        imgSrc: image.src ?? '',
        imgAltText: image.altText ?? '',
      })
    );
    return generate(
      {
        classRef: premade.class,
        speciesRef: premade.species,
        backgroundRef: premade.background,
        variantRef: premade.variant,
      },
      undefined
    );
  }

  /** The uuid written, or null when nothing was saved. */
  async function save(): Promise<string | null> {
    if (state.busy) return null;
    const missing = missingRequirements(state, t);
    if (missing.length > 0) {
      const problems = missing.map((problem) =>
        t({ key: 'creation.problem.stillNeeded', values: { problem } })
      );
      set({ problems });
      return null;
    }
    set({ busy: true, problems: [], notice: null });
    try {
      const character = withRules(state.character, state.rules);
      const written = await api.save(character);
      saved = true;
      cancelDraft();
      await drafts.remove();
      set({ character: { ...character, uuid: written }, offeredDraft: null });
      return written;
    } catch (error) {
      report(error);
      return null;
    } finally {
      set({ busy: false });
    }
  }

  async function refreshContent(): Promise<void> {
    try {
      set({ content: await api.listCreationContent() });
    } catch (error) {
      report(error);
    }
  }

  /** The player wrote an item. The content read is refreshed because the list
   *  is drawn from it, not from the character. */
  function addItem(ref: Ref): void {
    edit(addCreatedItem(ref));
    void refreshContent();
  }

  return {
    isNew,
    load,
    edit,
    setRules,
    patchRules,
    setAbilityMethod,
    addCreatedItem: addItem,
    resumeDraft,
    discardDraft,
    usePremade,
    refreshContent,
    save,
    state: () => state,
    flush: writeDraft,
    chooseMode: (mode: CreationMode) => set({ mode }),
    /** Hides the steps until the next mode produces a character. */
    changeMode: () => set({ mode: null, hasGenerated: false, rebuilding: false }),
    toggleRebuild: () => set({ rebuilding: !state.rebuilding }),
    quickBuild: (choice: QuickBuildChoice) => generate(choice, undefined),
    randomize: (choice: QuickBuildChoice) => generate(choice, Math.random),
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
