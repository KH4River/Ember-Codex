import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import {
  getSpeciesDetail,
  listClassOptions,
  listClasses,
  listCreationContent,
} from '../db/repositories/creation-choices';
import type { ClassChoice, FeatureDetail } from '../models/Character';
import { NodeSqlitePort } from '../testing/node-sqlite.port';
import { exportPack } from '../packs/exportPack';
import { ensureSrdContent } from './ensureSrdContent';
import { SRD_PACK_JSON } from './srdPack';

/** The shipped pack is generated, so this file is the guard that a
 *  regeneration cannot quietly drop a collection the creation steps read. */
describe('the SRD pack the app ships', () => {
  let port: NodeSqlitePort;
  let classes: ClassChoice[];

  beforeEach(async () => {
    port = new NodeSqlitePort();
    await port.open();
    await runMigrations(port, MIGRATIONS);
    await ensureSrdContent(port);
    classes = await listClasses(port);
  });

  afterEach(async () => {
    await port.close();
  });

  const classChoice = (slug: string): ClassChoice => {
    const found = classes.find((entry) => entry.ref === `srd-5.2.1/${slug}`);
    if (found === undefined) throw new Error(`no SRD class ${slug}`);
    return found;
  };

  const feature = (features: readonly FeatureDetail[], name: string): FeatureDetail => {
    const found = features.find((entry) => entry.name === name);
    if (found === undefined) throw new Error(`no feature ${name}`);
    return found;
  };

  const optionCount = (features: readonly FeatureDetail[], name: string): number => {
    const choice = feature(features, name).choices?.[0];
    if (choice === undefined) throw new Error(`${name} declares no choice`);
    return choice.options.length;
  };

  it('keeps the species trait pools', async () => {
    const human = await getSpeciesDetail(port, 'srd-5.2.1/human');
    const elf = await getSpeciesDetail(port, 'srd-5.2.1/elf');
    if (human === null || elf === null) throw new Error('a species is missing');

    expect(optionCount(human.features, 'Skillful')).toBe(18);
    expect(optionCount(human.features, 'Versatile')).toBe(6);
    expect(optionCount(elf.features, 'Keen Senses')).toBe(3);
  });

  it('keeps both orders at two children and Rogue Expertise at 2/4', () => {
    const cleric = classChoice('cleric');
    const druid = classChoice('druid');
    const rogue = classChoice('rogue');

    expect(optionCount(cleric.features ?? [], 'Divine Order')).toBe(2);
    expect(optionCount(druid.features ?? [], 'Primal Order')).toBe(2);
    expect(optionCount(rogue.features ?? [], 'Expertise')).toBe(0);

    const expertise = feature(rogue.features ?? [], 'Expertise').choices?.[0];
    expect(expertise?.counts).toEqual([
      { level: 1, count: 2 },
      { level: 6, count: 4 },
    ]);
  });

  it("lets Thieves' Cant name one language", () => {
    const rogue = classChoice('rogue');

    expect(optionCount(rogue.features ?? [], "Thieves' Cant")).toBe(1);
  });

  it('keeps the prepared totals flat and the Wizard book growing', () => {
    const prepared = (slug: string, level: number): number =>
      classChoice(slug).preparedCounts.find((row) => row.level === level)
        ?.maxPrepared ?? -1;

    expect(prepared('cleric', 1)).toBe(4);
    expect(prepared('wizard', 1)).toBe(4);
    expect(prepared('bard', 1)).toBe(4);
    expect(prepared('sorcerer', 1)).toBe(2);
    expect(prepared('wizard', 2)).toBe(5);

    const spellcasting = feature(classChoice('wizard').features ?? [], 'Spellcasting');
    const book = spellcasting.choices?.[0];
    expect(book?.counts?.find((row) => row.level === 1)?.count).toBe(6);
    expect(book?.counts?.find((row) => row.level === 2)?.count).toBe(8);
  });

  it('ships the class and background packages', async () => {
    const content = await listCreationContent(port);

    expect(
      content.startingEquipment.filter((entry) => entry.ownerKind === 'class'),
    ).toHaveLength(25);
    expect(
      content.startingEquipment.filter((entry) => entry.ownerKind === 'background'),
    ).toHaveLength(8);
  });

  it('offers the Warlock the invocation list the SRD prints', async () => {
    const options = await listClassOptions(port, 'srd-5.2.1/warlock');

    expect(options.invocations ?? []).toHaveLength(28);
  });

  it('stores the uses the SRD tables print, not a manual number', async () => {
    const levels = await port.all<{
      slug: string;
      level: number;
      max: number;
    }>(
      `SELECT r.slug AS slug, m.class_level AS level, m.max_uses AS max
         FROM resource_max_by_level m
         JOIN resource r ON r.id = m.resource_id
        ORDER BY r.slug, m.class_level`,
    );
    const rowsFor = (slug: string): number[][] =>
      levels
        .filter((entry) => entry.slug === slug)
        .map((entry) => [entry.level, entry.max]);

    expect(rowsFor('second-wind')).toEqual([
      [1, 2],
      [4, 3],
      [10, 4],
    ]);
    expect(rowsFor('rage')).toEqual([
      [1, 2],
      [3, 3],
      [6, 4],
      [12, 5],
      [17, 6],
    ]);
    expect(rowsFor('channel-divinity')).toEqual([
      [2, 2],
      [6, 3],
      [18, 4],
    ]);
    expect(rowsFor('wild-shape')).toEqual([
      [2, 2],
      [6, 3],
      [17, 4],
    ]);
    expect(rowsFor('action-surge')).toEqual([
      [2, 1],
      [17, 2],
    ]);

    const bard = await port.get<{ max_minimum: number | null }>(
      "SELECT max_minimum FROM resource WHERE slug = 'bardic-inspiration'",
    );
    expect(bard?.max_minimum).toBe(1);
  });

  it('starts Rage as a one-minute window that spends its own pool', async () => {
    const action = await port.get<{
      activation: string;
      effect_slug: string | null;
      duration_kind: string | null;
      duration_amount: number | null;
    }>(
      `SELECT a.activation, e.slug AS effect_slug,
              d.kind AS duration_kind, d.amount AS duration_amount
         FROM ability_action a
         JOIN feature f ON f.id = a.feature_id
         LEFT JOIN ability_action_step st ON st.action_id = a.id AND st.step_no = 1
         LEFT JOIN effect e ON e.id = st.effect_id
         LEFT JOIN duration d ON d.id = st.duration_id
        WHERE f.slug = 'barbarian-rage' AND a.slug = 'rage'`,
    );
    expect(action).toEqual({
      activation: 'bonus_action',
      effect_slug: 'rage',
      duration_kind: 'minutes',
      duration_amount: 1,
    });

    const cost = await port.get<{ kind: string; resource_slug: string | null }>(
      `SELECT c.kind, r.slug AS resource_slug
         FROM ability_action_cost c
         LEFT JOIN resource r ON r.id = c.resource_id
        WHERE c.action_id = (SELECT a.id
                               FROM ability_action a
                               JOIN feature f ON f.id = a.feature_id
                              WHERE f.slug = 'barbarian-rage' AND a.slug = 'rage')`,
    );
    expect(cost).toEqual({ kind: 'resource', resource_slug: 'rage' });

    const rolls = await port.all<{ scope: string; ability: string | null; kind: string }>(
      `SELECT s.code AS scope, a.code AS ability, m.kind
         FROM effect_roll_modifier m
         JOIN roll_scope s ON s.id = m.scope_id
         LEFT JOIN ability a ON a.id = m.ability_id
        WHERE m.effect_id = (SELECT id FROM effect WHERE slug = 'rage')
        ORDER BY s.code`,
    );
    expect(rolls).toEqual([
      { scope: 'ability_check', ability: 'STR', kind: 'advantage' },
      { scope: 'save', ability: 'STR', kind: 'advantage' },
      { scope: 'weapon_damage', ability: 'STR', kind: 'flat' },
    ]);
  });

  it('starts Innate Sorcery as a one-minute spell DC and attack window', async () => {
    const action = await port.get<{
      activation: string;
      effect_slug: string | null;
      duration_kind: string | null;
      duration_amount: number | null;
    }>(
      `SELECT a.activation, e.slug AS effect_slug,
              d.kind AS duration_kind, d.amount AS duration_amount
         FROM ability_action a
         JOIN feature f ON f.id = a.feature_id
         LEFT JOIN ability_action_step st ON st.action_id = a.id AND st.step_no = 1
         LEFT JOIN effect e ON e.id = st.effect_id
         LEFT JOIN duration d ON d.id = st.duration_id
        WHERE f.slug = 'sorcerer-innate-sorcery' AND a.slug = 'innate-sorcery'`,
    );
    expect(action).toEqual({
      activation: 'bonus_action',
      effect_slug: 'innate-sorcery',
      duration_kind: 'minutes',
      duration_amount: 1,
    });

    const rolls = await port.all<{ scope: string; kind: string; amount: number }>(
      `SELECT s.code AS scope, m.kind, m.amount
         FROM effect_roll_modifier m
         JOIN roll_scope s ON s.id = m.scope_id
        WHERE m.effect_id = (SELECT id FROM effect WHERE slug = 'innate-sorcery')
        ORDER BY s.code`,
    );
    expect(rolls).toEqual([
      { scope: 'spell_attack', kind: 'advantage', amount: 0 },
      { scope: 'spell_save_dc', kind: 'flat', amount: 1 },
    ]);

    const resource = await port.get<{ max: number }>(
      `SELECT max_uses AS max
         FROM resource_max_by_level
        WHERE resource_id = (SELECT id FROM resource WHERE slug = 'innate-sorcery')
          AND class_level = 1`,
    );
    expect(resource?.max).toBe(2);
  });

  it('ships the short-rest features as trigger rows', async () => {
    const arcane = await port.get<{
      trigger: string;
      once_per: string;
      pool: string;
      budget_kind: string;
      budget_rounding: string;
      max_slot_level: number;
    }>(
      `SELECT a.trigger, a.once_per, s.pool, s.budget_kind,
              s.budget_rounding, s.max_slot_level
         FROM ability_action a
         JOIN feature f ON f.id = a.feature_id
         JOIN ability_action_slot_restore s ON s.action_id = a.id
        WHERE f.slug = 'wizard-arcane-recovery' AND a.slug = 'arcane-recovery'`,
    );
    expect(arcane).toEqual({
      trigger: 'short_rest',
      once_per: 'long_rest',
      pool: 'spellcasting',
      budget_kind: 'half_level',
      budget_rounding: 'up',
      max_slot_level: 5,
    });

    const restoration = await port.get<{
      trigger: string;
      once_per: string;
      amount_kind: string;
      class_slug: string;
    }>(
      `SELECT a.trigger, a.once_per, st.amount_kind, c.slug AS class_slug
         FROM ability_action a
         JOIN feature f ON f.id = a.feature_id
         JOIN ability_action_step st ON st.action_id = a.id AND st.step_no = 1
         LEFT JOIN class c ON c.id = st.amount_class_id
        WHERE f.slug = 'sorcerer-sorcerous-restoration'
          AND a.slug = 'sorcerous-restoration'`,
    );
    expect(restoration).toEqual({
      trigger: 'short_rest',
      once_per: 'long_rest',
      amount_kind: 'half_level',
      class_slug: 'sorcerer',
    });
  });

  it('ships Rage damage and Unarmored Movement as level breakpoints', async () => {
    const rage = await port.all<{ owner_level: number; amount: number }>(
      `SELECT l.owner_level, l.amount
         FROM effect_roll_modifier_by_level l
         JOIN effect_roll_modifier m ON m.id = l.modifier_id
         JOIN effect e ON e.id = m.effect_id
         JOIN roll_scope s ON s.id = m.scope_id
        WHERE e.slug = 'rage' AND s.code = 'weapon_damage'
        ORDER BY l.owner_level`,
    );
    expect(rage).toEqual([
      { owner_level: 1, amount: 2 },
      { owner_level: 9, amount: 3 },
      { owner_level: 16, amount: 4 },
    ]);

    const movement = await port.all<{ owner_level: number; speed_delta: number }>(
      `SELECT owner_level, speed_delta
         FROM effect_speed_by_level
        WHERE effect_id = (SELECT id FROM effect WHERE slug = 'monk-unarmored-movement')
        ORDER BY owner_level`,
    );
    expect(movement).toEqual([
      { owner_level: 2, speed_delta: 10 },
      { owner_level: 6, speed_delta: 15 },
      { owner_level: 10, speed_delta: 20 },
      { owner_level: 14, speed_delta: 25 },
      { owner_level: 18, speed_delta: 30 },
    ]);

    const monkDie = await port.all<{ class_level: number; die_sides: number }>(
      `SELECT class_level, die_sides FROM class_martial_die
        WHERE class_id = (SELECT id FROM class WHERE slug = 'monk')
        ORDER BY class_level`,
    );
    expect(monkDie).toEqual([
      { class_level: 1, die_sides: 6 },
      { class_level: 5, die_sides: 8 },
      { class_level: 11, die_sides: 10 },
      { class_level: 17, die_sides: 12 },
    ]);
  });

  it('ships Second Wind as a heal step with the Fighter level', async () => {
    const secondWind = await port.get<{
      activation: string;
      kind: string;
      text: string;
      bonus_kind: string;
      class_slug: string;
    }>(
      `SELECT a.activation, st.kind, st.text, b.kind AS bonus_kind, c.slug AS class_slug
         FROM ability_action a
         JOIN feature f ON f.id = a.feature_id
         JOIN ability_action_step st ON st.action_id = a.id AND st.step_no = 1
         JOIN ability_action_step_bonus b ON b.step_id = st.id
         LEFT JOIN class c ON c.id = b.class_id
        WHERE f.slug = 'fighter-second-wind' AND a.slug = 'second-wind'`,
    );
    expect(secondWind).toEqual({
      activation: 'bonus_action',
      kind: 'heal',
      text: '1d10',
      bonus_kind: 'class_level',
      class_slug: 'fighter',
    });
  });

  it('ships the reactions that halve, reduce or reroll', async () => {
    const rows = await port.all<{
      action: string;
      feature: string;
      activation: string;
      once_per: string | null;
      mitigation_trigger: string | null;
      operation: string | null;
      dice: string | null;
      reduction_ability: string | null;
      reduction_class: string | null;
      multiplier: number | null;
      reroll_trigger: string | null;
      bonus_kind: string | null;
      amount: number | null;
      reroll_ability: string | null;
      reroll_class: string | null;
      cost_kind: string | null;
      cost_resource: string | null;
      cost_amount: number | null;
    }>(
      `SELECT a.slug AS action, f.slug AS feature, a.activation, a.once_per,
              m.trigger AS mitigation_trigger, m.operation, m.dice,
              ma.code AS reduction_ability, mc.slug AS reduction_class, m.multiplier,
              r.trigger AS reroll_trigger, r.bonus_kind, r.amount,
              ra.code AS reroll_ability, rc.slug AS reroll_class,
              c.kind AS cost_kind, cr.slug AS cost_resource, c.amount AS cost_amount
         FROM ability_action a
         JOIN feature f ON f.id = a.feature_id
         LEFT JOIN ability_action_mitigation m ON m.action_id = a.id
         LEFT JOIN ability ma ON ma.id = m.ability_id
         LEFT JOIN class mc ON mc.id = m.class_id
         LEFT JOIN ability_action_reroll r ON r.action_id = a.id
         LEFT JOIN ability ra ON ra.id = r.ability_id
         LEFT JOIN class rc ON rc.id = r.class_id
         LEFT JOIN ability_action_cost c ON c.action_id = a.id
         LEFT JOIN resource cr ON cr.id = c.resource_id
        WHERE a.slug IN
          ('uncanny-dodge', 'deflect-attacks', 'slow-fall', 'indomitable',
           'disciplined-survivor')
        ORDER BY a.slug`,
    );

    expect(rows).toEqual([
      {
        action: 'deflect-attacks',
        feature: 'monk-deflect-attacks',
        activation: 'reaction',
        once_per: null,
        mitigation_trigger: 'hit',
        operation: 'reduce',
        dice: '1d10',
        reduction_ability: 'DEX',
        reduction_class: 'monk',
        multiplier: 1,
        reroll_trigger: null,
        bonus_kind: null,
        amount: null,
        reroll_ability: null,
        reroll_class: null,
        cost_kind: null,
        cost_resource: null,
        cost_amount: null,
      },
      {
        action: 'disciplined-survivor',
        feature: 'monk-disciplined-survivor',
        activation: 'reaction',
        once_per: null,
        mitigation_trigger: null,
        operation: null,
        dice: null,
        reduction_ability: null,
        reduction_class: null,
        multiplier: null,
        reroll_trigger: 'save_failed',
        bonus_kind: 'constant',
        amount: 0,
        reroll_ability: null,
        reroll_class: null,
        cost_kind: 'resource',
        cost_resource: 'focus-points',
        cost_amount: 1,
      },
      {
        action: 'indomitable',
        feature: 'fighter-indomitable',
        activation: 'reaction',
        once_per: 'long_rest',
        mitigation_trigger: null,
        operation: null,
        dice: null,
        reduction_ability: null,
        reduction_class: null,
        multiplier: null,
        reroll_trigger: 'save_failed',
        bonus_kind: 'class_level',
        amount: null,
        reroll_ability: null,
        reroll_class: 'fighter',
        cost_kind: null,
        cost_resource: null,
        cost_amount: null,
      },
      {
        action: 'slow-fall',
        feature: 'monk-slow-fall',
        activation: 'reaction',
        once_per: null,
        mitigation_trigger: 'fall',
        operation: 'reduce',
        dice: null,
        reduction_ability: null,
        reduction_class: 'monk',
        multiplier: 5,
        reroll_trigger: null,
        bonus_kind: null,
        amount: null,
        reroll_ability: null,
        reroll_class: null,
        cost_kind: null,
        cost_resource: null,
        cost_amount: null,
      },
      {
        action: 'uncanny-dodge',
        feature: 'rogue-uncanny-dodge',
        activation: 'reaction',
        once_per: null,
        mitigation_trigger: 'hit',
        operation: 'half',
        dice: null,
        reduction_ability: null,
        reduction_class: null,
        multiplier: 1,
        reroll_trigger: null,
        bonus_kind: null,
        amount: null,
        reroll_ability: null,
        reroll_class: null,
        cost_kind: null,
        cost_resource: null,
        cost_amount: null,
      },
    ]);
  });

  it('ships Rage resistance and the save proficiencies the class list omits', async () => {
    const rage = await port.all<{ damage_type: string; relation: string }>(
      `SELECT dt.slug AS damage_type, m.relation
         FROM effect_damage_modifier m
         JOIN damage_type dt ON dt.id = m.damage_type_id
        WHERE m.effect_id = (SELECT id FROM effect WHERE slug = 'rage')
        ORDER BY dt.slug`,
    );
    expect(rage).toEqual([
      { damage_type: 'bludgeoning', relation: 'resistant' },
      { damage_type: 'piercing', relation: 'resistant' },
      { damage_type: 'slashing', relation: 'resistant' },
    ]);

    const slippery = await port.all<{ ability: string }>(
      `SELECT a.code AS ability
         FROM effect_save_proficiency m
         JOIN ability a ON a.id = m.ability_id
        WHERE m.effect_id = (SELECT id FROM effect WHERE slug = 'slippery-mind')
        ORDER BY a.code`,
    );
    expect(slippery.map((row) => row.ability)).toEqual(['CHA', 'WIS']);

    const survivor = await port.all<{ ability: string }>(
      `SELECT a.code AS ability
         FROM effect_save_proficiency m
         JOIN ability a ON a.id = m.ability_id
        WHERE m.effect_id = (SELECT id FROM effect WHERE slug = 'disciplined-survivor')
        ORDER BY a.code`,
    );
    expect(survivor.map((row) => row.ability)).toEqual([
      'CHA',
      'CON',
      'DEX',
      'INT',
      'STR',
      'WIS',
    ]);
  });

  it('ships the book and exact-level spell choices', () => {
    const warlock = classChoice('warlock');
    const arcanum = feature(warlock.features ?? [], 'Mystic Arcanum');
    expect(
      (arcanum.choices ?? []).map((choice) => ({
        key: choice.key,
        pool: choice.pool,
        min: choice.minSpellLevel,
        max: choice.maxSpellLevel,
      })),
    ).toEqual([
      { key: 'arcanum-6', pool: 'class_spell', min: 6, max: 6 },
      { key: 'arcanum-7', pool: 'class_spell', min: 7, max: 7 },
      { key: 'arcanum-8', pool: 'class_spell', min: 8, max: 8 },
      { key: 'arcanum-9', pool: 'class_spell', min: 9, max: 9 },
    ]);

    const wizard = classChoice('wizard');
    const mastery = feature(wizard.features ?? [], 'Spell Mastery');
    expect(
      (mastery.choices ?? []).map((choice) => ({
        key: choice.key,
        pool: choice.pool,
        min: choice.minSpellLevel,
        max: choice.maxSpellLevel,
      })),
    ).toEqual([
      { key: 'mastery-1', pool: 'spellbook', min: 1, max: 1 },
      { key: 'mastery-2', pool: 'spellbook', min: 2, max: 2 },
    ]);

    const signature = feature(wizard.features ?? [], 'Signature Spells');
    expect((signature.choices ?? [])[0]).toMatchObject({
      key: 'signature',
      pool: 'spellbook',
      minSpellLevel: 3,
      maxSpellLevel: 3,
      choose: 2,
    });
  });

  it('widens the Bard prepared list from level 10', async () => {
    const rows = await port.all<{ class_level: number; slug: string }>(
      `SELECT p.class_level, c.slug
         FROM class_prepared_pool p
         JOIN class c ON c.id = p.pool_class_id
        WHERE p.class_id = (SELECT id FROM class WHERE slug = 'bard')
        ORDER BY p.class_level, c.slug`,
    );
    expect(rows).toEqual([
      { class_level: 10, slug: 'cleric' },
      { class_level: 10, slug: 'druid' },
      { class_level: 10, slug: 'wizard' },
    ]);
  });

  it('makes the chosen mastery and arcanum spells free', async () => {
    const rows = await port.all<{ slug: string; free_cast: string | null }>(
      `SELECT slug, free_cast FROM feature
        WHERE slug IN ('wizard-spell-mastery', 'wizard-signature-spells',
                       'warlock-mystic-arcanum')
        ORDER BY slug`,
    );
    expect(rows).toEqual([
      { slug: 'warlock-mystic-arcanum', free_cast: 'long_rest' },
      { slug: 'wizard-signature-spells', free_cast: 'short_rest' },
      { slug: 'wizard-spell-mastery', free_cast: 'at_will' },
    ]);
  });

  it('ships the Metamagic options with their point costs', async () => {
    const rows = await port.all<{
      slug: string;
      cost: number;
      resource: string | null;
    }>(
      `SELECT m.slug, m.cost, r.slug AS resource
         FROM metamagic m
         LEFT JOIN resource r ON r.id = m.resource_id
        ORDER BY m.slug`,
    );
    expect(rows.map((row) => `${row.slug}:${row.cost}:${row.resource}`)).toEqual([
      'careful-spell:1:sorcery-points',
      'distant-spell:1:sorcery-points',
      'empowered-spell:1:sorcery-points',
      'extended-spell:1:sorcery-points',
      'heightened-spell:2:sorcery-points',
      'quickened-spell:2:sorcery-points',
      'seeking-spell:1:sorcery-points',
      'subtle-spell:1:sorcery-points',
      'transmuted-spell:1:sorcery-points',
      'twinned-spell:1:sorcery-points',
    ]);

    const quickened = await port.get<{ effect_json: string | null }>(
      `SELECT effect_json FROM metamagic WHERE slug = 'quickened-spell'`,
    );
    expect(JSON.parse(quickened?.effect_json ?? 'null')).toEqual({
      activation: 'bonus_action',
    });
    const transmuted = await port.get<{ effect_json: string | null }>(
      `SELECT effect_json FROM metamagic WHERE slug = 'transmuted-spell'`,
    );
    expect(JSON.parse(transmuted?.effect_json ?? 'null')).toEqual({
      damageTypes: ['acid', 'cold', 'fire', 'lightning', 'poison', 'thunder'],
    });
  });

  it('has Seeking Spell reroll a miss rather than grant Advantage', async () => {
    const seeking = await port.get<{ description: string; effect_json: string }>(
      `SELECT description, effect_json FROM metamagic WHERE slug = 'seeking-spell'`,
    );
    expect(seeking?.description).toContain('reroll the d20');
    expect(JSON.parse(seeking?.effect_json ?? 'null')).toEqual({ note: 'Reroll a missed spell attack.' });
  });

  it('offers the Sorcerer the Metamagic choice at 2, 4 and 6 options', async () => {
    const choice = await port.get<{ id: number; kind: string; choose: number }>(
      `SELECT id, kind, choose FROM feature_choice
        WHERE feature_id = (SELECT id FROM feature WHERE slug = 'sorcerer-metamagic')
          AND choice_key = 'metamagic'`,
    );
    expect(choice?.kind).toBe('metamagic');
    expect(choice?.choose).toBe(2);
    const counts = await port.all<{ level: number; count: number }>(
      `SELECT level, count FROM feature_choice_count
        WHERE choice_id = ? ORDER BY level`,
      [choice?.id],
    );
    expect(counts).toEqual([
      { level: 2, count: 2 },
      { level: 10, count: 4 },
      { level: 17, count: 6 },
    ]);
    const options = await port.all<{ slug: string }>(
      `SELECT m.slug
         FROM feature_choice_option o
         JOIN metamagic m ON m.id = o.metamagic_id
        WHERE o.choice_id = ?
        ORDER BY o.option_no`,
      [choice?.id],
    );
    expect(options).toHaveLength(10);
  });

  it('makes Divine Intervention a level-5 free cast', async () => {
    const choice = await port.get<{
      kind: string;
      pool_kind: string | null;
      max_spell_level: number | null;
      free_cast: string | null;
    }>(
      `SELECT fc.kind, fc.pool_kind, fc.max_spell_level, f.free_cast
         FROM feature_choice fc
         JOIN feature f ON f.id = fc.feature_id
        WHERE f.slug = 'cleric-divine-intervention' AND fc.choice_key = 'spell'`,
    );
    expect(choice).toEqual({
      kind: 'spell',
      pool_kind: 'class_spell',
      max_spell_level: 5,
      free_cast: 'long_rest',
    });
  });

  it('makes the Paladin Divine Smite a fixed long-rest cast', async () => {
    const rows = await port.all<{
      slug: string;
      interval: string;
      resource: string | null;
    }>(
      `SELECT s.slug, sfc.interval, r.slug AS resource
         FROM spell_free_cast sfc
         JOIN spell s ON s.id = sfc.spell_id
         JOIN feature f ON f.id = sfc.feature_id
         LEFT JOIN resource r ON r.id = sfc.resource_id
        WHERE f.slug = 'paladin-paladins-smite'
        ORDER BY s.slug`,
    );
    expect(rows).toEqual([
      { slug: 'divine-smite', interval: 'long_rest', resource: 'divine-smite-free' },
    ]);
  });

  it('links each free-cast feature to its one-use pool', async () => {
    const rows = await port.all<{ feature: string; resource: string }>(
      `SELECT f.slug AS feature, r.slug AS resource
         FROM feature_free_cast_resource ffr
         JOIN feature f ON f.id = ffr.feature_id
         JOIN resource r ON r.id = ffr.resource_id
        ORDER BY f.slug`,
    );
    expect(rows).toEqual([
      { feature: 'cleric-divine-intervention', resource: 'divine-intervention' },
      { feature: 'warlock-mystic-arcanum', resource: 'mystic-arcanum' },
      { feature: 'wizard-signature-spells', resource: 'signature-spells' },
    ]);
  });

  it('ships the effects that change the action economy', async () => {
    const overrides = await port.all<{
      effect: string;
      action: string;
      activation: string;
    }>(
      `SELECT e.slug AS effect, o.action, o.activation
         FROM effect_action_override o
         JOIN effect e ON e.id = o.effect_id
        ORDER BY e.slug, o.action`,
    );
    expect(overrides).toEqual([
      { effect: 'cunning-action', action: 'dash', activation: 'bonus_action' },
      { effect: 'cunning-action', action: 'disengage', activation: 'bonus_action' },
      { effect: 'cunning-action', action: 'hide', activation: 'bonus_action' },
      { effect: 'fast-hands', action: 'utilize', activation: 'bonus_action' },
      { effect: 'monks-focus-actions', action: 'dash', activation: 'bonus_action' },
      { effect: 'monks-focus-actions', action: 'disengage', activation: 'bonus_action' },
      { effect: 'monks-focus-actions', action: 'dodge', activation: 'bonus_action' },
    ]);

    const extra = await port.all<{ effect: string; amount: number }>(
      `SELECT e.slug AS effect, x.amount
         FROM effect_extra_action x
         JOIN effect e ON e.id = x.effect_id
        ORDER BY e.slug`,
    );
    expect(extra).toEqual([{ effect: 'action-surge', amount: 1 }]);

    const surge = await port.get<{
      activation: string;
      cost_kind: string | null;
      resource: string | null;
      step_kind: string | null;
      effect: string | null;
    }>(
      `SELECT a.activation, c.kind AS cost_kind, r.slug AS resource,
              st.kind AS step_kind, ef.slug AS effect
         FROM ability_action a
         JOIN feature f ON f.id = a.feature_id
         LEFT JOIN ability_action_cost c ON c.action_id = a.id
         LEFT JOIN resource r ON r.id = c.resource_id
         LEFT JOIN ability_action_step st ON st.action_id = a.id AND st.step_no = 1
         LEFT JOIN effect ef ON ef.id = st.effect_id
        WHERE f.slug = 'fighter-action-surge' AND a.slug = 'action-surge'`,
    );
    expect(surge).toEqual({
      activation: 'free',
      cost_kind: 'resource',
      resource: 'action-surge',
      step_kind: 'apply_effect',
      effect: 'action-surge',
    });
  });

  it('ships the movement modes and senses the sheet derives', async () => {
    const speeds = await port.all<{
      effect: string;
      kind: string;
      speed_delta: number;
    }>(
      `SELECT e.slug AS effect, s.kind, s.speed_delta
         FROM effect_speed s
         JOIN effect e ON e.id = s.effect_id
        WHERE e.slug IN ('roving', 'dragon-wings', 'monk-unarmored-movement')
        ORDER BY e.slug, s.kind`,
    );
    expect(speeds).toEqual([
      { effect: 'dragon-wings', kind: 'fly', speed_delta: 0 },
      { effect: 'monk-unarmored-movement', kind: 'walk', speed_delta: 0 },
      { effect: 'roving', kind: 'climb', speed_delta: 0 },
      { effect: 'roving', kind: 'swim', speed_delta: 0 },
    ]);

    const senses = await port.all<{
      effect: string;
      kind: string;
      range_feet: number;
    }>(
      `SELECT e.slug AS effect, s.kind, s.range_feet
         FROM effect_sense s
         JOIN effect e ON e.id = s.effect_id
        ORDER BY e.slug, s.kind`,
    );
    expect(senses).toEqual([
      { effect: 'devils-sight', kind: 'magical_darkness', range_feet: 120 },
      { effect: 'dragonborn-darkvision-60-darkvision', kind: 'darkvision', range_feet: 60 },
      { effect: 'dwarf-darkvision-120-darkvision', kind: 'darkvision', range_feet: 120 },
      { effect: 'dwarf-stonecunning', kind: 'tremorsense', range_feet: 60 },
      { effect: 'elf-darkvision-60-darkvision', kind: 'darkvision', range_feet: 60 },
      {
        effect: 'elven-lineage-drow-darkvision-120-darkvision',
        kind: 'darkvision',
        range_feet: 120,
      },
      { effect: 'feral-senses', kind: 'blindsight', range_feet: 30 },
      { effect: 'gnome-darkvision-60-darkvision', kind: 'darkvision', range_feet: 60 },
      { effect: 'orc-darkvision-120-darkvision', kind: 'darkvision', range_feet: 120 },
      { effect: 'tiefling-darkvision-60-darkvision', kind: 'darkvision', range_feet: 60 },
      { effect: 'truesight', kind: 'truesight', range_feet: 60 },
      { effect: 'witch-sight', kind: 'truesight', range_feet: 30 },
    ]);
  });

  it('ships the AC formulas and the spells that use them', async () => {
    const rows = await port.all<{
      effect: string;
      kind: string;
      base: number;
      ability: string | null;
    }>(
      `SELECT e.slug AS effect, m.kind, m.base_ac AS base, a.code AS ability
         FROM effect_armour_class m
         JOIN effect e ON e.id = m.effect_id
         LEFT JOIN effect_armour_class_ability ma ON ma.effect_id = m.effect_id
         LEFT JOIN ability a ON a.id = ma.ability_id
        ORDER BY e.slug, a.code`,
    );
    expect(rows).toEqual([
      { effect: 'barbarian-unarmored-defense', kind: 'formula', base: 10, ability: 'CON' },
      { effect: 'barbarian-unarmored-defense', kind: 'formula', base: 10, ability: 'DEX' },
      { effect: 'barkskin-effect', kind: 'minimum', base: 17, ability: null },
      { effect: 'defense', kind: 'bonus', base: 1, ability: null },
      { effect: 'draconic-sorcery-draconic-resilience-ac', kind: 'formula', base: 10, ability: 'CHA' },
      { effect: 'draconic-sorcery-draconic-resilience-ac', kind: 'formula', base: 10, ability: 'DEX' },
      { effect: 'haste-effect', kind: 'bonus', base: 2, ability: null },
      { effect: 'mage-armor-ac', kind: 'formula', base: 13, ability: 'DEX' },
      { effect: 'monk-unarmored-defense', kind: 'formula', base: 10, ability: 'DEX' },
      { effect: 'monk-unarmored-defense', kind: 'formula', base: 10, ability: 'WIS' },
      { effect: 'shield-ac', kind: 'bonus', base: 5, ability: null },
      { effect: 'shield-of-faith-effect', kind: 'bonus', base: 2, ability: null },
      { effect: 'warding-bond-effect', kind: 'bonus', base: 1, ability: null },
    ]);

    const gates = await port.all<{
      slug: string;
      requires_no_armour: number;
      requires_no_shield: number;
    }>(
      `SELECT e.slug, m.requires_no_armour, m.requires_no_shield
         FROM effect_armour_class m JOIN effect e ON e.id = m.effect_id
        WHERE e.slug IN ('barbarian-unarmored-defense', 'monk-unarmored-defense')
        ORDER BY e.slug`,
    );
    expect(gates).toEqual([
      { slug: 'barbarian-unarmored-defense', requires_no_armour: 1, requires_no_shield: 0 },
      { slug: 'monk-unarmored-defense', requires_no_armour: 1, requires_no_shield: 1 },
    ]);

    const linked = await port.all<{ spell: string; effect: string }>(
      `SELECT s.slug AS spell, e.slug AS effect
         FROM spell_effect se
         JOIN spell s ON s.id = se.spell_id
         JOIN effect e ON e.id = se.effect_id
        WHERE s.slug IN ('shield', 'mage-armor')
        ORDER BY s.slug`,
    );
    expect(linked).toEqual([
      { spell: 'mage-armor', effect: 'mage-armor-ac' },
      { spell: 'shield', effect: 'shield-ac' },
    ]);
  });

  it('keeps the prepared-spell change cadence in the class text', () => {
    const cleric = feature(classChoice('cleric').features ?? [], 'Spellcasting');

    expect(cleric.description).toContain('Long Rest');
    expect(cleric.description.toLowerCase()).toContain('change');
  });

  /** A field with no reader or writer is lost on the way through the database. */
  it('brings back every rule about changing a choice, and the passive ones', async () => {
    const fields = [
      'change',
      'cantripChange',
      'cantripRange',
      'grantChanges',
      'invocation',
      'minAmount',
      'minLevel',
      'picked',
      'preparedChange',
      'repeatable',
      'swapClass',
      'temporary',
      'weaponStyle',
    ];
    const valuesIn = (json: string) => {
      const found: string[] = [];
      JSON.parse(json, function (key, value) {
        if (fields.includes(key)) found.push(`${key}: ${JSON.stringify(value)}`);
        return value;
      });
      return found.sort();
    };

    const shipped = valuesIn(SRD_PACK_JSON);
    for (const field of fields) {
      expect(shipped.some((entry) => entry.startsWith(`${field}:`)), field).toBe(true);
    }
    expect(valuesIn(await exportPack(port, 'srd-5.2.1'))).toEqual(shipped);
  });
});
