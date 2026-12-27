import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type {
  Character,
  ClassChoice,
  ClassOptions,
  PremadeChoice,
  SpeciesDetail,
  CreationContent,
} from '../models/Character';
import { setBaseData, setClassLevel, setSpecies } from './creationChanges';
import { parseDraft, type DraftStorage } from './creationDraft';
import { initialRules } from './creationRules';
import { emptyClassOptions, emptyContent } from './creationSources';
import { createCreationStore, type CreationApi } from './creationStore';
import { emptyCharacter } from './emptyCharacter';

const t = (message: MessageRef): string => translate(EN, message);

const fighter = {
  ref: 'test/fighter',
  name: 'Fighter',
  hitDie: 10,
  savingThrows: ['STR', 'CON'],
  skills: [],
  tools: [],
  skillChoice: null,
  toolChoice: null,
  subclasses: [],
  grantSlots: [],
  cantripCounts: [],
  preparedCounts: [],
  spellSlots: [],
  armourTypes: [],
  weaponCategories: [],
  multiclassPrereqs: [],
  features: [],
} as unknown as ClassChoice;

const content = {
  ...emptyContent(),
  backgrounds: [
    {
      ref: 'test/sage',
      name: 'Sage',
      abilities: ['INT', 'WIS', 'CON'],
      originFeats: [],
      skills: [],
      tools: [],
      toolChoice: null,
      features: [],
      languages: [],
    },
  ],
} as unknown as CreationContent;

function species(ref: string, skill: string | null = null): SpeciesDetail {
  const features = [];
  if (skill !== null) {
    features.push({
      ref: `${ref}-trait`,
      name: 'Trait',
      description: '',
      level: null,
      grantedSpells: [],
      choices: [{ key: 'skill', kind: 'skill', choose: 1, counts: [], options: [] }],
    });
  }
  return { ref, name: ref, features, languages: [], variants: [] } as unknown as SpeciesDetail;
}

const complete: Character = {
  ...emptyCharacter('u'),
  name: 'Ada',
  species: 'test/human',
  background: 'test/sage',
  backgroundAsi: [
    { ability: 'INT', bonus: 2 },
    { ability: 'WIS', bonus: 1 },
  ],
  classes: [{ class: 'test/fighter', level: 1, subclass: null }],
};

const premade: PremadeChoice = {
  ref: 'test/premade',
  name: 'Bruenor',
  description: null,
  class: 'test/fighter',
  className: 'Fighter',
  species: 'test/human',
  speciesName: 'Human',
  variant: null,
  variantName: null,
  background: 'test/sage',
  backgroundName: 'Sage',
} as PremadeChoice;

const oldDraft = JSON.stringify({
  character: { ...complete, name: 'Old' },
  rules: initialRules(),
  mode: 'step-by-step',
  step: 0,
  updatedAt: 1,
});

function fakeApi(change: Partial<CreationApi> = {}): CreationApi {
  return {
    load: async () => complete,
    save: vi.fn(async () => 'written'),
    listOrigins: async () => ({
      species: [{ ref: 'test/human', name: 'Human', variants: [] }],
      backgrounds: [{ ref: 'test/sage', name: 'Sage' }],
    }),
    listClasses: async () => [fighter],
    listCreationContent: async () => content,
    listPremades: async () => [premade],
    listClassOptions: vi.fn(async (): Promise<ClassOptions> => emptyClassOptions()),
    getSpeciesDetail: async (ref: string) => species(ref),
    ...change,
  };
}

interface Options {
  api?: Partial<CreationApi>;
  draft?: string;
  uuid?: string;
}

function memoryDrafts(text: string | null) {
  const drafts: DraftStorage & { text: string | null } = {
    text,
    read: async () => drafts.text,
    write: async (next) => {
      drafts.text = next;
    },
    remove: async () => {
      drafts.text = null;
    },
  };
  return drafts;
}

async function opened(options: Options = {}) {
  const drafts = memoryDrafts(options.draft ?? null);
  const api = fakeApi(options.api);
  const store = createCreationStore(api, drafts, options.uuid ?? null, t);
  await store.load();
  return { store, drafts, api };
}

/** Long enough for the debounce and every pending answer. */
const settle = () => vi.advanceTimersByTimeAsync(300);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('the draft', () => {
  it('drafts a step-by-step character from its first change', async () => {
    const { store, drafts } = await opened();
    store.chooseMode('step-by-step');
    await settle();
    expect(drafts.text).toBeNull();
    store.edit(setBaseData({ name: 'Ada', imgSrc: '', imgAltText: '' }));
    await settle();
    expect(parseDraft(drafts.text)?.character.name).toBe('Ada');
  });

  it('writes at once when flushed', async () => {
    const { store, drafts } = await opened();
    store.edit(setBaseData({ name: 'Ada', imgSrc: '', imgAltText: '' }));
    await store.flush();
    expect(parseDraft(drafts.text)?.character.name).toBe('Ada');
  });

  it('leaves no draft after a save', async () => {
    const { store, drafts } = await opened();
    store.edit(() => complete);
    await expect(store.save()).resolves.toBe('written');
    await settle();
    expect(drafts.text).toBeNull();
  });

  it('withdraws the offer once new work is drafted', async () => {
    const { store } = await opened({ draft: oldDraft });
    expect(store.state().offeredDraft).not.toBeNull();
    store.edit(setBaseData({ name: 'New', imgSrc: '', imgAltText: '' }));
    await settle();
    expect(store.state().offeredDraft).toBeNull();
  });

  it('discards an offered draft', async () => {
    const { store, drafts } = await opened({ draft: oldDraft });
    store.discardDraft();
    expect(store.state().offeredDraft).toBeNull();
    expect(drafts.text).toBeNull();
  });

  it('loads the class options of every class after a resume', async () => {
    const { store, api } = await opened({ draft: oldDraft });
    store.resumeDraft();
    await settle();
    expect(store.state().character.name).toBe('Old');
    expect(api.listClassOptions).toHaveBeenCalledWith('test/fighter');
    expect(store.state().speciesDetail?.ref).toBe('test/human');
    expect(store.state().notice).toBe(t({ key: 'creation.notice.resumed' }));
  });

  it('also loads the lists a class prepares from', async () => {
    const listClassOptions = vi.fn(async (ref: string): Promise<ClassOptions> => ({
      ...emptyClassOptions(),
      preparedPool: ref === 'test/fighter' ? [{ level: 10, classRef: 'test/cleric' }] : [],
    }));
    const { store, api } = await opened({ draft: oldDraft, api: { listClassOptions } });
    store.resumeDraft();
    await settle();
    expect(api.listClassOptions).toHaveBeenCalledWith('test/cleric');
    expect(store.state().classOptions['test/cleric']).toBeDefined();
  });

  it('keeps no draft for a stored character', async () => {
    const { store, drafts } = await opened({ uuid: 'u', draft: oldDraft });
    store.edit(setBaseData({ name: 'Edited', imgSrc: '', imgAltText: '' }));
    await settle();
    expect(drafts.text).toBe(oldDraft);
    expect(store.state().offeredDraft).toBeNull();
  });
});

describe('species and rules', () => {
  it('syncs the old species’ picks away once the new one arrives', async () => {
    const { store } = await opened({
      api: {
        getSpeciesDetail: async (ref) => {
          if (ref === 'test/elf') return species(ref, 'test/arcana');
          return species(ref);
        },
      },
    });
    store.edit(setSpecies('test/elf', null));
    await settle();
    store.edit((character) => ({
      ...character,
      featureChoices: [
        {
          feature: 'test/elf-trait',
          choiceKey: 'skill',
          pickNo: 1,
          payload: { skill: 'test/arcana' },
        },
      ],
      skills: [{ skill: 'test/arcana', proficient: true, expertise: false }],
    }));
    store.edit(setSpecies('test/human', null));
    await settle();
    expect(store.state().character.featureChoices).toEqual([]);
    expect(store.state().character.skills).toEqual([]);
  });

  it('keeps the last species when the answers come out of order', async () => {
    const { store } = await opened({
      api: {
        getSpeciesDetail: (ref) =>
          new Promise((resolve) => {
            let delay = 10;
            if (ref === 'test/elf') delay = 100;
            setTimeout(() => resolve(species(ref)), delay);
          }),
      },
    });
    store.edit(setSpecies('test/elf', null));
    store.edit(setSpecies('test/human', null));
    await settle();
    expect(store.state().speciesDetail?.ref).toBe('test/human');
  });

  it('puts the custom equipment rule on the character too', async () => {
    const { store } = await opened();
    store.setRules({ ...store.state().rules, allowCustomEquipment: true });
    expect(store.state().character.rules.allowCustomEquipment).toBe(true);
  });
});

describe('the experience total', () => {
  it('shows and saves the total that followed the level of a stored character', async () => {
    const { store, api } = await opened({ uuid: 'u' });

    store.edit(setClassLevel(0, 3));

    expect(store.state().rules.experiencePoints).toBe(900);
    await store.save();
    expect(api.save).toHaveBeenCalledWith(expect.objectContaining({ experiencePoints: 900 }));
  });

  it('keeps a typed total above the minimum when the level changes', async () => {
    const { store } = await opened({ uuid: 'u' });

    store.patchRules({ experiencePoints: 1000 });
    store.edit(setClassLevel(0, 2));

    expect(store.state().rules.experiencePoints).toBe(1000);
  });

  it('starts again at the level minimum after milestone levelling', async () => {
    const { store } = await opened({ uuid: 'u' });

    store.patchRules({ levelingType: 'milestone' });
    store.edit(setClassLevel(0, 3));
    store.patchRules({ levelingType: 'xp' });

    expect(store.state().rules.experiencePoints).toBe(900);
  });
});

describe('opening a stored character', () => {
  it('reads the spell list a feat names', async () => {
    const cleric = { ...fighter, ref: 'test/cleric', name: 'Cleric' };
    const initiate = {
      ref: 'test/initiate',
      name: 'Initiate',
      choices: [{ key: 'spell', kind: 'spell', choose: 1, spellClass: 'test/cleric' }],
    };
    const { api } = await opened({
      uuid: 'stored',
      api: {
        load: async () => ({
          ...complete,
          originFeats: [{ feat: 'test/initiate', origin: 'background' }],
        }),
        listClasses: async () => [fighter, cleric],
        listCreationContent: async () => ({ ...content, feats: [initiate] }) as never,
      },
    });

    expect(api.listClassOptions).toHaveBeenCalledWith('test/cleric');
  });
});

describe('generating and saving', () => {
  it('asks for name, class and species before a quick build', async () => {
    const { store } = await opened();
    await store.quickBuild({ classRef: '', speciesRef: '' });
    expect(store.state().problems).toHaveLength(3);
    expect(store.state().hasGenerated).toBe(false);
  });

  it('builds a premade under its own name', async () => {
    const { store, drafts } = await opened();
    await store.usePremade(premade);
    await settle();
    expect(store.state().character.name).toBe('Bruenor');
    expect(store.state().hasGenerated).toBe(true);
    expect(store.state().rules.abilityMethod).toBe('standard');
    expect(store.state().notice).toBe(t({ key: 'creation.quick.built' }));
    expect(parseDraft(drafts.text)?.character.name).toBe('Bruenor');
  });

  it('says what is missing instead of saving', async () => {
    const { store, api } = await opened();
    await expect(store.save()).resolves.toBeNull();
    expect(api.save).not.toHaveBeenCalled();
    expect(store.state().problems[0]).toContain('a name');
  });

  it('writes once when save is pressed twice', async () => {
    const { store, api } = await opened();
    store.edit(() => complete);
    await Promise.all([store.save(), store.save()]);
    expect(api.save).toHaveBeenCalledTimes(1);
  });

  it('leaves the loading state and says so when a content read fails', async () => {
    const { store } = await opened({
      api: {
        listClasses: async () => {
          throw new Error('disk gone');
        },
      },
    });
    expect(store.state().contentLoading).toBe(false);
    expect(store.state().problems).toEqual(['disk gone']);
  });

  it('says so when the stored character is not there', async () => {
    const { store } = await opened({ uuid: 'gone', api: { load: async () => null } });
    expect(store.state().problems[0]).toContain('gone');
  });

  it('tells listeners about a change', async () => {
    const { store } = await opened();
    const listener = vi.fn();
    const off = store.subscribe(listener);
    store.chooseMode('premade');
    off();
    store.changeMode();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('what a press does', () => {
  it('rebuilds a generated character and closes the form on build', async () => {
    const { store } = await opened();
    store.chooseMode('quick-build');
    store.toggleRebuild();
    expect(store.state().rebuilding).toBe(true);

    await store.quickBuild({ classRef: 'test/fighter', speciesRef: 'test/human' });

    expect(store.state().rebuilding).toBe(false);
  });

  it('patches one rule and leaves the rest', async () => {
    const { store } = await opened();

    store.patchRules({ hpType: 'rolled' });

    expect(store.state().rules).toEqual({
      ...initialRules(),
      hpType: 'rolled',
      experiencePoints: 0,
    });
    expect(store.state().character.rules.allowCustomEquipment).toBe(false);
  });

  it('sets the method and its scores together', async () => {
    const { store } = await opened();

    store.setAbilityMethod('standard');

    expect(store.state().rules.abilityMethod).toBe('standard');
    expect(store.state().character.abilities.map((entry) => entry.base)).toEqual([
      15, 14, 13, 12, 10, 8,
    ]);
  });

  it('reads the content again after an item is written', async () => {
    const listCreationContent = vi.fn(async () => content);
    const { store } = await opened({ api: { listCreationContent } });

    store.addCreatedItem('my/rope');

    expect(store.state().character.items.map((entry) => entry.item)).toContain('my/rope');
    expect(listCreationContent).toHaveBeenCalledTimes(2);
  });
});
