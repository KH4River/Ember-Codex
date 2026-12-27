import type { DatabasePort } from '../db/DatabasePort';
import {
  insertAction,
  insertDamageModifier,
  insertEffect,
} from '../db/repositories/item-satellites';
import {
  insertAmmunition,
  insertArmour,
  insertItem,
  insertWeapon,
  insertWeaponProperties,
} from '../db/repositories/items';
import {
  findPackSource,
  upsertPackSource,
  type PackSourceRow,
} from '../db/repositories/sources';
import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import {
  CUSTOM_SOURCE_SLUG,
  type CustomItemInput,
} from '../models/CustomItem';
import type { PackFile, PackItem } from '../models/ContentPack';
import type { ActionRange, SheetItemContent } from '../models/Sheet';
import { resolveReference } from '../packs/references';
import {
  PackValidationError,
  validateReferences,
  validateStructure,
} from '../packs/validatePack';

/**
 * An item a player writes. It becomes an ordinary content row owned by the
 * seeded `ember-custom` source, so the resolver, the sheet and the exporter
 * treat it exactly like a pack's item.
 *
 * The authoring shape is the pack's own item, so the checks are the importer's:
 * the input is wrapped in a one-item pack file and run through
 * `validateStructure` and `validateReferences`, which is why the form refuses
 * exactly what a JSON file would, in the same words. A refusal comes back as
 * text rather than a thrown class, because the caller is across an IPC
 * boundary that flattens errors.
 */

export type CustomItemResult =
  | { ok: true; ref: string }
  | { ok: false; problems: string[] };

type Translate = (message: MessageRef) => string;

const defaultTranslate: Translate = (message) => translate(EN, message);

export async function createCustomItem(
  port: DatabasePort,
  input: CustomItemInput,
  t: Translate = defaultTranslate,
): Promise<CustomItemResult> {
  const source = await ensureCustomSource(port);
  if (source === undefined) {
    return { ok: false, problems: [t({ key: 'customItem.problem.write' })] };
  }

  const slug = crypto.randomUUID();
  const problems = await problemsOf(port, { key: slug, ...input }, t);
  if (problems.length > 0) return { ok: false, problems };

  const item = normalise(input);
  await port.exec('BEGIN');
  try {
    const itemId = await insertItem(port, source.id, slug, {
      name: item.name.trim(),
      description: item.description?.trim() || null,
      weight: item.weight,
      costCp: item.costCp,
      requiresAttunement: item.requiresAttunement,
      isMagicalItem: item.isMagicalItem === true,
    });
    if (item.ammunition === true) await insertAmmunition(port, itemId);
    if (item.weapon !== undefined) {
      const ammunitionId = await ammunitionIdOf(port, item.weapon.ammunition);
      await insertWeapon(port, itemId, item.weapon, ammunitionId);
      await insertWeaponProperties(port, itemId, item.weapon.properties ?? []);
    }
    if (item.armour !== undefined) await insertArmour(port, itemId, item.armour);
    for (const modifier of item.damageModifiers ?? []) {
      await insertDamageModifier(port, itemId, modifier);
    }
    // Effects first: an action's `apply_effect` step names one of them, and the
    // row only exists once the effect does.
    const effectIds = new Map<string, number>();
    for (const effect of item.effects ?? []) {
      effectIds.set(effect.key, await insertEffect(port, source.id, effect.key, itemId, effect));
    }
    for (const action of item.actions ?? []) {
      await insertAction(port, source.id, action.key, itemId, action, effectIds);
    }
    await port.exec('COMMIT');
    return { ok: true, ref: `${CUSTOM_SOURCE_SLUG}/${slug}` };
  } catch (error) {
    await port.exec('ROLLBACK');
    // A constraint the pack validator does not model (a duplicate roll
    // modifier, say) is the same refusal an import reports, so it comes back
    // as text rather than a rejected promise across the bridge.
    return { ok: false, problems: [errorMessage(error, t)] };
  }
}

function errorMessage(error: unknown, t: Translate): string {
  return error instanceof Error ? error.message : t({ key: 'customItem.problem.write' });
}

/** The custom pack is an ordinary pack, so a player may remove it from the
 *  Packs page; authoring recreates it rather than refusing for a missing row.
 *  The migration seeds it so the first item has a home before anything is
 *  written. */
async function ensureCustomSource(port: DatabasePort): Promise<PackSourceRow | undefined> {
  const existing = await findPackSource(port, CUSTOM_SOURCE_SLUG);
  if (existing !== undefined) return existing;
  await upsertPackSource(
    port,
    {
      key: CUSTOM_SOURCE_SLUG,
      name: 'Custom items',
      version: '1',
      license: null,
      attribution: null,
    },
    undefined,
    CUSTOM_SOURCE_SLUG,
  );
  return findPackSource(port, CUSTOM_SOURCE_SLUG);
}

/** The same file a pack would be, with one item in it. */
function authoringFile(item: PackItem): PackFile {
  return {
    format: 'ember-codex.pack',
    formatVersion: 1,
    source: {
      key: CUSTOM_SOURCE_SLUG,
      name: 'Custom items',
      version: '1',
      license: null,
      attribution: null,
    },
    items: [item],
  };
}

async function problemsOf(
  port: DatabasePort,
  item: PackItem,
  t: Translate,
): Promise<string[]> {
  // Two checks the importer raises while writing rather than while validating,
  // repeated here so the form gets the same sentence instead of a constraint
  // error.
  const early: string[] = [];
  if (item.name.trim() === '') early.push(t({ key: 'customItem.problem.name' }));
  if (item.weight < 0) early.push(t({ key: 'customItem.problem.weight' }));
  if (item.costCp < 0) early.push(t({ key: 'customItem.problem.cost' }));
  if (item.weapon !== undefined && !item.weapon.damageType) {
    early.push(t({ key: 'pack.import.weaponDamage', values: { key: item.name.trim() } }));
  }
  if (item.weapon?.ammunition !== undefined) {
    const ammunition = await ammunitionIdOf(port, item.weapon.ammunition);
    if (ammunition === null) {
      early.push(
        t({
          key: 'pack.import.weaponAmmunition',
          values: { key: item.key, ammunition: item.weapon.ammunition },
        }),
      );
    }
  }
  if (early.length > 0) return early;

  const file = authoringFile(item);
  try {
    validateStructure(file, t);
  } catch (error) {
    if (error instanceof PackValidationError) return error.problems;
    throw error;
  }
  return validateReferences(port, authoringFile(withoutAmmunition(item)), t);
}

/** The ammunition was looked up above, and is a row beside the item rather
 *  than one of its file. */
function withoutAmmunition(item: PackItem): PackItem {
  if (item.weapon === undefined) return item;
  return { ...item, weapon: { ...item.weapon, ammunition: undefined } };
}

/** An authored item may name its ammunition, but the ammunition row has to
 *  exist and be marked as such; the validator checks the ref, not the mark. */
async function ammunitionIdOf(port: DatabasePort, ref: string | undefined): Promise<number | null> {
  if (ref === undefined) return null;
  const resolution = await resolveReference(port, 'item', ref, null);
  if (!resolution.found) return null;
  const row = await port.get<{ item_id: number }>(
    'SELECT item_id FROM ammunition WHERE item_id = ?',
    [resolution.id],
  );
  return row?.item_id ?? null;
}

/** Empty boxes arrive as empty strings; the row stores NULL for the two that
 *  accept it, and a blank description is not a description. */
function normalise(input: CustomItemInput): CustomItemInput {
  return {
    ...input,
    description: input.description?.trim() || undefined,
  };
}

/** The row a freshly written item reads back as. A host that shows it before
 *  the next sheet load uses this instead of inventing a second mapping; the
 *  read path produces the same shape from the same row. */
export function customItemContent(ref: string, input: CustomItemInput): SheetItemContent {
  return {
    ref,
    name: input.name.trim(),
    weight: input.weight,
    costCp: input.costCp,
    requiresAttunement: input.requiresAttunement,
    isMagicalItem: input.isMagicalItem === true,
    hasEffects: (input.effects?.length ?? 0) > 0,
    description: input.description?.trim() || null,
    armour:
      input.armour === undefined
        ? null
        : {
            type: input.armour.armourType,
            baseAc: input.armour.baseAc,
            maxDexBonus: input.armour.maxDexBonus ?? null,
            stealthDisadvantage: input.armour.stealthDisadvantage,
          },
    weapon:
      input.weapon === undefined
        ? null
        : {
            category: input.weapon.category,
            damageDice: input.weapon.damageDice,
            damageType: input.weapon.damageType ?? '',
            versatileDice: input.weapon.versatileDice ?? null,
            masteryProperty: input.weapon.masteryProperty ?? null,
            properties: input.weapon.properties ?? [],
            attackBonus: input.weapon.attackBonus ?? 0,
            damageBonus: input.weapon.damageBonus ?? 0,
            ammunition: input.weapon.ammunition ?? null,
            thrownRange: rangeOf(input.weapon.thrownRange),
            range: rangeOf(input.weapon.range),
          },
  };
}

function rangeOf(range: number | { normal: number; long?: number } | undefined): ActionRange | null {
  if (range === undefined) return null;
  if (typeof range === 'number') return { normal: range, long: null };
  return { normal: range.normal, long: range.long ?? null };
}
