import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { featureChoiceGroups, toggleFeatureChoice } from '../characters/creationFeatureChoices';
import { grantRows, pickAsiChoice, pickFeat, pickWeapon } from '../characters/creationGrants';
import { featureScopes } from '../characters/creationSources';
import { spellStepView, toggleSpell } from '../characters/creationSpells';
import { createLevelUpStore, type LevelUpStore } from '../characters/levelUpStore';
import { levelUpView, type LevelUpView } from '../characters/levelUpView';
import { featureChoiceProblems } from '../characters/featureChoices';
import { loadCharacter } from '../db/repositories/characters';
import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { Character } from '../models/Character';
import { openSrd, srd } from '../testing/srdCharacters';

const t = (message: MessageRef) => translate(EN, message);

/** Taking levels in the shipped classes, as the level-up page does it. */
describe('levelling up an SRD character', () => {
  let world: Awaited<ReturnType<typeof openSrd>>;

  beforeAll(async () => {
    world = await openSrd();
  });

  afterAll(async () => {
    await world.port.close();
  });

  /** Naming another class's list reads it first. */
  const settled = async (store: LevelUpStore): Promise<void> => {
    while (store.state().busy) await Promise.resolve();
  };

  async function opened(uuid: string): Promise<LevelUpStore> {
    const store = createLevelUpStore(world.api, uuid, t);
    await store.load();
    return store;
  }

  const viewOf = (store: LevelUpStore): LevelUpView => {
    const { context, choices } = store.state();
    return levelUpView(context!, choices, t)!;
  };

  /** Presses one named option of a feature choice; false when it is refused. */
  function press(store: LevelUpStore, feature: string, slug: string, checked = true): boolean {
    for (const inputs of viewOf(store).choiceSections) {
      for (const entry of featureChoiceGroups(inputs, t)) {
        if (entry.feature.ref !== srd(feature)) continue;
        for (const group of entry.groups) {
          const row = group.rows.find((one) => one.ref === srd(slug) || one.ref === slug);
          if (row === undefined) continue;
          const next = toggleFeatureChoice(
            inputs, entry.feature.ref, group.key, row.kind, row.ref, checked,
          );
          if (next === null) return false;
          store.setFeatureChoices(next);
          return true;
        }
      }
    }
    return false;
  }

  function answerGrants(store: LevelUpStore, feats: readonly string[]): void {
    const count = viewOf(store).grantClass === null ? 0 : grants(store).rows.length;
    for (let at = 0; at < count; at += 1) {
      const { inputs, rows } = grants(store);
      const row = rows[at];
      if (row.pick !== null) continue;
      if (row.slot.kind === 'weapon_mastery') {
        const held = new Set(inputs.picks.map((pick) => pick.item));
        const weapon = inputs.options.weapons.find((entry) => !held.has(entry.ref))!;
        store.setGrants(pickWeapon(inputs, row.slot, weapon.ref));
        continue;
      }
      const wanted = feats.map(srd).find((ref) => row.feats.some((feat) => feat.ref === ref));
      const feat = wanted ?? row.feats[0].ref;
      if (row.slot.kind === 'asi_or_feat') store.setGrants(pickAsiChoice(inputs, row.slot, feat));
      else store.setGrants(pickFeat(inputs, row.slot, feat));
    }
  }

  function grants(store: LevelUpStore) {
    const view = viewOf(store);
    const { grants: held } = store.state().choices;
    const inputs = {
      classChoice: view.grantClass!,
      subclass: view.chosenSubclass,
      level: view.plan.toLevel,
      options: view.grantOptions,
      picks: held.grantPicks,
      asiBonuses: held.asiBonuses,
    };
    return { inputs, rows: grantRows(inputs, t) };
  }

  /** Takes the first option still free until nothing is asked for. */
  function answerChoices(store: LevelUpStore): void {
    for (let guard = 0; guard < 80 && viewOf(store).openPicks > 0; guard += 1) {
      const before = store.state().choices.featureChoices;
      for (const inputs of viewOf(store).choiceSections) {
        for (const { feature, groups } of featureChoiceGroups(inputs, t)) {
          for (const group of groups) {
            if (store.state().choices.featureChoices !== before) continue;
            const free = group.rows.filter((one) => one.ref !== '' && !one.checked && !one.disabled);
            if (free.length === 0) continue;
            // Spread over the list, so a book holds spells of every level.
            const row = free[(group.picked.length * 7) % free.length];
            const next = toggleFeatureChoice(
              inputs, feature.ref, group.key, row.kind, row.ref, true,
            );
            if (next !== null) store.setFeatureChoices(next);
          }
        }
      }
    }
  }

  const spellInputs = (store: LevelUpStore) => {
    const view = viewOf(store);
    return {
      classChoice: view.plan.classChoice,
      level: view.plan.toLevel,
      subclass: view.chosenSubclass ?? undefined,
      options: view.plan.options,
      spells: view.spells.spells,
      cantrips: view.spells.cantrips,
      bookSpells: view.bookSpells,
      kept: view.keptSpells,
    };
  };

  function pressSpell(store: LevelUpStore, slug: string, checked: boolean): boolean {
    const step = spellStepView(spellInputs(store));
    const rows = [...step.cantrips, ...step.groups.flatMap((group) => group.rows)];
    const row = rows.find((entry) => entry.spell.ref === srd(slug))!;
    if (row.disabled) return false;
    const result = toggleSpell(spellInputs(store), row.spell, checked, t);
    if (result === null || 'warning' in result) return false;
    store.setSpells(result.change);
    return true;
  }

  function answerSpells(store: LevelUpStore): void {
    for (let guard = 0; guard < 30; guard += 1) {
      const step = spellStepView(spellInputs(store));
      const rows = [...step.cantrips, ...step.groups.flatMap((group) => group.rows)];
      const free = rows.find((row) => !row.checked && !row.disabled && !row.notInBook);
      if (free === undefined) return;
      if (!pressSpell(store, free.spell.ref.split('/')[1], true)) return;
    }
  }

  async function answered(
    uuid: string,
    subclass?: string,
    feats: readonly string[] = [],
  ): Promise<LevelUpStore> {
    const store = await opened(uuid);
    if (subclass !== undefined) store.chooseSubclass(srd(subclass));
    answerGrants(store, feats);
    await settled(store);
    answerChoices(store);
    await settled(store);
    answerSpells(store);
    return store;
  }

  async function confirmed(store: LevelUpStore): Promise<Character> {
    expect(viewOf(store).plan.problems).toEqual([]);
    expect(viewOf(store).openPicksText).toBeNull();
    store.review();
    const uuid = await store.confirm();
    expect(store.state().failure).toBeNull();
    expect(uuid).not.toBeNull();
    return (await loadCharacter(world.port, uuid!))!;
  }

  async function climbed(slug: string, level: number, feats: readonly string[] = []) {
    return climbedFrom(await world.built(slug), level, feats);
  }

  async function climbedFrom(start: Character, level: number, feats: readonly string[] = []) {
    let character = start;
    for (let next = start.classes[0].level + 1; next <= level; next += 1) {
      let subclass: string | undefined;
      if (next === 3) {
        const choice = world.sources.classes.find((entry) => entry.ref === start.classes[0].class)!;
        subclass = choice.subclasses[0].ref.split('/')[1];
      }
      character = await confirmed(await answered(character.uuid, subclass, feats));
    }
    return character;
  }

  it.each([
    'barbarian', 'bard', 'cleric', 'druid', 'fighter', 'monk',
    'paladin', 'ranger', 'rogue', 'sorcerer', 'warlock', 'wizard',
  ])('takes a %s to level 20 with every feature pick answered', async (slug) => {
    const character = await climbed(slug, 20);

    expect(character.classes[0].level).toBe(20);
    const scopes = featureScopes(world.sources, character);
    expect(featureChoiceProblems(character, scopes, t).warnings).toEqual([]);
  }, 60000);

  const picksOf = (character: Character, feature: string) =>
    character.featureChoices
      .filter((pick) => pick.feature === srd(feature))
      .map((pick) => String(Object.values(pick.payload)[0]).split('/').pop());

  it('asks for the land of a new Circle of the Land druid', async () => {
    const druid = await climbed('druid', 2);
    const store = await opened(druid.uuid);
    store.chooseSubclass(srd('circle-of-the-land'));
    answerSpells(store);
    expect(viewOf(store).openPicks).toBe(1);
    expect(viewOf(store).ready).toBe(false);

    const land = 'circle-of-the-land-circle-of-the-land-spells';
    expect(press(store, land, 'circle-land-polar')).toBe(true);
    expect(picksOf(await confirmed(store), land)).toEqual([
      'circle-land-polar',
    ]);
  });

  it('takes back a pick when its subclass is changed before the level is written', async () => {
    const bard = await climbed('bard', 2);
    const store = await answered(bard.uuid, 'college-of-lore');
    const picked = picksOf(
      { ...bard, featureChoices: store.state().choices.featureChoices },
      'college-of-lore-bonus-proficiencies',
    );
    expect(picked).toHaveLength(3);

    store.chooseSubclass('');
    expect(store.state().choices.featureChoices).toEqual((await opened(bard.uuid)).state().choices.featureChoices);
  });

  it('replaces one Metamagic option on a level that opens none', async () => {
    const sorcerer = await climbed('sorcerer', 3);
    const [first, second] = picksOf(sorcerer, 'sorcerer-metamagic') as string[];
    const store = await opened(sorcerer.uuid);

    expect(press(store, 'sorcerer-metamagic', first, false)).toBe(true);
    expect(press(store, 'sorcerer-metamagic', second, false)).toBe(false);
    expect(viewOf(store).openPicks).toBe(1);

    expect(press(store, 'sorcerer-metamagic', 'transmuted-spell')).toBe(true);
    answerGrants(store, ['skilled']);
    answerChoices(store);
    answerSpells(store);
    const next = await confirmed(store);
    expect(picksOf(next, 'sorcerer-metamagic').sort()).toEqual([second, 'transmuted-spell'].sort());
  });

  it('keeps an invocation another one needs, and offers only those it qualifies for', async () => {
    const store = await opened((await world.built('warlock')).uuid);
    const invocations = 'warlock-eldritch-invocations';
    for (const held of picksOf(store.state().context!.character, invocations) as string[]) {
      press(store, invocations, held, false);
    }
    expect(press(store, invocations, 'thirsting-blade')).toBe(false);
    expect(press(store, invocations, 'pact-of-the-blade')).toBe(true);
    // Thirsting Blade also needs level 5.
    expect(press(store, invocations, 'thirsting-blade')).toBe(false);
  });

  it('replaces one cantrip and refuses a second', async () => {
    const store = await opened((await world.built('sorcerer')).uuid);
    const [first, second] = store.state().choices.spells.cantrips.map(
      (row) => row.spell.split('/')[1],
    );
    expect(viewOf(store).plan.cantripReplaceable).toBe(true);
    expect(pressSpell(store, first, false)).toBe(true);
    expect(pressSpell(store, second, false)).toBe(false);
    answerChoices(store);
    answerSpells(store);
    const cantrips = (await confirmed(store)).cantrips.map((row) => row.spell);
    expect(cantrips).toContain(srd(second));
    expect(cantrips).toHaveLength(4);
  });

  it('keeps the cantrips of a class that changes them on a rest', async () => {
    const store = await opened((await world.built('wizard')).uuid);
    const [first] = store.state().choices.spells.cantrips.map((row) => row.spell.split('/')[1]);
    expect(viewOf(store).plan.cantripReplaceable).toBe(false);
    expect(pressSpell(store, first, false)).toBe(false);
  });

  it('replaces the Fighting Style on a Fighter level', async () => {
    const fighter = await world.built('fighter');
    const store = await opened(fighter.uuid);
    const { inputs, rows } = grants(store);
    const style = rows.find((row) => row.slot.kind === 'fighting_style')!;
    const other = style.feats.find((feat) => feat.ref !== style.pick?.feat)!;
    store.setGrants(pickFeat(inputs, style.slot, ''));
    expect(viewOf(store).ready).toBe(false);
    store.setGrants(pickFeat(grants(store).inputs, style.slot, other.ref));

    const styles = (await confirmed(store)).grantPicks.filter(
      (pick) => pick.kind === 'fighting_style',
    );
    expect(styles.map((pick) => pick.feat)).toEqual([other.ref]);
  });

  it('takes Skilled twice and asks for three proficiencies each time', async () => {
    const once = await climbed('fighter', 4, ['skilled']);
    expect(picksOf(once, 'skilled')).toHaveLength(3);
    const twice = await confirmed(
      await answered((await climbedFrom(once, 5)).uuid, undefined, ['skilled']),
    );
    expect(picksOf(twice, 'skilled')).toHaveLength(6);
    expect(new Set(picksOf(twice, 'skilled')).size).toBe(6);
  });

  it('replaces one Magic Initiate spell on any level', async () => {
    const cleric = await world.built('bard');
    const feat = cleric.originFeats[0].feat.split('/')[1];
    expect(feat).toBe('magic-initiate-cleric');
    const store = await opened(cleric.uuid);
    const [first, second] = picksOf(cleric, feat) as string[];
    expect(press(store, feat, first, false)).toBe(true);
    expect(press(store, feat, second, false)).toBe(false);
    expect(press(store, feat, 'CHA', false)).toBe(false);
  });
});
