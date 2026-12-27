import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { spellActionRef } from '../characters/actions';
import { restChangeMoments } from '../characters/choiceChange';
import {
  featureChoiceGroups,
  toggleFeatureChoice,
  type ChoiceGroup,
  type ChoiceInputs,
  type ChoiceRow,
} from '../characters/creationFeatureChoices';
import { classFeatureChoices } from '../characters/creationPools';
import { projectChoices } from '../characters/creationSync';
import { effectiveAbilityScore, liveEffects } from '../characters/derive';
import { createLevelUpStore } from '../characters/levelUpStore';
import { levelUpView } from '../characters/levelUpView';
import { quickBuildCharacter } from '../characters/quickBuild';
import { createRestChangeStore } from '../characters/restChangeStore';
import { featureDetailLine } from '../characters/sheetInfo';
import { damageOutcome } from '../characters/sheetOutcomes';
import { loadSheet } from '../db/repositories/sheet';
import { EN } from '../i18n/en';
import { renderDisplay, translate, type MessageRef } from '../i18n/messages';
import type { Character, CharacterFeatureChoice } from '../models/Character';
import { openSrd, srd } from '../testing/srdCharacters';

const t = (message: MessageRef) => translate(EN, message);
const INVOCATIONS = srd('warlock-eldritch-invocations');

/** The Warlock invocations that ask for a pick of their own. */
describe('invocations that open picks', () => {
  let world: Awaited<ReturnType<typeof openSrd>>;

  beforeAll(async () => {
    world = await openSrd();
  });

  afterAll(async () => {
    await world.port.close();
  });

  /** A Warlock of the level with these cantrips and no invocation yet. */
  async function warlock(level: number, cantrips: readonly string[]): Promise<Character> {
    const base = await world.built('warlock');
    const bare = projectChoices(
      {
        ...base,
        classes: [{ class: srd('warlock'), level, subclass: null }],
        cantrips: cantrips.map((slug) => ({ spell: srd(slug), class: srd('warlock') })),
        featureChoices: base.featureChoices.filter((pick) => pick.feature !== INVOCATIONS),
      },
      base.featureChoices,
      world.sources,
    );
    return bare;
  }

  const inputsOf = (character: Character): ChoiceInputs =>
    classFeatureChoices(world.sources, character, character.classes[0]);

  const groupsOf = (inputs: ChoiceInputs): ChoiceGroup[] =>
    featureChoiceGroups(inputs, t)
      .filter(({ feature }) => feature.ref === INVOCATIONS)
      .flatMap(({ groups }) => groups);

  const group = (inputs: ChoiceInputs, key: string): ChoiceGroup => {
    const found = groupsOf(inputs).find((entry) => entry.key === key);
    if (found === undefined) throw new Error(`no ${key} group`);
    return found;
  };

  /** The picks after pressing a row, or null when it is refused. */
  function press(inputs: ChoiceInputs, key: string, row: ChoiceRow): CharacterFeatureChoice[] | null {
    return toggleFeatureChoice(
      inputs, INVOCATIONS, key, row.kind, row.ref, !row.checked, row.pickNo,
    );
  }

  /** Takes the free row of each slug in turn. */
  function taking(character: Character, key: string, ...slugs: string[]): Character {
    return slugs.reduce((held, slug) => {
      const inputs = inputsOf(held);
      const row = group(inputs, key).rows.find((one) => one.ref === srd(slug) && !one.checked);
      if (row === undefined || row.disabled) throw new Error(`${slug} is not offered`);
      const next = press(inputs, key, row);
      if (next === null) throw new Error(`${slug} was refused`);
      return projectChoices({ ...held, featureChoices: next }, held.featureChoices, world.sources);
    }, character);
  }

  const picked = (character: Character, key: string) =>
    character.featureChoices
      .filter((pick) => pick.feature === INVOCATIONS && pick.choiceKey === key)
      .map((pick) => [pick.pickNo, String(Object.values(pick.payload)[0]).split('/')[1]]);

  const names = (rows: readonly ChoiceRow[], checked: boolean) =>
    rows.filter((row) => row.checked === checked).map((row) => row.name);

  const freeRefs = (character: Character, key: string) =>
    group(inputsOf(character), key)
      .rows.filter((row) => !row.checked && !row.disabled)
      .map((row) => row.ref.split('/')[1]);

  it('offers each improved cantrip only the cantrips it fits', async () => {
    const bare = await warlock(5, ['eldritch-blast', 'chill-touch', 'mage-hand']);
    const held = taking(
      bare, 'invocation', 'agonizing-blast', 'eldritch-spear', 'repelling-blast',
    );
    expect(freeRefs(held, 'agonizing-blast').sort()).toEqual(['chill-touch', 'eldritch-blast']);
    // Chill Touch has a range of Touch.
    expect(freeRefs(held, 'eldritch-spear')).toEqual(['eldritch-blast']);
    expect(freeRefs(held, 'repelling-blast').sort()).toEqual(['chill-touch', 'eldritch-blast']);
  });

  it('refuses an invocation that has no cantrip to improve', async () => {
    const bare = await warlock(2, ['mage-hand', 'minor-illusion']);
    const row = group(inputsOf(bare), 'invocation').rows.find(
      (entry) => entry.ref === srd('agonizing-blast'),
    )!;
    expect(row.disabled).toBe(true);
    expect(row.note).toContain('a cantrip that deals damage');
    expect(press(inputsOf(bare), 'invocation', row)).toBeNull();
  });

  it('takes an invocation once more for each other cantrip, and no further', async () => {
    const bare = await warlock(5, ['eldritch-blast', 'chill-touch', 'mage-hand']);
    const twice = taking(bare, 'invocation', 'agonizing-blast', 'agonizing-blast');
    const both = taking(twice, 'agonizing-blast', 'chill-touch', 'eldritch-blast');
    const rows = group(inputsOf(both), 'invocation').rows.filter(
      (row) => row.ref === srd('agonizing-blast'),
    );
    expect(names(rows, true)).toEqual([
      'Agonizing Blast (Chill Touch)',
      'Agonizing Blast (Eldritch Blast)',
    ]);
    // Two damaging cantrips, so there is nothing for a third copy.
    expect(names(rows, false)).toEqual([]);

    const single = taking(bare, 'invocation', 'armor-of-shadows');
    const armor = group(inputsOf(single), 'invocation').rows.filter(
      (row) => row.ref === srd('armor-of-shadows'),
    );
    expect(armor).toHaveLength(1);
  });

  it('gives up the cantrip of the copy that goes and keeps the other', async () => {
    const bare = await warlock(5, ['eldritch-blast', 'chill-touch']);
    const twice = taking(bare, 'invocation', 'agonizing-blast', 'agonizing-blast');
    const both = taking(twice, 'agonizing-blast', 'chill-touch', 'eldritch-blast');
    const inputs = inputsOf(both);
    const first = group(inputs, 'invocation').rows.find(
      (row) => row.name === 'Agonizing Blast (Chill Touch)',
    )!;
    const left = { ...both, featureChoices: press(inputs, 'invocation', first)! };
    expect(picked(left, 'agonizing-blast')).toEqual([[1, 'eldritch-blast']]);
    expect(picked(left, 'invocation')).toHaveLength(1);
  });

  it('adds Charisma and reach to the picked cantrip only', async () => {
    const bare = await warlock(5, ['eldritch-blast', 'poison-spray']);
    const held = taking(bare, 'invocation', 'agonizing-blast', 'eldritch-spear');
    const chosen = taking(
      taking(held, 'agonizing-blast', 'eldritch-blast'), 'eldritch-spear', 'eldritch-blast',
    );
    const before = (await loadSheet(world.port, (await world.stored(bare)).uuid))!;
    const after = (await loadSheet(world.port, (await world.stored(chosen)).uuid))!;
    const damage = (sheet: typeof after, slug: string) => {
      const spell = sheet.spells.find((entry) => entry.ref === srd(slug))!;
      const action = sheet.actions.find((entry) => entry.ref === spellActionRef(spell))!;
      const step = action.steps.find((entry) => entry.damage.length > 0)!;
      const env = {
        t,
        render: (value: Parameters<typeof renderDisplay>[1]) => renderDisplay(EN, value),
        now: () => 0,
        random: () => 0,
        why: null,
      };
      const spent = { turn: new Set<number>(), rest: new Set<number>() };
      return damageOutcome(sheet, action, step, spent, env).entries[0].total ?? 0;
    };
    const charisma = Math.floor(
      (effectiveAbilityScore(after.character, 'CHA', liveEffects(after)) - 10) / 2,
    );
    expect(charisma).toBeGreaterThan(0);
    expect(damage(after, 'eldritch-blast')).toBe(damage(before, 'eldritch-blast') + charisma);
    expect(damage(after, 'poison-spray')).toBe(damage(before, 'poison-spray'));

    const range = (slug: string) => after.spells.find((spell) => spell.ref === srd(slug))?.range;
    // 120 feet and 30 more for each of five Warlock levels.
    expect(range('eldritch-blast')).toBe('270 feet');
    expect(range('poison-spray')).toBe('30 feet');

    const feature = after.features.find((entry) => entry.ref === INVOCATIONS)!;
    expect(featureDetailLine(after, feature, t)).toContain('Agonizing Blast (Eldritch Blast)');
  });

  it('gives an Origin feat for each Lessons of the First Ones, never one it has', async () => {
    const bare = await warlock(2, ['eldritch-blast']);
    const background = bare.originFeats.map((entry) => entry.feat.split('/')[1]);
    const lessons = 'lessons-of-the-first-ones';
    const held = taking(bare, 'invocation', lessons, lessons);
    const free = freeRefs(held, lessons);
    const repeatable = world.sources.content.feats!
      .filter((feat) => feat.repeatable)
      .map((feat) => feat.ref.split('/')[1]);
    for (const feat of background.filter((slug) => !repeatable.includes(slug))) {
      expect(free).not.toContain(feat);
    }
    const chosen = taking(held, lessons, free[0]);
    expect(chosen.originFeats.map((entry) => entry.feat)).toContain(srd(free[0]));
    expect(freeRefs(chosen, lessons)).not.toContain(free[0]);
  });

  it('puts three cantrips and two rituals of any class in the book, and changes them on a rest', async () => {
    const bare = await warlock(1, ['eldritch-blast', 'chill-touch']);
    const tome = taking(bare, 'invocation', 'pact-of-the-tome');
    expect(group(inputsOf(tome), 'tome-cantrips').title).toBe('Pact of the Tome · Cantrip');
    const rituals = freeRefs(tome, 'tome-rituals');
    expect(rituals).toContain('detect-magic');
    expect(rituals).not.toContain('magic-missile');
    expect(rituals).not.toContain('augury');
    expect(freeRefs(tome, 'tome-cantrips')).not.toContain('eldritch-blast');
    // The Acolyte has these from Magic Initiate.
    expect(freeRefs(tome, 'tome-cantrips')).not.toContain('light');

    const book = taking(
      taking(tome, 'tome-cantrips', 'guidance', 'fire-bolt', 'druidcraft'),
      'tome-rituals', 'detect-magic', 'alarm',
    );
    const saved = await world.stored(book);
    const sheet = (await loadSheet(world.port, saved.uuid))!;
    for (const slug of ['guidance', 'fire-bolt', 'druidcraft', 'detect-magic', 'alarm']) {
      const spell = sheet.spells.find((entry) => entry.ref === srd(slug));
      expect(spell?.classRef, slug).toBe(srd('warlock'));
    }
    expect(restChangeMoments(sheet)).toEqual(['short_rest', 'long_rest']);

    const store = createRestChangeStore(world.api, saved.uuid, t, 'short_rest');
    await store.load();
    for (const [key, out, into] of [
      ['tome-cantrips', 'guidance', 'dancing-lights'],
      ['tome-cantrips', 'druidcraft', 'sacred-flame'],
      ['tome-rituals', 'alarm', 'identify'],
    ]) {
      for (const slug of [out, into]) {
        const inputs = store.view()!.choices[0];
        const row = group(inputs, key).rows.find((one) => one.ref === srd(slug))!;
        store.setFeatureChoices(press(inputs, key, row)!);
      }
    }
    const uuid = await store.save();
    expect(store.state().failure).toBeNull();
    const rested = (await loadSheet(world.port, uuid!))!;
    const refs = rested.spells.map((spell) => spell.ref);
    expect(refs).toEqual(
      expect.arrayContaining(['dancing-lights', 'sacred-flame', 'fire-bolt', 'identify'].map(srd)),
    );
    expect(refs).not.toContain(srd('guidance'));
    expect(refs).not.toContain(srd('alarm'));
  });

  it('asks on a level only for what the new invocation opens', async () => {
    const bare = await warlock(4, ['eldritch-blast', 'chill-touch', 'mage-hand']);
    const saved = await world.stored(
      taking(
        taking(bare, 'invocation', 'agonizing-blast', 'armor-of-shadows', 'pact-of-the-blade'),
        'agonizing-blast', 'eldritch-blast',
      ),
    );
    const store = createLevelUpStore(world.api, saved.uuid, t);
    await store.load();
    const section = () => {
      const { context, choices } = store.state();
      return levelUpView(context!, choices, t)!.choiceSections[0];
    };
    expect(groupsOf(section()).map((entry) => entry.key)).toEqual(['invocation']);

    const again = group(section(), 'invocation').rows.find(
      (row) => row.ref === srd('agonizing-blast') && !row.checked,
    )!;
    store.setFeatureChoices(press(section(), 'invocation', again)!);
    const rows = group(section(), 'agonizing-blast').rows;
    const kept = rows.find((row) => row.ref === srd('eldritch-blast'))!;
    expect([kept.checked, kept.disabled]).toEqual([true, true]);
    expect(rows.find((row) => row.ref === srd('chill-touch'))?.disabled).toBe(false);
  });

  it('counts the same invocation for another cantrip as the one replaced', async () => {
    const bare = await warlock(4, ['eldritch-blast', 'chill-touch']);
    const saved = await world.stored(
      taking(
        taking(bare, 'invocation', 'agonizing-blast', 'armor-of-shadows', 'pact-of-the-blade'),
        'agonizing-blast', 'eldritch-blast',
      ),
    );
    const store = createLevelUpStore(world.api, saved.uuid, t);
    await store.load();
    const section = () => {
      const { context, choices } = store.state();
      return levelUpView(context!, choices, t)!.choiceSections[0];
    };
    const turn = (key: string, slug: string, checked: boolean) => {
      const row = group(section(), key).rows.find(
        (one) => one.ref === srd(slug) && one.checked !== checked,
      )!;
      store.setFeatureChoices(press(section(), key, row)!);
    };
    turn('invocation', 'agonizing-blast', false);
    turn('invocation', 'agonizing-blast', true);
    turn('agonizing-blast', 'chill-touch', true);
    const other = group(section(), 'invocation').rows.find(
      (row) => row.ref === srd('armor-of-shadows'),
    )!;
    expect(other.disabled).toBe(true);
  });

  it('fills the book of a Warlock built at random', async () => {
    let seed = 1;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const species = await world.api.getSpeciesDetail(srd('dwarf'));
    for (let tries = 0; tries < 200; tries += 1) {
      const result = quickBuildCharacter(
        {
          uuid: crypto.randomUUID(),
          name: 'Random',
          classRef: srd('warlock'),
          speciesRef: srd('dwarf'),
          variantRef: null,
          random,
        },
        {
          classes: world.sources.classes,
          content: world.sources.content,
          options: world.sources.classOptions[srd('warlock')],
          species,
          spellLists: world.sources.classOptions,
        },
      )!;
      if (!result.character.invocations.includes(srd('pact-of-the-tome'))) continue;
      const { character } = result;
      const built = projectChoices(character, character.featureChoices, world.sources);
      const saved = await world.stored(built);
      expect(picked(saved, 'tome-cantrips')).toHaveLength(3);
      expect(picked(saved, 'tome-rituals')).toHaveLength(2);
      const sheet = (await loadSheet(world.port, saved.uuid))!;
      const refs = sheet.spells.map((spell) => spell.ref);
      for (const [, slug] of [...picked(saved, 'tome-cantrips'), ...picked(saved, 'tome-rituals')]) {
        expect(refs.filter((ref) => ref === srd(String(slug))), String(slug)).toHaveLength(1);
      }
      return;
    }
    throw new Error('no build took the book');
  });
});
