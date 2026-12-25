import type { DatabasePort } from '../DatabasePort';
import type { ItemFormOptions } from '../../models/CustomItem';
import type { ContentChoice } from '../../models/Character';
import type { PackArmour, PackWeapon } from '../../models/ContentPack';

/**
 * The rows an item is made of. A pack import writes these too, from
 * `shared/packs/importPack.ts`, but that writer also carries the session cache
 * and the effect, action and premade satellites a pack file may declare. This
 * module is the narrow case: one item a player typed, with a weapon or armour
 * block and nothing hanging off it.
 *
 * A caller owns the transaction. These are inserts, never upserts: a custom
 * item has no previous version to replace.
 */

export interface ItemRow {
  name: string;
  description: string | null;
  weight: number;
  costCp: number;
  requiresAttunement: boolean;
  isMagicalItem: boolean;
}

export async function insertItem(
  port: DatabasePort,
  sourceId: number,
  slug: string,
  item: ItemRow,
): Promise<number> {
  await port.run(
    `INSERT INTO item
       (source_id, slug, name, weight, cost_cp, description,
        requires_attunement, is_magical_item)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      sourceId,
      slug,
      item.name,
      item.weight,
      item.costCp,
      item.description,
      bool(item.requiresAttunement),
      bool(item.isMagicalItem),
    ],
  );
  const row = await port.get<{ id: number }>(
    'SELECT id FROM item WHERE source_id = ? AND slug = ?',
    [sourceId, slug],
  );
  if (row === undefined) throw new Error(`item "${slug}" vanished after insert`);
  return row.id;
}

/** No own columns: the row exists so `weapon.ammunition_id` can point at it. */
export async function insertAmmunition(port: DatabasePort, itemId: number): Promise<void> {
  await port.run('INSERT INTO ammunition (item_id) VALUES (?)', [itemId]);
}

/** The vocabulary columns are resolved by subquery, so a mistyped code fails
 *  the foreign key here instead of confusing the caller with a second lookup. */
export async function insertWeapon(
  port: DatabasePort,
  itemId: number,
  weapon: PackWeapon,
  ammunitionId: number | null,
): Promise<void> {
  const thrown = thrownRangeOf(weapon);
  await port.run(
    `INSERT INTO weapon
       (item_id, category_id, damage_dice, damage_type_id, mastery_property_id,
        versatile_dice, attack_bonus, damage_bonus, thrown_range,
        thrown_range_long, range_normal, range_long, ammunition_id)
     VALUES (?,
             (SELECT id FROM weapon_category WHERE code = ?),
             ?,
             (SELECT id FROM damage_type WHERE slug = ?),
             (SELECT id FROM mastery_property WHERE code = ?),
             ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      itemId,
      weapon.category,
      weapon.damageDice,
      weapon.damageType,
      weapon.masteryProperty ?? null,
      weapon.versatileDice ?? null,
      weapon.attackBonus ?? 0,
      weapon.damageBonus ?? 0,
      thrown?.normal ?? null,
      thrown?.long ?? null,
      weapon.range?.normal ?? null,
      weapon.range?.long ?? null,
      ammunitionId,
    ],
  );
}

/** A pack written before the pair still names a bare number, which the importer
 *  reads as the normal range. */
function thrownRangeOf(weapon: PackWeapon): { normal: number; long?: number } | null {
  if (weapon.thrownRange === undefined) return null;
  if (typeof weapon.thrownRange === 'number') return { normal: weapon.thrownRange };
  return weapon.thrownRange;
}

export async function insertWeaponProperties(
  port: DatabasePort,
  itemId: number,
  properties: readonly string[],
): Promise<void> {
  for (const code of properties) {
    await port.run(
      `INSERT INTO weapon_property_map (item_id, property_id)
       VALUES (?, (SELECT id FROM weapon_property WHERE code = ?))`,
      [itemId, code],
    );
  }
}

export async function insertArmour(
  port: DatabasePort,
  itemId: number,
  armour: PackArmour,
): Promise<void> {
  await port.run(
    `INSERT INTO armour
       (item_id, armour_type, base_ac, max_dex_bonus, stealth_disadvantage, strength)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      itemId,
      armour.armourType,
      armour.baseAc,
      armour.maxDexBonus ?? null,
      bool(armour.stealthDisadvantage),
      armour.strength ?? null,
    ],
  );
}

/** The closed vocabulary the form offers. It is seeded, so an install always
 *  answers with the full set; reading it rather than hardcoding it keeps the
 *  form honest if a value is ever added to the seed. The ammunition list is
 *  content, not vocabulary: it is every installed item marked as ammunition. */
export async function readItemFormOptions(port: DatabasePort): Promise<ItemFormOptions> {
  const abilities = await port.all<{ code: ItemFormOptions['abilities'][number] }>(
    'SELECT code FROM ability ORDER BY code',
  );
  const categories = await port.all<{ code: ItemFormOptions['categories'][number] }>(
    'SELECT code FROM weapon_category ORDER BY code',
  );
  const damageTypes = await port.all<{ slug: string }>('SELECT slug FROM damage_type ORDER BY slug');
  const masteries = await port.all<{ code: ItemFormOptions['masteries'][number] }>(
    'SELECT code FROM mastery_property ORDER BY code',
  );
  const properties = await port.all<{ code: ItemFormOptions['properties'][number] }>(
    'SELECT code FROM weapon_property ORDER BY code',
  );
  const rollScopes = await port.all<{ code: string }>(
    'SELECT code FROM roll_scope WHERE ability_id IS NULL ORDER BY code',
  );
  const ammunition = await port.all<{ slug: string; name: string; owner: string | null }>(
    `SELECT i.slug, i.name, o.slug AS owner
       FROM ammunition a
       JOIN item i ON i.id = a.item_id
       LEFT JOIN source o ON o.id = i.source_id
      ORDER BY i.name COLLATE NOCASE, o.slug, i.slug`,
  );
  return {
    abilities: abilities.map((row) => row.code),
    categories: categories.map((row) => row.code),
    damageTypes: damageTypes.map((row) => row.slug),
    masteries: masteries.map((row) => row.code),
    properties: properties.map((row) => row.code),
    rollScopes: rollScopes.map((row) => row.code),
    conditions: await contentChoices(port, 'condition'),
    languages: await contentChoices(port, 'language'),
    classes: await contentChoices(port, 'class'),
    ammunition: ammunition.map((row) => ({
      ref: row.owner === null ? row.slug : `${row.owner}/${row.slug}`,
      name: row.name,
    })),
  };
}

/** A pack-extensible row an effect or an action may name. The global rows and
 *  the installed packs' rows are both offered, because the validator resolves
 *  either. */
async function contentChoices(
  port: DatabasePort,
  table: 'condition' | 'language' | 'class',
): Promise<ContentChoice[]> {
  const rows = await port.all<{ slug: string; name: string; owner: string | null }>(
    `SELECT t.slug, t.name, o.slug AS owner
       FROM "${table}" t
       LEFT JOIN source o ON o.id = t.source_id
      ORDER BY t.name COLLATE NOCASE, o.slug`,
  );
  return rows.map((row) => ({
    ref: row.owner === null ? row.slug : `${row.owner}/${row.slug}`,
    name: row.name,
  }));
}

function bool(value: boolean): number {
  if (value) return 1;
  return 0;
}
