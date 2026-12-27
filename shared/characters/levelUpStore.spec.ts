import { describe, expect, it, vi } from 'vitest';

import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { Character, ClassChoice, ClassOptions } from '../models/Character';
import { grantSlotsFor, pickAsiChoice, pickAsiMode } from './creationGrants';
import { emptyContent } from './creationSources';
import { emptyCharacter } from './emptyCharacter';
import { createLevelUpStore, levelUpProblems, type LevelUpApi } from './levelUpStore';

const t = (message: MessageRef): string => translate(EN, message);

const classOf = (ref: string, name: string) =>
  ({
    ref,
    name,
    hitDie: 10,
    skills: [],
    tools: [],
    skillChoice: null,
    toolChoice: null,
    armourTypes: [],
    weaponCategories: [],
    subclasses: [],
    grantSlots: [],
    cantripCounts: [],
    preparedCounts: [],
    spellSlots: [],
    multiclassPrereqs: [],
    features: [],
  } as unknown as ClassChoice);

const fighter = classOf('test/fighter', 'Fighter');
const rogue = classOf('test/rogue', 'Rogue');

const stored: Character = {
  ...emptyCharacter('test-uuid', 'Tester'),
  classes: [
    { class: fighter.ref, level: 1, subclass: null },
    { class: rogue.ref, level: 1, subclass: null },
  ],
  spells: [{ spell: 'test/kept', class: fighter.ref, prepared: true, inSpellbook: false }],
};

function fakeApi() {
  return {
    load: vi.fn<LevelUpApi['load']>(async () => stored),
    listClasses: vi.fn(async () => [fighter, rogue]),
    listClassOptions: vi.fn(
      async (_ref: string) => ({ feats: [], spells: [], weapons: [], invocations: [] } as ClassOptions)
    ),
    getSpeciesDetail: vi.fn(async () => null),
    listCreationContent: vi.fn(async () => emptyContent()),
    save: vi.fn(async (character: Character) => character.uuid),
  };
}

async function opened(api = fakeApi()) {
  const store = createLevelUpStore(api, stored.uuid, t);
  await store.load();
  return { api, store };
}

describe('levelUpStore', () => {
  it('starts on the first class with the stored picks and spells', async () => {
    const { store } = await opened();

    expect(store.state().choices.classRef).toBe(fighter.ref);
    expect(store.state().choices.spells.spells).toEqual(stored.spells);
    expect(store.state().busy).toBe(false);
  });

  it('keeps the chosen class when it loads again', async () => {
    const { store } = await opened();
    store.chooseClass(rogue.ref);

    await store.load();

    expect(store.state().choices.classRef).toBe(rogue.ref);
  });

  it('says what went wrong while loading', async () => {
    const api = fakeApi();
    api.load.mockResolvedValueOnce(null);
    const missing = (await opened(api)).store;
    expect(missing.state().failure).toEqual({ kind: 'missing' });

    api.load.mockRejectedValueOnce(new Error('locked'));
    await missing.load();
    expect(missing.state().failure).toEqual({ kind: 'error', message: 'locked' });

    api.load.mockRejectedValueOnce('nope');
    await missing.load();
    expect(missing.state().failure).toEqual({ kind: 'error', message: null });

    await missing.load();
    expect(missing.state().failure).toBeNull();
  });

  it('forgets the choices when the class changes', async () => {
    const { store } = await opened();
    store.setHpRoll('7');
    store.setSpells({ spells: [], cantrips: [] });
    store.review();

    store.chooseClass(rogue.ref);

    expect(store.state().choices.hpRoll).toBeNull();
    expect(store.state().choices.spells.spells).toEqual(stored.spells);
    expect(store.state().reviewing).toBe(false);
  });

  it('keeps the roll but drops the picks when the subclass changes', async () => {
    const { store } = await opened();
    store.setHpRoll('7');
    store.setGrants({ grantPicks: [], asiBonuses: [] });
    store.setSpells({ spells: [], cantrips: [] });
    store.review();

    store.chooseSubclass('');

    expect(store.state().choices.hpRoll).toBe(7);
    expect(store.state().choices.spells.spells).toEqual(stored.spells);
    expect(store.state().reviewing).toBe(false);
  });

  it('writes only from the review, and only once', async () => {
    const { api, store } = await opened();
    expect(await store.confirm()).toBeNull();
    expect(api.save).not.toHaveBeenCalled();

    store.review();
    const first = store.confirm();
    const second = store.confirm();

    expect(await first).toBe(stored.uuid);
    expect(await second).toBeNull();
    expect(await store.confirm()).toBeNull();
    expect(api.save).toHaveBeenCalledTimes(1);
  });

  it('can be confirmed again after a failed save', async () => {
    const { api, store } = await opened();
    api.save.mockRejectedValueOnce(new Error('disk full'));
    store.review();

    expect(await store.confirm()).toBeNull();
    expect(store.state().failure).toEqual({ kind: 'error', message: 'disk full' });
    expect(store.state().reviewing).toBe(true);

    expect(await store.confirm()).toBe(stored.uuid);
    expect(store.state().failure).toBeNull();
  });

  it('does not open the review while a choice is missing', async () => {
    const api = fakeApi();
    api.load.mockResolvedValue({ ...stored, rules: { ...stored.rules, hpType: 'rolled' } });
    const { store } = await opened(api);

    store.review();

    expect(store.state().reviewing).toBe(false);
  });
});

describe('replacing the feat chosen at level up', () => {
  const improving = {
    ...fighter,
    grantSlots: [{ level: 2, kind: 'asi_or_feat', opens: 1 }],
  } as unknown as ClassChoice;
  const [slot] = grantSlotsFor(improving, 2);

  async function levelled() {
    const api = fakeApi();
    api.listClasses.mockResolvedValue([improving, rogue]);
    const alert = { ref: 'test/alert', name: 'Alert', category: 'general', prerequisites: [] };
    api.listClassOptions.mockResolvedValue({
      feats: [alert],
      spells: [],
      weapons: [],
      invocations: [],
    } as unknown as ClassOptions);
    const { store } = await opened(api);
    const inputs = () => ({
      classChoice: improving,
      level: 2,
      picks: store.state().choices.grants.grantPicks,
      asiBonuses: store.state().choices.grants.asiBonuses,
      options: { feats: [], spells: [], weapons: [], invocations: [] } as ClassOptions,
    });
    const saved = async () => {
      store.review();
      await store.confirm();
      return api.save.mock.calls[0][0];
    };
    return { store, inputs, saved };
  }

  it('takes the increase back when a feat replaces it', async () => {
    const { store, inputs, saved } = await levelled();
    store.setGrants(pickAsiMode(inputs(), slot, 'plus-two'));
    store.setGrants(pickAsiChoice(inputs(), slot, 'test/alert'));
    store.setHpRoll('6');

    const next = await saved();

    expect(next.grantPicks.map((pick) => pick.feat)).toEqual(['test/alert']);
    expect(next.asiBonuses).toEqual([]);
  });

  it('takes the feat back when the increase replaces it', async () => {
    const { store, inputs, saved } = await levelled();
    store.setGrants(pickAsiChoice(inputs(), slot, 'test/alert'));
    store.setGrants(pickAsiMode(inputs(), slot, 'plus-two'));
    store.setHpRoll('6');

    const next = await saved();

    expect(next.grantPicks.map((pick) => pick.feat)).toEqual([null]);
    expect(next.asiBonuses.map((entry) => entry.bonus)).toEqual([2]);
  });
});

describe('levelUpStore prepared pool', () => {
  it('reads the lists a class prepares from, once each', async () => {
    const api = fakeApi();
    api.listClassOptions.mockImplementation(
      async (ref: string) =>
        ({
          feats: [],
          spells: [],
          weapons: [],
          invocations: [],
          preparedPool: ref === fighter.ref ? [{ level: 10, classRef: 'test/cleric' }] : [],
        }) as ClassOptions,
    );
    await opened(api);

    const asked = api.listClassOptions.mock.calls.map((call) => call[0]);
    expect(asked.filter((ref) => ref === 'test/cleric')).toHaveLength(1);
  });
});

describe('levelUpStore steps and failures', () => {
  it('opens a step and leaves the review', async () => {
    const { store } = await opened();
    store.review();

    store.open('hp');

    expect(store.state().picked).toBe('hp');
    expect(store.state().reviewing).toBe(false);
  });

  it('words each failure', () => {
    expect(levelUpProblems(null, 'one', t)).toEqual([]);
    expect(levelUpProblems({ kind: 'missing' }, 'one', t)).toEqual([
      'No character with uuid "one" is stored.',
    ]);
    expect(levelUpProblems({ kind: 'error', message: 'locked' }, 'one', t)).toEqual(['locked']);
    expect(levelUpProblems({ kind: 'error', message: null }, 'one', t)).toEqual([
      t({ key: 'error.characterOperation' }),
    ]);
  });
});
