import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { deriveSheet, effectiveAbilityScore, liveEffects } from '../characters/derive';
import { quickBuildCharacter } from '../characters/quickBuild';
import { saveCharacter } from '../characters/saveCharacter';
import { damageOutcome, type RollEnv } from '../characters/sheetOutcomes';
import { primaryStep, resolveStep } from '../characters/sheetPlay';
import { WEAPON_DAMAGE } from '../characters/sheetText';
import { toCombatSave } from '../characters/sheetSave';
import { spellActionRef } from '../characters/actions';
import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import {
  getSpeciesDetail,
  listClasses,
  listClassOptions,
  listCreationContent,
} from '../db/repositories/creation-choices';
import { loadSheet, saveCombatState } from '../db/repositories/sheet';
import { renderDisplay, translate } from '../i18n/messages';
import { EN } from '../i18n/en';
import type {
  Character,
  CharacterFeatureChoice,
  CharacterFeatureChoicePayload,
} from '../models/Character';
import type { SheetData } from '../models/Sheet';
import { NodeSqlitePort } from '../testing/node-sqlite.port';
import { ensureSrdContent } from './ensureSrdContent';

const srd = (slug: string) => `srd-5.2.1/${slug}`;
const env: RollEnv = {
  t: (message) => translate(EN, message),
  render: (value) => renderDisplay(EN, value),
  now: () => Date.parse('2026-01-01T00:00:00Z'),
  random: () => 0,
  why: null,
};
const unspent = { turn: new Set<number>(), rest: new Set<number>() };

const pick = (
  feature: string,
  choiceKey: string,
  payload: CharacterFeatureChoicePayload,
  pickNo = 1,
): CharacterFeatureChoice => ({ feature: srd(feature), choiceKey, pickNo, payload });

const option = (feature: string, choiceKey: string, chosen: string) =>
  pick(feature, choiceKey, { feature: srd(chosen) });

/** Rules the shipped pack states in fields: each one is read back from a saved
 *  character's sheet, the way the player meets it. */
describe('the SRD rules on a sheet', () => {
  let port: NodeSqlitePort;

  beforeAll(async () => {
    port = new NodeSqlitePort();
    await port.open();
    await runMigrations(port, MIGRATIONS);
    await ensureSrdContent(port);
  });

  afterAll(async () => {
    await port.close();
  });

  async function sheetOf(
    classSlug: string,
    level: number,
    subclass: string | null,
    change: (character: Character) => Partial<Character> = () => ({}),
    species = 'dwarf',
  ): Promise<SheetData> {
    const result = quickBuildCharacter(
      {
        uuid: crypto.randomUUID(),
        name: 'Rules',
        classRef: srd(classSlug),
        speciesRef: srd(species),
        backgroundRef: srd('soldier'),
      },
      {
        classes: await listClasses(port),
        content: await listCreationContent(port),
        options: await listClassOptions(port, srd(classSlug)),
        species: await getSpeciesDetail(port, srd(species)),
      },
    );
    if (result === null) throw new Error(`${classSlug} did not build`);
    const character = result.character;
    character.classes = [
      { class: srd(classSlug), level, subclass: subclass === null ? null : srd(subclass) },
    ];
    Object.assign(character, change(character));
    await saveCharacter(port, character);
    const sheet = await loadSheet(port, character.uuid);
    if (sheet === undefined) throw new Error('the sheet did not load');
    return sheet;
  }

  const adding =
    (...choices: CharacterFeatureChoice[]) =>
    (character: Character) => ({ featureChoices: [...character.featureChoices, ...choices] });

  const prepared = (sheet: SheetData) =>
    sheet.spells.filter((spell) => spell.granted || spell.prepared).map((spell) => spell.ref.split('/')[1]);

  const resistances = (sheet: SheetData) =>
    liveEffects(sheet).flatMap((effect) => effect.damageModifiers.map((row) => row.damageType));

  const spellDamage = (sheet: SheetData, slug: string) => {
    const spell = sheet.spells.find((entry) => entry.ref === srd(slug));
    if (spell === undefined) throw new Error(`no ${slug}`);
    const action = sheet.actions.find((entry) => entry.ref === spellActionRef(spell));
    const step = action?.steps.find((entry) => entry.damage.length > 0);
    if (action === undefined || step === undefined) throw new Error(`${slug} rolls nothing`);
    return damageOutcome(sheet, action, step, unspent, env).entries[0].total;
  };

  it('prepares the Life Domain spells by Cleric level', async () => {
    const third = prepared(await sheetOf('cleric', 3, 'life-domain'));
    const ninth = prepared(await sheetOf('cleric', 9, 'life-domain'));

    expect(third).toEqual(
      expect.arrayContaining(['aid', 'bless', 'cure-wounds', 'lesser-restoration']),
    );
    expect(third).not.toContain('revivify');
    expect(ninth).toEqual(
      expect.arrayContaining(['revivify', 'death-ward', 'greater-restoration']),
    );
  });

  it('prepares the Oath, Patron and Druidic spells', async () => {
    expect(prepared(await sheetOf('paladin', 17, 'oath-of-devotion'))).toEqual(
      expect.arrayContaining(['shield-of-faith', 'zone-of-truth', 'commune']),
    );
    expect(prepared(await sheetOf('warlock', 5, 'fiend-patron'))).toEqual(
      expect.arrayContaining(['command', 'fireball']),
    );
    expect(prepared(await sheetOf('druid', 1, null))).toContain('speak-with-animals');
    expect(prepared(await sheetOf('bard', 20, null))).toEqual(
      expect.arrayContaining(['power-word-heal', 'power-word-kill']),
    );
  });

  it('prepares the spells of the chosen land only, and its resistance from level 10', async () => {
    const polar = adding(
      option('circle-of-the-land-circle-of-the-land-spells', 'land', 'circle-land-polar'),
    );
    const young = await sheetOf('druid', 5, 'circle-of-the-land', polar);
    const old = await sheetOf('druid', 10, 'circle-of-the-land', polar);

    expect(prepared(young)).toEqual(expect.arrayContaining(['ray-of-frost', 'sleet-storm']));
    expect(prepared(young)).not.toContain('fireball');
    expect(prepared(young)).not.toContain('ice-storm');
    expect(resistances(young)).not.toContain('cold');
    expect(resistances(old)).toContain('cold');
    expect(resistances(old)).not.toContain('fire');
  });

  it('gives a Dwarf Resistance to Poison', async () => {
    expect(resistances(await sheetOf('fighter', 1, null))).toContain('poison');
  });

  it('raises both capstone scores by four, to a maximum of 25', async () => {
    const before = await sheetOf('barbarian', 19, null);
    const after = await sheetOf('barbarian', 20, null);
    const score = (sheet: SheetData, ability: 'STR' | 'CON' | 'DEX') =>
      effectiveAbilityScore(sheet.character, ability, liveEffects(sheet));

    expect(score(after, 'STR')).toBe(score(before, 'STR') + 4);
    expect(score(after, 'CON')).toBe(score(before, 'CON') + 4);
    expect(score(after, 'DEX')).toBe(score(before, 'DEX'));
  });

  it('flies only while the wings are out, at 60 feet', async () => {
    const sheet = await sheetOf('sorcerer', 14, 'draconic-sorcery');
    const wings = sheet.actions.find((action) => action.key === 'dragon-wings');
    const flying = (state: SheetData) =>
      deriveSheet(state).speeds.find((speed) => speed.kind === 'fly')?.value;

    expect(wings?.activation).toBe('bonus_action');
    expect(wings?.costs).toMatchObject([{ kind: 'resource', resource: srd('dragon-wings') }]);
    expect(flying(sheet)).toBeUndefined();
    const play = wings === undefined ? null : primaryStep(wings);
    const result = play === null ? null : resolveStep(sheet, play, 'normal', unspent, env);
    if (result === null) throw new Error('the wings did not open');
    const opened = result.commit(sheet);
    await saveCombatState(port, sheet.character.uuid, toCombatSave(opened));
    const reloaded = await loadSheet(port, sheet.character.uuid);
    if (reloaded === undefined) throw new Error('the sheet did not load');
    expect(flying(reloaded)).toBe(60);
  });

  it('adds Charisma to spells of the chosen element only', async () => {
    const chosen = option(
      'draconic-sorcery-elemental-affinity',
      'element',
      'elemental-affinity-fire',
    );
    const withFire = (character: Character) => ({
      ...adding(chosen)(character),
      cantrips: [srd('fire-bolt'), srd('ray-of-frost')].map((spell) => ({
        spell,
        class: srd('sorcerer'),
      })),
    });
    const plain = await sheetOf('sorcerer', 5, 'draconic-sorcery', withFire);
    const affine = await sheetOf('sorcerer', 6, 'draconic-sorcery', withFire);

    const charisma = Math.floor(
      (effectiveAbilityScore(affine.character, 'CHA', liveEffects(affine)) - 10) / 2,
    );
    expect(resistances(affine)).toContain('fire');
    expect(spellDamage(affine, 'fire-bolt')).toBe(
      (spellDamage(plain, 'fire-bolt') ?? 0) + charisma,
    );
    expect(spellDamage(affine, 'ray-of-frost')).toBe(spellDamage(plain, 'ray-of-frost'));
  });

  it('doubles Divine Strike at Cleric level 14', async () => {
    const strike = adding(option('cleric-blessed-strikes', 'strike', 'divine-strike'));
    const dice = async (level: number) =>
      liveEffects(await sheetOf('cleric', level, null, strike)).flatMap((effect) =>
        effect.rollModifiers
          .filter((row) => row.scope === 'weapon_damage' && row.kind === 'dice')
          .map((row) => row.dice),
      );

    expect(await dice(7)).toEqual(['1d8']);
    expect(await dice(14)).toEqual(['2d8']);
  });

  it('offers the Colossus Slayer roll only to the Hunter who chose it', async () => {
    const prey = (chosen: string) => adding(option('hunter-hunter-s-prey', 'prey', chosen));
    const slayer = await sheetOf('ranger', 3, 'hunter', prey('colossus-slayer'));
    const breaker = await sheetOf('ranger', 3, 'hunter', prey('horde-breaker'));
    const has = (sheet: SheetData) =>
      sheet.actions.some((action) => action.key === 'colossus-slayer');

    expect(has(slayer)).toBe(true);
    expect(has(breaker)).toBe(false);
    const roll = slayer.actions.find((action) => action.key === 'colossus-slayer');
    expect(roll?.steps[0].damage).toEqual([{ dice: '1d8', type: WEAPON_DAMAGE }]);
  });

  it('casts the Magic Initiate spell free once, then with a slot, by the chosen ability', async () => {
    const feat = 'magic-initiate-wizard';
    const sheet = await sheetOf('cleric', 1, null, (character) => ({
      originFeats: [{ feat: srd(feat), origin: 'background' }],
      featureChoices: [
        ...character.featureChoices,
        pick(feat, 'cantrips', { spell: srd('fire-bolt') }),
        pick(feat, 'cantrips', { spell: srd('light') }, 2),
        pick(feat, 'spell', { spell: srd('magic-missile') }),
        pick(feat, 'casting-ability', { ability: 'INT' }),
      ],
    }));
    const missile = sheet.actions.find((action) => action.ref.includes('magic-missile'));
    const bolt = sheet.actions.find((action) => action.ref.includes('fire-bolt'));

    expect(missile?.costs).toMatchObject([{ kind: 'resource', resource: srd(feat) }]);
    expect(missile?.slotCost).toMatchObject({ kind: 'spell_slot', level: 1 });
    expect(bolt?.costs).toEqual([]);
    expect(bolt?.steps.find((step) => step.kind === 'attack')?.ability).toBe('INT');
  });

  it('applies the fighting styles', async () => {
    const styled = (feat: string) => (character: Character) => ({
      items: [
        { item: srd('chain-mail'), quantity: 1, equipped: true, attuned: false },
        { item: srd('longbow'), quantity: 1, equipped: true, attuned: false },
      ],
      grantPicks: character.grantPicks.map((grant) => {
        if (grant.feat === null) return grant;
        return { ...grant, feat: srd(feat) };
      }),
    });
    const defense = await sheetOf('fighter', 1, null, styled('defense'));
    const archery = await sheetOf('fighter', 1, null, styled('archery'));

    expect(deriveSheet(defense).armourClass).toBe(17);
    expect(deriveSheet(archery).armourClass).toBe(16);
    const modifiers = liveEffects(archery).flatMap((effect) => effect.rollModifiers);
    expect(modifiers).toContainEqual(
      expect.objectContaining({ scope: 'weapon_attack', amount: 2, weaponRange: 'ranged' }),
    );
  });

  it('names what heavy and hide armour ask for', async () => {
    const { items } = await listCreationContent(port);
    const armour = (slug: string) => items.find((item) => item.ref === srd(slug))?.armour;

    expect(armour('hide-armor')).toMatchObject({ type: 'medium', baseAc: 12, maxDexBonus: 2 });
    expect(armour('ring-mail')?.strength ?? null).toBeNull();
    expect(armour('chain-mail')?.strength).toBe(13);
    expect(armour('splint-armor')?.strength).toBe(15);
    expect(armour('plate-armor')?.strength).toBe(15);
  });

  it('lets a Thief climb and attune to a fourth item', async () => {
    const thief = await sheetOf('rogue', 3, 'thief');
    const { speeds } = deriveSheet(thief);
    const walk = speeds.find((speed) => speed.kind === 'walk')?.value;

    expect(speeds.find((speed) => speed.kind === 'climb')?.value).toBe(walk);
    const rogue = (await listClasses(port)).find((entry) => entry.ref === srd('rogue'));
    const magic = rogue?.subclasses
      .find((entry) => entry.ref === srd('thief'))
      ?.features?.find((entry) => entry.ref === srd('thief-use-magic-device'));
    expect(magic?.attunementMax).toBe(4);
  });

  it('brings Signature Spells back on either rest', async () => {
    const wizard = await sheetOf('wizard', 20, null);
    const pool = wizard.resources.find((entry) => entry.ref === srd('signature-spells'));

    expect(pool?.recovery.map((entry) => entry.event).sort()).toEqual(['long_rest', 'short_rest']);
  });

  it('prices the components a pouch cannot replace', async () => {
    const costs = await port.all<{ slug: string; cost: number }>(
      `SELECT slug, material_cost_cp AS cost FROM spell
        WHERE slug IN ('revivify', 'warding-bond', 'fireball') ORDER BY slug`,
    );

    expect(costs).toEqual([
      { slug: 'fireball', cost: 0 },
      { slug: 'revivify', cost: 30000 },
      { slug: 'warding-bond', cost: 10000 },
    ]);
  });

  it('adds Wisdom to the two skills of the Magician and the Thaumaturge', async () => {
    const scores = async (slug: string, feature: string, chosen: string, wisdom: number) => {
      const sheet = await sheetOf(slug, 1, null, (character) => ({
        featureChoices: [option(feature, 'order', chosen)],
        abilities: character.abilities.map((entry) => {
          if (entry.ability === 'WIS') return { ...entry, base: wisdom };
          return entry;
        }),
        backgroundAsi: [],
      }));
      const skills = deriveSheet(sheet).skills;
      return ['arcana', 'history', 'nature', 'religion'].map(
        (skill) => skills.find((entry) => entry.ref === srd(skill))!.modifier,
      );
    };
    /** What the order adds over the class's other one. */
    const added = async (slug: string, feature: string, chosen: string, other: string, wisdom: number) => {
      const plain = await scores(slug, feature, other, wisdom);
      return (await scores(slug, feature, chosen, wisdom)).map((total, at) => total - plain[at]);
    };

    const magician = ['druid-primal-order-magician', 'druid-primal-order-warden'] as const;
    const thaumaturge = [
      'cleric-divine-order-thaumaturge',
      'cleric-divine-order-protector',
    ] as const;
    expect(await added('druid', 'druid-primal-order', ...magician, 16)).toEqual([3, 0, 3, 0]);
    expect(await added('cleric', 'cleric-divine-order', ...thaumaturge, 16)).toEqual([3, 0, 0, 3]);
    // "(minimum of +1)"
    expect(await added('druid', 'druid-primal-order', ...magician, 8)).toEqual([1, 0, 1, 0]);
  });

  it('gives the potent Cleric twice Wisdom in Temporary Hit Points from level 14', async () => {
    const potent = adding(option('cleric-blessed-strikes', 'strike', 'cleric-potent-spellcasting'));
    const vitality = (sheet: SheetData) =>
      sheet.actions.find((action) => action.key.endsWith('vitality'));

    expect(vitality(await sheetOf('cleric', 13, null, potent))).toBeUndefined();
    const sheet = await sheetOf('cleric', 14, null, potent);
    const action = vitality(sheet)!;
    const wisdom = Math.floor((effectiveAbilityScore(sheet.character, 'WIS') - 10) / 2);
    const after = resolveStep(sheet, primaryStep(action)!, 'normal', unspent, env)!.commit(sheet);
    expect(after.character.hp.temp).toBe(wisdom * 2);
  });

  it('reaches 300 feet further with Druid cantrips from level 15', async () => {
    const fury = adding(option('druid-elemental-fury', 'fury', 'druid-potent-spellcasting'));
    const range = async (level: number, slug: string) => {
      const sheet = await sheetOf('druid', level, null, (character) => ({
        ...fury(character),
        cantrips: ['guidance', 'poison-spray'].map((spell) => ({
          spell: srd(spell),
          class: srd('druid'),
        })),
      }));
      return sheet.spells.find((spell) => spell.ref === srd(slug))?.range;
    };

    expect(await range(14, 'poison-spray')).toBe('30 feet');
    expect(await range(15, 'poison-spray')).toBe('330 feet');
    expect(await range(15, 'guidance')).toBe('Touch');
  });

  it('casts the Blessed Warrior cantrips as a Paladin', async () => {
    const sheet = await sheetOf('paladin', 2, null, (character) => ({
      grantPicks: [
        ...character.grantPicks,
        {
          class: srd('paladin'),
          level: 2,
          kind: 'fighting_style',
          pickNo: 1,
          feat: srd('blessed-warrior'),
          item: null,
        },
      ],
      featureChoices: [
        ...character.featureChoices,
        pick('blessed-warrior', 'cantrips', { spell: srd('sacred-flame') }),
        pick('blessed-warrior', 'cantrips', { spell: srd('guidance') }, 2),
      ],
    }));
    const flame = sheet.spells.find((spell) => spell.ref === srd('sacred-flame'));

    expect(flame?.classRef).toBe(srd('paladin'));
  });

  it('resists the damage type of Fiendish Resilience', async () => {
    const chosen = adding(
      option('fiend-patron-fiendish-resilience', 'damage-type', 'fiendish-resilience-cold'),
    );
    expect(resistances(await sheetOf('warlock', 10, 'fiend-patron', chosen))).toContain('cold');
    expect(resistances(await sheetOf('warlock', 10, 'fiend-patron'))).not.toContain('cold');
  });
});
