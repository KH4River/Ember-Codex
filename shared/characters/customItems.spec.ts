import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import type { CustomItemInput } from '../models/CustomItem';
import type { PackEffect, PackFile } from '../models/ContentPack';
import { exportPack } from '../packs/exportPack';
import { importPack } from '../packs/importPack';
import { resolveReference } from '../packs/references';
import { removePack } from '../packs/removePack';
import { NodeSqlitePort } from '../testing/node-sqlite.port';
import { createCustomItem, customItemContent } from './customItems';

/** A custom item is an ordinary content row owned by the seeded custom source,
 *  so these cases check two things at once: the row is what the form said, and
 *  the ref it returns resolves the way a pack's ref does. The input is the
 *  pack's own item, and its checks are the importer's. */

const minimal = (overrides: Partial<CustomItemInput> = {}): CustomItemInput => ({
  name: 'Rusty Key',
  description: 'Opens the cellar',
  weight: 0,
  costCp: 0,
  requiresAttunement: false,
  ...overrides,
});

const weapon = (
  overrides: Partial<NonNullable<CustomItemInput['weapon']>> = {},
): NonNullable<CustomItemInput['weapon']> => ({
  category: 'simple_melee',
  damageDice: '1d6',
  damageType: 'piercing',
  properties: [],
  ...overrides,
});

const effect = (overrides: Partial<PackEffect> = {}): PackEffect => ({
  key: 'ward',
  name: 'Warded',
  baseValue: 0,
  ...overrides,
});

describe('creating a custom item', () => {
  let port: NodeSqlitePort;

  const rowCount = async (table: string): Promise<number> =>
    (await port.get<{ n: number }>(`SELECT COUNT(*) AS n FROM "${table}"`))!.n;

  const firstSlug = async (table: 'language' | 'condition'): Promise<string> =>
    (await port.get<{ slug: string }>(`SELECT slug FROM "${table}" ORDER BY slug LIMIT 1`))!.slug;

  const itemRow = (ref: string) =>
    port.get<{
      name: string;
      description: string | null;
      weight: number;
      cost_cp: number;
      requires_attunement: number;
      is_magical_item: number;
      owner: string;
    }>(
      `SELECT i.name, i.description, i.weight, i.cost_cp, i.requires_attunement,
              i.is_magical_item, s.slug AS owner
         FROM item i JOIN source s ON s.id = i.source_id
        WHERE i.slug = ?`,
      [ref.slice('ember-custom/'.length)],
    );

  beforeEach(async () => {
    port = new NodeSqlitePort();
    await port.open();
    await runMigrations(port, MIGRATIONS);
  });

  afterEach(async () => {
    await port.close();
  });

  it('writes a name and a description as a complete item', async () => {
    const result = await createCustomItem(port, minimal());

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.ref.startsWith('ember-custom/')).toBe(true);
    expect(await itemRow(result.ref)).toEqual({
      name: 'Rusty Key',
      description: 'Opens the cellar',
      weight: 0,
      cost_cp: 0,
      requires_attunement: 0,
      is_magical_item: 0,
      owner: 'ember-custom',
    });
    expect(await rowCount('weapon')).toBe(0);
    expect(await rowCount('armour')).toBe(0);
  });

  it('returns a ref the character resolver finds, like a pack reference', async () => {
    const result = await createCustomItem(port, minimal());
    if (!result.ok) throw new Error(result.problems.join('; '));

    const resolution = await resolveReference(port, 'item', result.ref, null);
    expect(resolution.found).toBe(true);
  });

  /** The pack is ordinary, so a player may remove it from the Packs page; the
   *  next authored item recreates it rather than refusing for a missing row. */
  it('recreates the pack after the player removed it', async () => {
    expect(await removePack(port, 'ember-custom')).toEqual({ removed: true });

    const result = await createCustomItem(port, minimal());
    if (!result.ok) throw new Error(result.problems.join('; '));

    expect((await itemRow(result.ref))?.owner).toBe('ember-custom');
    expect(await rowCount('source')).toBe(1);
  });

  it('drops a blank description rather than storing an empty string', async () => {
    const result = await createCustomItem(port, minimal({ description: '   ' }));
    if (!result.ok) throw new Error(result.problems.join('; '));

    expect((await itemRow(result.ref))?.description).toBeNull();
  });

  it('writes the weapon block and its properties', async () => {
    const result = await createCustomItem(
      port,
      minimal({
        weight: 3,
        weapon: weapon({
          category: 'martial_melee',
          damageDice: '1d8',
          damageType: 'slashing',
          masteryProperty: 'sap',
          versatileDice: '1d10',
          attackBonus: 1,
          range: { normal: 5 },
          properties: ['versatile'],
        }),
      }),
    );
    if (!result.ok) throw new Error(result.problems.join('; '));

    const row = await port.get<{
      category: string;
      damage_dice: string;
      damage_type: string;
      mastery: string;
      versatile_dice: string;
    }>(
      `SELECT wc.code AS category, w.damage_dice, dt.slug AS damage_type,
              mp.code AS mastery, w.versatile_dice
         FROM weapon w
         JOIN item i ON i.id = w.item_id
         JOIN weapon_category wc ON wc.id = w.category_id
         JOIN damage_type dt ON dt.id = w.damage_type_id
         JOIN mastery_property mp ON mp.id = w.mastery_property_id
        WHERE i.slug = ?`,
      [result.ref.slice('ember-custom/'.length)],
    );
    expect(row).toEqual({
      category: 'martial_melee',
      damage_dice: '1d8',
      damage_type: 'slashing',
      mastery: 'sap',
      versatile_dice: '1d10',
    });
    expect(
      await port.all<{ code: string }>(
        `SELECT p.code FROM weapon_property_map m
           JOIN weapon_property p ON p.id = m.property_id`,
      ),
    ).toEqual([{ code: 'versatile' }]);
  });

  it('stores a range pair and a bare thrown number the way the importer does', async () => {
    const result = await createCustomItem(
      port,
      minimal({
        weapon: weapon({
          category: 'simple_ranged',
          range: { normal: 80, long: 320 },
          thrownRange: 20,
        }),
      }),
    );
    if (!result.ok) throw new Error(result.problems.join('; '));

    expect(
      await port.get('SELECT range_normal, range_long, thrown_range, thrown_range_long FROM weapon'),
    ).toEqual({ range_normal: 80, range_long: 320, thrown_range: 20, thrown_range_long: null });
  });

  it('writes the armour block', async () => {
    const result = await createCustomItem(
      port,
      minimal({
        armour: {
          armourType: 'medium',
          baseAc: 14,
          maxDexBonus: 2,
          stealthDisadvantage: true,
        },
      }),
    );
    if (!result.ok) throw new Error(result.problems.join('; '));

    expect(
      await port.get(
        'SELECT armour_type, base_ac, max_dex_bonus, stealth_disadvantage FROM armour',
      ),
    ).toEqual({
      armour_type: 'medium',
      base_ac: 14,
      max_dex_bonus: 2,
      stealth_disadvantage: 1,
    });
  });

  it('refuses a weapon with no damage type and writes nothing', async () => {
    const result = await createCustomItem(
      port,
      minimal({ weapon: { category: 'simple_melee', damageDice: '1d6' } }),
    );

    expect(result.ok).toBe(false);
    expect(await rowCount('item')).toBe(0);
  });

  it('says a weapon has no damage type, by name', async () => {
    const result = await createCustomItem(
      port,
      minimal({ name: 'Stick', weapon: weapon({ damageType: '' }) }),
    );

    expect(result).toEqual({ ok: false, problems: ['weapon "Stick" has no damage type'] });
  });

  it('refuses an item with no name', async () => {
    const result = await createCustomItem(port, minimal({ name: '   ' }));

    expect(result).toEqual({ ok: false, problems: ['An item needs a name.'] });
    expect(await rowCount('item')).toBe(0);
  });

  it('refuses ammunition that is not an ammunition item', async () => {
    const arrow = await createCustomItem(port, minimal({ name: 'Arrow', ammunition: true }));
    if (!arrow.ok) throw new Error(arrow.problems.join('; '));
    const key = await createCustomItem(port, minimal({ name: 'Key' }));
    if (!key.ok) throw new Error(key.problems.join('; '));

    const result = await createCustomItem(
      port,
      minimal({
        weapon: weapon({
          category: 'simple_ranged',
          range: { normal: 80, long: 320 },
          ammunition: key.ref,
          properties: ['ammunition'],
        }),
      }),
    );

    expect(result.ok).toBe(false);
    expect(await rowCount('weapon')).toBe(0);
  });

  it('records a weapon that draws on a custom ammunition item', async () => {
    const arrow = await createCustomItem(port, minimal({ name: 'Arrow', ammunition: true }));
    if (!arrow.ok) throw new Error(arrow.problems.join('; '));

    const result = await createCustomItem(
      port,
      minimal({
        weapon: weapon({
          category: 'simple_ranged',
          range: { normal: 80, long: 320 },
          ammunition: arrow.ref,
          properties: ['ammunition'],
        }),
      }),
    );
    if (!result.ok) throw new Error(result.problems.join('; '));

    const arrowId = await port.get<{ id: number }>('SELECT id FROM item WHERE slug = ?', [
      arrow.ref.slice('ember-custom/'.length),
    ]);
    const row = await port.get<{ ammunition_id: number }>('SELECT ammunition_id FROM weapon');
    expect(row?.ammunition_id).toBe(arrowId?.id);
  });

  it('maps a written item to the row the sheet shows before a reload', () => {
    const key = customItemContent('ember-custom/key', minimal({ weight: 2, description: '  ' }));
    expect(key).toMatchObject({
      ref: 'ember-custom/key',
      name: 'Rusty Key',
      weight: 2,
      description: null,
      hasEffects: false,
      weapon: null,
      armour: null,
    });

    const bow = customItemContent(
      'ember-custom/bow',
      minimal({
        weapon: weapon({
          category: 'simple_ranged',
          range: { normal: 80, long: 320 },
          thrownRange: 20,
        }),
      }),
    );
    expect(bow.weapon?.range).toEqual({ normal: 80, long: 320 });
    expect(bow.weapon?.thrownRange).toEqual({ normal: 20, long: null });
  });

  it('writes a resistance and links it to the item', async () => {
    const result = await createCustomItem(
      port,
      minimal({
        damageModifiers: [
          { damageType: 'fire', relation: 'resistant', conditionsNote: 'while worn' },
        ],
      }),
    );
    if (!result.ok) throw new Error(result.problems.join('; '));

    expect(
      await port.get(
        `SELECT dt.slug AS type, m.relation, l.conditions_note AS note
           FROM item_damage_modifier l
           JOIN damage_modifier m ON m.id = l.damage_modifier_id
           JOIN damage_type dt ON dt.id = m.damage_type_id`,
      ),
    ).toEqual({ type: 'fire', relation: 'resistant', note: 'while worn' });
  });

  it('shares one resistance row between two items that carry it', async () => {
    const modifier = { damageType: 'fire', relation: 'resistant' } as const;
    const first = await createCustomItem(port, minimal({ damageModifiers: [modifier] }));
    const second = await createCustomItem(port, minimal({ damageModifiers: [modifier] }));
    if (!first.ok || !second.ok) throw new Error('resistance was refused');

    expect(await rowCount('damage_modifier')).toBe(1);
    expect(await rowCount('item_damage_modifier')).toBe(2);
  });

  it('writes the effect rows a pack effect declares', async () => {
    await port.run(`INSERT INTO condition (slug, name) VALUES ('test-fright', 'Test Fright')`);
    await port.run(`INSERT INTO language (slug, name) VALUES ('test-tongue', 'Test Tongue')`);
    const condition = await firstSlug('condition');
    const language = await firstSlug('language');
    const result = await createCustomItem(
      port,
      minimal({
        effects: [
          effect({
            description: 'A warm shell.',
            modifiers: [{ ability: 'WIS', amount: 0, maxScore: 22, maxDelta: 2 }],
            rollModifiers: [
              {
                scope: 'save',
                kind: 'dice',
                dice: '1d4',
                damageType: 'fire',
                limit: 'rest',
                triggerText: 'when hit',
              },
              {
                scope: 'ability_check',
                kind: 'proficiency',
                multiplier: { numerator: 1, denominator: 2 },
                when: { kind: 'not_proficient' },
                byLevel: [{ level: 5, amount: 1 }],
              },
            ],
            recharge: {
              interval: 'long_rest',
              usesMax: 2,
              shortRestReturns: 1,
              levelBonuses: [{ classLevel: 11, usesBonus: 1 }],
            },
            speeds: [{ kind: 'fly', speedDelta: 10 }],
            senses: [{ kind: 'darkvision', rangeFeet: 60 }],
            crit: { threshold: 19 },
            size: 'large',
            weaponProperties: ['finesse'],
            languages: [language],
            conditionModifiers: [{ condition, relation: 'immune' }],
            damageModifiers: [{ damageType: 'cold', relation: 'resistant' }],
            saveProficiencies: ['CON'],
            actionOverrides: [{ action: 'dash', activation: 'bonus_action' }],
            extraActions: 1,
            armourClass: { kind: 'bonus', base: 1, abilities: ['DEX'] },
          }),
        ],
      }),
    );
    if (!result.ok) throw new Error(result.problems.join('; '));

    const row = await port.get<{ id: number; name: string; base_value: number; owner: string }>(
      `SELECT e.id, e.name, e.base_value, s.slug AS owner
         FROM effect e JOIN source s ON s.id = e.source_id`,
    );
    expect(row).toMatchObject({ name: 'Warded', base_value: 0, owner: 'ember-custom' });
    expect(await rowCount('item_effect')).toBe(1);
    expect(await port.get('SELECT ability_id, amount, max_score, max_delta FROM effect_modifier')).toEqual(
      { ability_id: expect.any(Number), amount: 0, max_score: 22, max_delta: 2 },
    );
    expect(await rowCount('effect_roll_modifier')).toBe(2);
    expect(await rowCount('effect_roll_modifier_by_level')).toBe(1);
    expect(await port.get('SELECT interval, uses_max, short_rest_returns FROM effect_recharge')).toEqual({
      interval: 'long_rest',
      uses_max: 2,
      short_rest_returns: 1,
    });
    expect(await rowCount('effect_recharge_level_bonus')).toBe(1);
    expect(await port.get('SELECT kind, speed_delta FROM effect_speed')).toEqual({
      kind: 'fly',
      speed_delta: 10,
    });
    expect(await port.get('SELECT kind, range_feet FROM effect_sense')).toEqual({
      kind: 'darkvision',
      range_feet: 60,
    });
    expect(await port.get('SELECT threshold FROM effect_crit')).toEqual({ threshold: 19 });
    expect(await port.get('SELECT size FROM effect_size')).toEqual({ size: 'large' });
    expect(await rowCount('effect_weapon_property')).toBe(1);
    expect(await rowCount('effect_language')).toBe(1);
    expect(await port.get('SELECT relation FROM effect_condition_modifier')).toEqual({
      relation: 'immune',
    });
    expect(await port.get('SELECT relation FROM effect_damage_modifier')).toEqual({
      relation: 'resistant',
    });
    expect(await rowCount('effect_save_proficiency')).toBe(1);
    expect(await port.get('SELECT action, activation FROM effect_action_override')).toEqual({
      action: 'dash',
      activation: 'bonus_action',
    });
    expect(await port.get('SELECT amount FROM effect_extra_action')).toEqual({ amount: 1 });
    expect(await port.get('SELECT kind, base_ac, requires_no_armour FROM effect_armour_class')).toEqual({
      kind: 'bonus',
      base_ac: 1,
      requires_no_armour: 0,
    });
    expect(await rowCount('effect_armour_class_ability')).toBe(1);
  });

  it('writes an action with an attack, a save, a cost and a mitigation', async () => {
    const result = await createCustomItem(
      port,
      minimal({
        actions: [
          {
            key: 'strike',
            name: 'Ember Strike',
            activation: 'action',
            oncePer: 'long_rest',
            costs: [{ kind: 'spell_slot', level: 1 }],
            steps: [
              {
                kind: 'attack',
                ability: 'DEX',
                proficiency: 'weapon',
                bonus: 1,
                damage: [{ dice: '1d8', type: 'fire' }],
              },
              { kind: 'save', ability: 'DEX', dc: 13 },
              { kind: 'note', text: 'The blade stays warm.' },
            ],
          },
          {
            key: 'deflect',
            name: 'Deflect',
            activation: 'reaction',
            mitigation: { trigger: 'hit', operation: 'half' },
            reroll: { trigger: 'save_failed', bonusKind: 'constant', amount: 2 },
          },
        ],
      }),
    );
    if (!result.ok) throw new Error(result.problems.join('; '));

    expect(await rowCount('ability_action')).toBe(2);
    expect(await port.get('SELECT once_per FROM ability_action WHERE slug = ?', ['strike'])).toEqual({
      once_per: 'long_rest',
    });
    expect(await port.get('SELECT kind, slot_level, amount FROM ability_action_cost')).toEqual({
      kind: 'spell_slot',
      slot_level: 1,
      amount: 1,
    });
    expect(await rowCount('ability_action_step')).toBe(3);
    expect(await port.get('SELECT dice, damage_type_id FROM ability_action_step_damage')).toMatchObject({
      dice: '1d8',
    });
    expect(await port.get('SELECT trigger, operation FROM ability_action_mitigation')).toEqual({
      trigger: 'hit',
      operation: 'half',
    });
    expect(await port.get('SELECT bonus_kind, amount FROM ability_action_reroll')).toEqual({
      bonus_kind: 'constant',
      amount: 2,
    });
  });

  it('writes an action that applies an effect with its window', async () => {
    const result = await createCustomItem(
      port,
      minimal({
        effects: [effect()],
        actions: [
          {
            key: 'raise',
            name: 'Raise the ward',
            activation: 'action',
            steps: [
              {
                kind: 'apply_effect',
                name: 'Warded',
                effect: 'ward',
                concentration: true,
                duration: { kind: 'minutes', amount: 1 },
                note: 'Attack rolls against you have disadvantage.',
              },
            ],
          },
        ],
      }),
    );
    if (!result.ok) throw new Error(result.problems.join('; '));

    const step = await port.get<{ kind: string; effect_id: number; concentration: number }>(
      'SELECT kind, effect_id, concentration FROM ability_action_step',
    );
    expect(step).toMatchObject({ kind: 'apply_effect', concentration: 1 });
    const effectId = await port.get<{ id: number }>('SELECT id FROM effect');
    expect(step?.effect_id).toBe(effectId?.id);
    expect(await port.get('SELECT kind, amount, expires_on, concentration FROM duration')).toEqual({
      kind: 'minutes',
      amount: 1,
      expires_on: 'turn_end',
      concentration: 0,
    });
  });

  it('refuses a step that names an effect the item does not have', async () => {
    const result = await createCustomItem(
      port,
      minimal({
        actions: [
          {
            key: 'raise',
            name: 'Raise the ward',
            activation: 'action',
            steps: [{ kind: 'apply_effect', name: 'Warded', effect: 'missing' }],
          },
        ],
      }),
    );

    expect(result.ok).toBe(false);
    expect(await rowCount('item')).toBe(0);
    expect(await rowCount('ability_action')).toBe(0);
  });

  it('refuses two roll modifiers on the same scope and kind', async () => {
    const identical = { scope: 'save', kind: 'flat' as const, amount: 1 };
    const result = await createCustomItem(
      port,
      minimal({ effects: [effect({ rollModifiers: [identical, identical] })] }),
    );

    expect(result.ok).toBe(false);
    expect(await rowCount('effect')).toBe(0);
  });

  it('refuses a value the seeded tables do not know, in the importer’s words', async () => {
    const result = await createCustomItem(
      port,
      minimal({ damageModifiers: [{ damageType: 'not-a-type', relation: 'resistant' }] }),
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.problems.join(' ')).toContain('not-a-type');
    expect(await rowCount('item')).toBe(0);
  });

  /** The form and a pack file must produce the same rows. Authoring an item,
   *  exporting the custom source and importing that file into a fresh database
   *  is the one check that cannot drift with either side. */
  it('round-trips through the pack importer with the same rows', async () => {
    const result = await createCustomItem(
      port,
      minimal({
        name: 'Warded Ring',
        description: 'A ring of warm iron.',
        weight: 0.5,
        costCp: 500,
        requiresAttunement: true,
        isMagicalItem: true,
        damageModifiers: [{ damageType: 'cold', relation: 'immune' }],
        effects: [
          effect({
            name: 'Ward',
            description: 'A warm shell.',
            modifiers: [{ ability: 'WIS', amount: 0, maxScore: 20 }],
            senses: [{ kind: 'darkvision', rangeFeet: 30 }],
            damageModifiers: [{ damageType: 'fire', relation: 'resistant' }],
            recharge: { interval: 'long_rest', usesMax: 1 },
          }),
        ],
        actions: [
          {
            key: 'raise',
            name: 'Raise the ward',
            activation: 'bonus_action',
            steps: [{ kind: 'apply_effect', name: 'Ward', effect: 'ward' }],
          },
        ],
      }),
    );
    if (!result.ok) throw new Error(result.problems.join('; '));
    const slug = result.ref.slice('ember-custom/'.length);

    const text = await exportPack(port, 'ember-custom');
    const file = JSON.parse(text) as PackFile;
    expect(file.items?.[0]).toMatchObject({ key: slug, name: 'Warded Ring' });
    expect(file.items?.[0]?.effects?.[0]).toMatchObject({ key: 'ward', name: 'Ward' });
    expect(file.items?.[0]?.actions?.[0]).toMatchObject({ key: 'raise', name: 'Raise the ward' });

    const second = new NodeSqlitePort();
    await second.open();
    await runMigrations(second, MIGRATIONS);
    await importPack(second, file);

    const counts = async (target: NodeSqlitePort, table: string): Promise<number> =>
      (await target.get<{ n: number }>(`SELECT COUNT(*) AS n FROM "${table}"`))!.n;
    for (const table of [
      'item',
      'effect',
      'item_effect',
      'effect_sense',
      'effect_recharge',
      'item_damage_modifier',
      'effect_damage_modifier',
      'ability_action',
      'ability_action_step',
    ]) {
      expect(await counts(second, table), table).toBe(await rowCount(table));
    }
    await second.close();
  });
});
