import type { DatabasePort } from '../db/DatabasePort';
import {
  charactersUsing,
  usagesOfRemovedRows,
  type Usage,
} from '../db/repositories/character-usage';
import {
  findPackSource,
  markSuperseded,
  upsertPackSource,
  type PackSourceRow,
} from '../db/repositories/sources';
import type {
  PackArmour,
  PackBackground,
  PackClass,
  PackDamageModifierRef,
  PackEffect,
  PackFeat,
  PackFeature,
  PackFeatureChoiceOption,
  PackFile,
  PackItem,
  PackInvocation,
  PackPremade,
  PackPreparedCount,
  PackSpell,
  PackStartingEquipment,
  PackSubclass,
  PackWeapon,
} from '../models/ContentPack';
import type {
  PackAbilityAction,
  PackAbilityStep,
  PackResource,
} from '../models/Sheet';
import type { PackDuration } from '../models/ContentPack';
import {
  CLOSED_TABLES,
  KEYED_TABLES,
  resolveReference,
  type ClosedTable,
  type KeyedTable,
} from './references';
import { declaredKeys, validatePack } from './validatePack';

/** Writes a pack inside one transaction, updating matched slugs in place so a
 *  character keeps pointing at the same row. Validation has already run. */

export type ImportMode = 'replace' | 'keep-both';

export interface ImportOptions {
  mode?: ImportMode;
  /** The new slug when keeping both. Required for `keep-both` on an installed pack. */
  newSlug?: string;
}

export interface ImportResult {
  sourceId: number;
  sourceSlug: string;
  warnings: string[];
}

/** Carries every blocker found, so one error can list them all. */
export class PackImportError extends Error {
  constructor(readonly blockers: string[]) {
    super(summariseBlockers(blockers));
    this.name = 'PackImportError';
  }
}

function summariseBlockers(blockers: string[]): string {
  if (blockers.length === 1) return `this pack cannot be imported: ${blockers[0]}`;
  const listed = blockers.map((blocker) => `  - ${blocker}`).join('\n');
  return `this pack cannot be imported, ${blockers.length} blockers:\n${listed}`;
}

function tableNameInProse(table: string): string {
  return table.replace(/_/g, ' ');
}

function bool(value: boolean): number {
  if (value) return 1;
  return 0;
}

/** Replace keeps the file's key; keep-both needs a different one, chosen by
 *  the user rather than derived, because it appears in shared references. */
async function targetSlugFor(
  port: DatabasePort,
  file: PackFile,
  existing: PackSourceRow | undefined,
  options: ImportOptions,
): Promise<string> {
  const mode = options.mode ?? 'replace';
  if (mode === 'replace') return file.source.key;
  if (existing === undefined) return file.source.key;

  const newSlug = options.newSlug?.trim();
  if (!newSlug) {
    throw new PackImportError([
      `the pack "${file.source.key}" is already installed; choose a new key to keep both`,
    ]);
  }
  if (newSlug === existing.slug) {
    throw new PackImportError([
      `the new key must differ from "${existing.slug}"; choose replace to update it in place`,
    ]);
  }
  if (await findPackSource(port, newSlug)) {
    throw new PackImportError([`a pack named "${newSlug}" is already installed`]);
  }
  return newSlug;
}

interface PackIds {
  skills: Map<string, number>;
  tools: Map<string, number>;
  languages: Map<string, number>;
  conditions: Map<string, number>;
  species: Map<string, number>;
  variants: Map<string, number>;
  backgrounds: Map<string, number>;
  classes: Map<string, number>;
  subclasses: Map<string, number>;
  feats: Map<string, number>;
  features: Map<string, number>;
  spells: Map<string, number>;
  effects: Map<string, number>;
  items: Map<string, number>;
  invocations: Map<string, number>;
  resources: Map<string, number>;
  durations: Map<string, number>;
  actions: Map<string, number>;
  premades: Map<string, number>;
}

function newPackIds(): PackIds {
  return {
    skills: new Map(),
    tools: new Map(),
    languages: new Map(),
    conditions: new Map(),
    species: new Map(),
    variants: new Map(),
    backgrounds: new Map(),
    classes: new Map(),
    subclasses: new Map(),
    feats: new Map(),
    features: new Map(),
    spells: new Map(),
    effects: new Map(),
    items: new Map(),
    invocations: new Map(),
    resources: new Map(),
    durations: new Map(),
    actions: new Map(),
    premades: new Map(),
  };
}

async function findId(
  port: DatabasePort,
  table: string,
  sourceId: number,
  slug: string,
): Promise<number | undefined> {
  const row = await port.get<{ id: number }>(
    `SELECT id FROM "${table}" WHERE source_id = ? AND slug = ?`,
    [sourceId, slug],
  );
  return row?.id;
}

/** The replace loop in one place: a matched slug updates in place, so its id
 *  and every character reference to it survive. */
async function upsert(
  port: DatabasePort,
  table: string,
  sourceId: number,
  slug: string,
  columns: readonly string[],
  values: readonly unknown[],
): Promise<number> {
  const existing = await findId(port, table, sourceId, slug);
  if (existing !== undefined) {
    const assignments = columns.map((column) => `${column} = ?`).join(', ');
    await port.run(`UPDATE "${table}" SET ${assignments} WHERE id = ?`, [...values, existing]);
    return existing;
  }

  const allColumns = ['source_id', 'slug', ...columns];
  const placeholders = allColumns.map(() => '?').join(', ');
  await port.run(
    `INSERT INTO "${table}" (${allColumns.join(', ')}) VALUES (${placeholders})`,
    [sourceId, slug, ...values],
  );
  return (await findId(port, table, sourceId, slug))!;
}

async function requiredCode(
  port: DatabasePort,
  table: ClosedTable,
  value: string | undefined,
): Promise<number> {
  if (value === undefined) {
    throw new PackImportError([`a ${tableNameInProse(table)} value is required`]);
  }
  const column = CLOSED_TABLES[table];
  const row = await port.get<{ id: number }>(
    `SELECT id FROM "${table}" WHERE ${column} = ?`,
    [value],
  );
  if (!row) {
    throw new PackImportError([`"${value}" is not a known ${tableNameInProse(table)}`]);
  }
  return row.id;
}

async function requiredReference(
  port: DatabasePort,
  table: KeyedTable,
  value: string,
  sourceId: number,
): Promise<number> {
  const result = await resolveReference(port, table, value, sourceId);
  if (result.found) return result.id;
  throw new PackImportError([`"${value}" is not a known ${tableNameInProse(table)}`]);
}

type FeatureOwner = 'class_id' | 'subclass_id' | 'species_id' | 'variant_id' | 'background_id';

const FEATURE_OWNERS: readonly FeatureOwner[] = [
  'class_id',
  'subclass_id',
  'species_id',
  'variant_id',
  'background_id',
];

interface FeatureEntry {
  feature: PackFeature;
  owner: FeatureOwner;
  ownerKey: string;
}

function collectFeatures(file: PackFile): FeatureEntry[] {
  const entries: FeatureEntry[] = [];
  const add = (
    features: readonly PackFeature[] | undefined,
    owner: FeatureOwner,
    ownerKey: string,
  ): void => {
    for (const feature of features ?? []) entries.push({ feature, owner, ownerKey });
  };

  for (const species of file.species ?? []) {
    add(species.features, 'species_id', species.key);
    for (const variant of species.variants ?? []) {
      add(variant.features, 'variant_id', variant.key);
    }
  }
  for (const background of file.backgrounds ?? []) {
    add(background.features, 'background_id', background.key);
  }
  for (const classEntry of file.classes ?? []) {
    add(classEntry.features, 'class_id', classEntry.key);
    for (const subclass of classEntry.subclasses ?? []) {
      add(subclass.features, 'subclass_id', subclass.key);
    }
  }
  return entries;
}

function collectEffects(file: PackFile, features: readonly FeatureEntry[]): PackEffect[] {
  const effects: PackEffect[] = [];
  for (const effect of file.effects ?? []) effects.push(effect);
  for (const feat of file.feats ?? []) {
    for (const effect of feat.effects ?? []) effects.push(effect);
  }
  for (const { feature } of features) {
    for (const effect of feature.effects ?? []) effects.push(effect);
  }
  for (const item of file.items ?? []) {
    for (const effect of item.effects ?? []) effects.push(effect);
  }
  for (const spell of file.spells ?? []) {
    for (const effect of spell.effects ?? []) effects.push(effect);
  }
  for (const invocation of file.invocations ?? []) {
    for (const effect of invocation.effects ?? []) effects.push(effect);
  }
  return effects;
}

function ownerIdFor(entry: FeatureEntry, ids: PackIds): number {
  switch (entry.owner) {
    case 'species_id':
      return ids.species.get(entry.ownerKey)!;
    case 'variant_id':
      return ids.variants.get(entry.ownerKey)!;
    case 'background_id':
      return ids.backgrounds.get(entry.ownerKey)!;
    case 'class_id':
      return ids.classes.get(entry.ownerKey)!;
    case 'subclass_id':
      return ids.subclasses.get(entry.ownerKey)!;
  }
}

async function upsertFeature(
  port: DatabasePort,
  sourceId: number,
  feature: PackFeature,
  owner: FeatureOwner,
  ownerId: number,
  parentId: number | null,
): Promise<number> {
  const ownerIds: (number | null)[] = [];
  for (const column of FEATURE_OWNERS) {
    if (column === owner) {
      ownerIds.push(ownerId);
    } else {
      ownerIds.push(null);
    }
  }
  const existing = await findId(port, 'feature', sourceId, feature.key);

  if (existing !== undefined) {
    await port.run(
      `UPDATE feature
          SET name = ?, description = ?, level = ?, parent_feature_id = ?,
              class_id = ?, subclass_id = ?, species_id = ?, variant_id = ?, background_id = ?
        WHERE id = ?`,
      [feature.name, feature.description, feature.level, parentId, ...ownerIds, existing],
    );
    return existing;
  }

  await port.run(
    `INSERT INTO feature
       (source_id, slug, name, description, level, parent_feature_id,
        class_id, subclass_id, species_id, variant_id, background_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      sourceId,
      feature.key,
      feature.name,
      feature.description,
      feature.level,
      parentId,
      ...ownerIds,
    ],
  );
  return (await findId(port, 'feature', sourceId, feature.key))!;
}

async function writeContent(
  port: DatabasePort,
  file: PackFile,
  sourceId: number,
  features: readonly FeatureEntry[],
  effects: readonly PackEffect[],
): Promise<PackIds> {
  const ids = newPackIds();

  await writeVocabulary(port, file, sourceId, ids);
  await writeOrigins(port, file, sourceId, ids);
  await writeClasses(port, file, sourceId, ids);
  await writeFeats(port, file, sourceId, ids);
  await writeInvocations(port, file, sourceId, ids);
  await writeFeatures(port, sourceId, ids, features);
  await writeResources(port, file, sourceId, ids, features);
  await writeFeatureChoices(port, sourceId, ids, features);
  await writeBackgroundToolChoices(port, file, sourceId, ids);
  await writeSpells(port, file, sourceId, ids);
  await writeEffects(port, sourceId, ids, effects);
  await writeItems(port, file, sourceId, ids);
  await writeActions(port, file, sourceId, ids, features);
  await writeStartingEquipment(port, file, sourceId, ids);
  await writePremades(port, file, sourceId, ids);

  return ids;
}

async function writeVocabulary(
  port: DatabasePort,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
): Promise<void> {
  for (const skill of file.skills ?? []) {
    const abilityId = await requiredCode(port, 'ability', skill.ability);
    ids.skills.set(
      skill.key,
      await upsert(port, 'skill', sourceId, skill.key, ['name', 'ability_id'], [
        skill.name,
        abilityId,
      ]),
    );
  }

  for (const tool of file.tools ?? []) {
    ids.tools.set(
      tool.key,
      await upsert(port, 'tool', sourceId, tool.key, ['name', 'is_artisan'], [
        tool.name,
        bool(tool.isArtisan),
      ]),
    );
  }

  for (const language of file.languages ?? []) {
    ids.languages.set(
      language.key,
      await upsert(port, 'language', sourceId, language.key, ['name'], [language.name]),
    );
  }

  for (const condition of file.conditions ?? []) {
    ids.conditions.set(
      condition.key,
      await upsert(port, 'condition', sourceId, condition.key, ['name', 'description'], [
        condition.name,
        condition.description ?? null,
      ]),
    );
  }
}

async function writeOrigins(
  port: DatabasePort,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
): Promise<void> {
  for (const species of file.species ?? []) {
    ids.species.set(
      species.key,
      await upsert(port, 'species', sourceId, species.key, ['name', 'size', 'speed'], [
        species.name,
        species.size,
        species.speed,
      ]),
    );
  }

  for (const species of file.species ?? []) {
    const speciesId = ids.species.get(species.key)!;
    for (const variant of species.variants ?? []) {
      ids.variants.set(
        variant.key,
        await upsert(
          port,
          'species_variant',
          sourceId,
          variant.key,
          ['species_id', 'variant_kind', 'name'],
          [speciesId, variant.variantKind, variant.name],
        ),
      );
    }
  }

  for (const background of file.backgrounds ?? []) {
    ids.backgrounds.set(
      background.key,
      await upsert(port, 'background', sourceId, background.key, ['name', 'description'], [
        background.name,
        background.description ?? null,
      ]),
    );
  }
}

async function writeClasses(
  port: DatabasePort,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
): Promise<void> {
  for (const classEntry of file.classes ?? []) {
    let abilityId: number | null = null;
    if (classEntry.spellcastingAbility !== null) {
      abilityId = await requiredCode(port, 'ability', classEntry.spellcastingAbility);
    }
    ids.classes.set(
      classEntry.key,
      await upsert(
        port,
        'class',
        sourceId,
        classEntry.key,
        ['name', 'hit_die', 'spellcasting_ability_id', 'casting_progression'],
        [classEntry.name, classEntry.hitDie, abilityId, classEntry.castingProgression],
      ),
    );
  }

  for (const classEntry of file.classes ?? []) {
    const classId = ids.classes.get(classEntry.key)!;
    for (const subclass of classEntry.subclasses ?? []) {
      let abilityId: number | null = null;
      const ability = subclass.spellcastingAbility ?? null;
      if (ability !== null) {
        abilityId = await requiredCode(port, 'ability', ability);
      }
      ids.subclasses.set(
        subclass.key,
        await upsert(
          port,
          'subclass',
          sourceId,
          subclass.key,
          ['class_id', 'name', 'unlock_level', 'spellcasting_ability_id', 'casting_progression'],
          [
            classId,
            subclass.name,
            subclass.unlockLevel,
            abilityId,
            subclass.castingProgression ?? 'none',
          ],
        ),
      );
    }
  }
}

async function writeFeats(
  port: DatabasePort,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
): Promise<void> {
  for (const feat of file.feats ?? []) {
    const categoryId = await requiredCode(port, 'feat_category', feat.category);
    ids.feats.set(
      feat.key,
      await upsert(
        port,
        'feat',
        sourceId,
        feat.key,
        ['name', 'description', 'category_id', 'min_level', 'repeatable'],
        [
          feat.name,
          feat.description,
          categoryId,
          feat.minLevel ?? null,
          bool(feat.repeatable ?? false),
        ],
      ),
    );
  }
}

async function writeInvocations(
  port: DatabasePort,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
): Promise<void> {
  for (const invocation of file.invocations ?? []) {
    ids.invocations.set(
      invocation.key,
      await upsert(
        port,
        'invocation',
        sourceId,
        invocation.key,
        ['name', 'description', 'min_level', 'repeatable'],
        [
          invocation.name,
          invocation.description,
          invocation.minLevel ?? 1,
          bool(invocation.repeatable ?? false),
        ],
      ),
    );
  }
}

async function writeFeatures(
  port: DatabasePort,
  sourceId: number,
  ids: PackIds,
  features: readonly FeatureEntry[],
): Promise<void> {
  for (const entry of features) {
    const ownerId = ownerIdFor(entry, ids);
    ids.features.set(
      entry.feature.key,
      await upsertFeature(port, sourceId, entry.feature, entry.owner, ownerId, null),
    );
  }
  for (const entry of features) {
    const parentId = ids.features.get(entry.feature.key)!;
    const ownerId = ownerIdFor(entry, ids);
    for (const option of entry.feature.options ?? []) {
      await writeChildFeature(port, sourceId, ids, option, entry.owner, ownerId, parentId);
    }
  }
}

async function writeChildFeature(
  port: DatabasePort,
  sourceId: number,
  ids: PackIds,
  feature: PackFeature,
  owner: FeatureOwner,
  ownerId: number,
  parentId: number,
): Promise<void> {
  const featureId = await upsertFeature(port, sourceId, feature, owner, ownerId, parentId);
  ids.features.set(feature.key, featureId);
  for (const option of feature.options ?? []) {
    await writeChildFeature(port, sourceId, ids, option, owner, ownerId, featureId);
  }
}

async function writeResources(
  port: DatabasePort,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
  features: readonly FeatureEntry[],
): Promise<void> {
  let order = 0;
  for (const classEntry of file.classes ?? []) {
    const classId = ids.classes.get(classEntry.key)!;
    for (const resource of classEntry.resources ?? []) {
      order += 1;
      await writeResource(port, sourceId, ids, resource, order, classId, null);
    }
  }
  for (const entry of features) {
    const featureId = ids.features.get(entry.feature.key)!;
    for (const resource of entry.feature.resources ?? []) {
      order += 1;
      await writeResource(port, sourceId, ids, resource, order, null, featureId);
    }
  }
}

async function writeResource(
  port: DatabasePort,
  sourceId: number,
  ids: PackIds,
  resource: PackResource,
  order: number,
  classId: number | null,
  featureId: number | null,
): Promise<void> {
  const resourceId = await upsert(
    port,
    'resource',
    sourceId,
    resource.key,
    ['name', 'class_id', 'feature_id', 'display_order', 'max_minimum'],
    [resource.name, classId, featureId, order, resource.minimum ?? null],
  );
  ids.resources.set(resource.key, resourceId);

  await port.run('DELETE FROM resource_max_by_level WHERE resource_id = ?', [resourceId]);
  for (const row of usesByLevel(resource.maxByLevel ?? [])) {
    await port.run(
      `INSERT INTO resource_max_by_level (resource_id, class_level, max_uses)
       VALUES (?, ?, ?)`,
      [resourceId, row.level, row.max],
    );
  }

  await port.run('DELETE FROM resource_max_term WHERE resource_id = ?', [resourceId]);
  for (const [index, term] of resource.max.entries()) {
    const classTermId =
      term.class === undefined ? null : await requiredReference(port, 'class', term.class, sourceId);
    const abilityId =
      term.ability === undefined ? null : await requiredCode(port, 'ability', term.ability);
    await port.run(
      `INSERT INTO resource_max_term
         (resource_id, term_no, kind, amount, multiplier, ability_id, class_id, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        resourceId,
        index + 1,
        term.kind,
        term.amount ?? null,
        term.multiplier ?? 1,
        abilityId,
        classTermId,
        term.note ?? null,
      ],
    );
  }

  await port.run('DELETE FROM resource_recovery WHERE resource_id = ?', [resourceId]);
  for (const recovery of resource.recovery) {
    await port.run(
      'INSERT INTO resource_recovery (resource_id, event, amount) VALUES (?, ?, ?)',
      [resourceId, recovery.event, recovery.amount ?? null],
    );
  }
}

/** One row per owner level. A hand-written pack can repeat a level; the
 *  highest total wins, the same rule the prepared tables use. */
function usesByLevel(
  rows: readonly { level: number; max: number }[],
): readonly { level: number; max: number }[] {
  const best = new Map<number, number>();
  for (const row of rows) {
    const current = best.get(row.level);
    if (current === undefined || row.max > current) best.set(row.level, row.max);
  }
  return [...best.entries()].map(([level, max]) => ({ level, max }));
}

interface ActionOwnerIds {
  featureId: number | null;
  spellId: number | null;
  itemId: number | null;
}

async function writeActions(
  port: DatabasePort,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
  features: readonly FeatureEntry[],
): Promise<void> {
  for (const entry of features) {
    const featureId = ids.features.get(entry.feature.key)!;
    for (const action of entry.feature.actions ?? []) {
      await writeAction(port, sourceId, ids, action, {
        featureId,
        spellId: null,
        itemId: null,
      });
    }
  }
  for (const spell of file.spells ?? []) {
    const spellId = ids.spells.get(spell.key)!;
    for (const action of spell.actions ?? []) {
      await writeAction(port, sourceId, ids, action, {
        featureId: null,
        spellId,
        itemId: null,
      });
    }
  }
  for (const item of file.items ?? []) {
    const itemId = ids.items.get(item.key)!;
    for (const action of item.actions ?? []) {
      await writeAction(port, sourceId, ids, action, {
        featureId: null,
        spellId: null,
        itemId,
      });
    }
  }
}

async function writeAction(
  port: DatabasePort,
  sourceId: number,
  ids: PackIds,
  action: PackAbilityAction,
  owner: ActionOwnerIds,
): Promise<void> {
  const actionId = await upsert(
    port,
    'ability_action',
    sourceId,
    action.key,
    ['name', 'feature_id', 'spell_id', 'item_id', 'activation', 'note'],
    [
      action.name,
      owner.featureId,
      owner.spellId,
      owner.itemId,
      action.activation,
      action.note ?? null,
    ],
  );
  ids.actions.set(action.key, actionId);

  await port.run('DELETE FROM ability_action_cost WHERE action_id = ?', [actionId]);
  for (const [index, cost] of (action.costs ?? []).entries()) {
    await port.run(
      `INSERT INTO ability_action_cost
         (action_id, cost_no, kind, resource_id, slot_level, amount)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        actionId,
        index + 1,
        cost.kind,
        cost.kind === 'resource'
          ? await requiredResource(port, ids, cost.resource, sourceId)
          : null,
        cost.kind === 'spell_slot' ? cost.level : null,
        cost.kind === 'resource' ? cost.amount : cost.amount ?? 1,
      ],
    );
  }

  await port.run('DELETE FROM ability_action_step WHERE action_id = ?', [actionId]);
  for (const [index, step] of (action.steps ?? []).entries()) {
    await writeStep(port, sourceId, ids, actionId, index + 1, step, action.key);
  }
}

async function requiredResource(
  port: DatabasePort,
  ids: PackIds,
  ref: string,
  sourceId: number,
): Promise<number | null> {
  const own = ids.resources.get(ref);
  if (own !== undefined) return own;
  return requiredReference(port, 'resource', ref, sourceId);
}

async function writeStep(
  port: DatabasePort,
  sourceId: number,
  ids: PackIds,
  actionId: number,
  stepNo: number,
  step: PackAbilityStep,
  actionKey: string,
): Promise<void> {
  let durationId: number | null = null;
  if (step.kind === 'apply_effect' && step.duration !== undefined) {
    durationId = await writeDuration(port, sourceId, ids, step.duration, `${actionKey}-${stepNo}`);
  }
  const ability = 'ability' in step ? await requiredCode(port, 'ability', step.ability) : null;
  const dcAbility =
    step.kind === 'save' && step.dcAbility !== undefined
      ? await requiredCode(port, 'ability', step.dcAbility)
      : null;
  const skill =
    step.kind === 'check' && step.skill !== undefined
      ? await requiredReference(port, 'skill', step.skill, sourceId)
      : null;
  const condition =
    step.kind === 'apply_effect' && step.condition !== undefined
      ? await requiredReference(port, 'condition', step.condition, sourceId)
      : null;
  const resource =
    step.kind === 'spend' || step.kind === 'regain'
      ? ids.resources.get(step.resource) ?? null
      : null;

  await port.run(
    `INSERT INTO ability_action_step
       (action_id, step_no, kind, ability_id, proficient, bonus, label, dc,
        dc_ability_id, skill_id, duration_id, condition_id, concentration,
        resource_id, amount, note, text)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      actionId,
      stepNo,
      step.kind,
      ability,
      step.kind === 'attack' && step.proficient === true ? 1 : 0,
      step.kind === 'attack' ? step.bonus ?? 0 : 0,
      'label' in step ? step.label ?? null : null,
      step.kind === 'save' || step.kind === 'check' ? step.dc ?? null : null,
      dcAbility,
      skill,
      durationId,
      condition,
      step.kind === 'apply_effect' && step.concentration === true ? 1 : 0,
      resource,
      step.kind === 'spend' || step.kind === 'regain' ? step.amount : null,
      step.kind === 'apply_effect' ? step.note ?? null : null,
      step.kind === 'note'
        ? step.text
        : step.kind === 'damage' || step.kind === 'heal'
          ? step.dice
          : null,
    ],
  );
  const stepRow = await port.get<{ id: number }>(
    'SELECT id FROM ability_action_step WHERE action_id = ? AND step_no = ?',
    [actionId, stepNo],
  );
  if (stepRow === undefined) return;
  if (step.kind === 'attack') {
    for (const [index, damage] of step.damage.entries()) {
      await port.run(
        `INSERT INTO ability_action_step_damage (step_id, damage_no, dice, damage_type_id)
         VALUES (?, ?, ?, ?)`,
        [
          stepRow.id,
          index + 1,
          damage.dice,
          await requiredCode(port, 'damage_type', damage.type),
        ],
      );
    }
  }
  if (step.kind === 'damage') {
    await port.run(
      `INSERT INTO ability_action_step_damage (step_id, damage_no, dice, damage_type_id)
       VALUES (?, 1, ?, ?)`,
      [stepRow.id, step.dice, await requiredCode(port, 'damage_type', step.type)],
    );
  }
}

async function writeDuration(
  port: DatabasePort,
  sourceId: number,
  ids: PackIds,
  duration: PackDuration,
  key: string,
): Promise<number> {
  const durationId = await upsert(
    port,
    'duration',
    sourceId,
    key,
    ['name', 'kind', 'amount', 'expires_on', 'concentration'],
    [
      key,
      duration.kind,
      duration.amount ?? null,
      duration.expiresOn ?? 'turn_end',
      duration.concentration === true ? 1 : 0,
    ],
  );
  ids.durations.set(key, durationId);
  return durationId;
}

async function writeFeatureChoices(
  port: DatabasePort,
  sourceId: number,
  ids: PackIds,
  features: readonly FeatureEntry[],
): Promise<void> {
  for (const entry of features) {
    await writeOneFeatureChoices(port, sourceId, ids, entry.feature);
    await writeChildChoices(port, sourceId, ids, entry.feature);
  }
}

async function writeChildChoices(
  port: DatabasePort,
  sourceId: number,
  ids: PackIds,
  feature: PackFeature,
): Promise<void> {
  for (const option of feature.options ?? []) {
    await writeOneFeatureChoices(port, sourceId, ids, option);
    await writeChildChoices(port, sourceId, ids, option);
  }
}

async function writeOneFeatureChoices(
  port: DatabasePort,
  sourceId: number,
  ids: PackIds,
  feature: PackFeature,
): Promise<void> {
  const featureId = ids.features.get(feature.key)!;
  for (const choice of feature.choices ?? []) {
    const kind = choice.kind ?? 'unknown';
    await ensureChoiceKind(port, kind);
    const choiceId = await upsertChoice(port, featureId, choice.key, kind, choice.choose ?? 1);

    await port.run('DELETE FROM feature_choice_count WHERE choice_id = ?', [choiceId]);
    for (const count of choice.counts ?? []) {
      await port.run(
        'INSERT INTO feature_choice_count (choice_id, level, count) VALUES (?, ?, ?)',
        [choiceId, count.level, count.count],
      );
    }

    await port.run('DELETE FROM feature_choice_option WHERE choice_id = ?', [choiceId]);
    let optionNo = 0;
    for (const option of choice.options ?? []) {
      optionNo += 1;
      const column = await choiceOptionColumn(port, sourceId, kind, option);
      const names = ['choice_id', 'option_no', column.name];
      await port.run(
        `INSERT INTO feature_choice_option (${names.join(', ')}) VALUES (?, ?, ?)`,
        [choiceId, optionNo, column.value],
      );
    }
  }

  await writeFeatureTraining(port, featureId, feature);
}

async function ensureChoiceKind(port: DatabasePort, kind: string): Promise<void> {
  const row = await port.get<{ present: number }>(
    'SELECT 1 AS present FROM feature_choice_kind WHERE code = ?',
    [kind],
  );
  if (row === undefined) {
    await port.run(
      'INSERT INTO feature_choice_kind (code, description) VALUES (?, ?)',
      [kind, 'A choice kind added by a pack'],
    );
  }
}

async function upsertChoice(
  port: DatabasePort,
  featureId: number,
  key: string,
  kind: string,
  choose: number,
): Promise<number> {
  const existing = await port.get<{ id: number }>(
    'SELECT id FROM feature_choice WHERE feature_id = ? AND choice_key = ?',
    [featureId, key],
  );
  if (existing !== undefined) {
    await port.run('UPDATE feature_choice SET kind = ?, choose = ? WHERE id = ?', [
      kind,
      choose,
      existing.id,
    ]);
    return existing.id;
  }
  await port.run(
    'INSERT INTO feature_choice (feature_id, choice_key, kind, choose) VALUES (?, ?, ?, ?)',
    [featureId, key, kind, choose],
  );
  const created = await port.get<{ id: number }>(
    'SELECT id FROM feature_choice WHERE feature_id = ? AND choice_key = ?',
    [featureId, key],
  );
  if (created === undefined) throw new PackImportError([`feature choice "${key}" was not written`]);
  return created.id;
}

interface ChoiceOptionColumn {
  name: string;
  value: number | string;
}

/** The one payload column a choice option fills. A kind this version does not
 *  know falls back to option_text instead of dropping the pack. */
async function choiceOptionColumn(
  port: DatabasePort,
  sourceId: number,
  kind: string,
  option: PackFeatureChoiceOption,
): Promise<ChoiceOptionColumn> {
  if ('text' in option) return { name: 'option_text', value: option.text };
  if ('skill' in option) {
    return { name: 'skill_id', value: await requiredReference(port, 'skill', option.skill, sourceId) };
  }
  if ('tool' in option) {
    return { name: 'tool_id', value: await requiredReference(port, 'tool', option.tool, sourceId) };
  }
  if ('language' in option) {
    return {
      name: 'language_id',
      value: await requiredReference(port, 'language', option.language, sourceId),
    };
  }
  if ('feat' in option) {
    return { name: 'feat_id', value: await requiredReference(port, 'feat', option.feat, sourceId) };
  }
  if ('spell' in option) {
    return { name: 'spell_id', value: await requiredReference(port, 'spell', option.spell, sourceId) };
  }
  if ('ability' in option) {
    return { name: 'ability_id', value: await requiredCode(port, 'ability', option.ability) };
  }
  if ('feature' in option) {
    return {
      name: 'option_feature_id',
      value: await requiredReference(port, 'feature', option.feature, sourceId),
    };
  }
  if ('invocation' in option) {
    return {
      name: 'invocation_id',
      value: await requiredReference(port, 'invocation', option.invocation, sourceId),
    };
  }
  return { name: 'option_text', value: kind };
}

async function writeFeatureTraining(
  port: DatabasePort,
  featureId: number,
  feature: PackFeature,
): Promise<void> {
  await port.run('DELETE FROM feature_armour_type WHERE feature_id = ?', [featureId]);
  for (const armourType of feature.armourTypes ?? []) {
    await port.run(
      'INSERT INTO feature_armour_type (feature_id, armour_type) VALUES (?, ?)',
      [featureId, armourType],
    );
  }
  await port.run('DELETE FROM feature_weapon_category WHERE feature_id = ?', [featureId]);
  for (const category of feature.weaponCategories ?? []) {
    await port.run(
      'INSERT INTO feature_weapon_category (feature_id, category) VALUES (?, ?)',
      [featureId, category],
    );
  }
}

async function writeBackgroundToolChoices(
  port: DatabasePort,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
): Promise<void> {
  for (const background of file.backgrounds ?? []) {
    const backgroundId = ids.backgrounds.get(background.key)!;
    await port.run('DELETE FROM background_tool_choice WHERE background_id = ?', [backgroundId]);
    if (background.toolChoice === undefined) {
      await port.run('DELETE FROM background_tool_choice_rule WHERE background_id = ?', [backgroundId]);
      continue;
    }
    const existing = await port.get<{ background_id: number }>(
      'SELECT background_id FROM background_tool_choice_rule WHERE background_id = ?',
      [backgroundId],
    );
    if (existing === undefined) {
      await port.run(
        'INSERT INTO background_tool_choice_rule (background_id, choose) VALUES (?, ?)',
        [backgroundId, background.toolChoice.choose],
      );
    } else {
      await port.run(
        'UPDATE background_tool_choice_rule SET choose = ? WHERE background_id = ?',
        [background.toolChoice.choose, backgroundId],
      );
    }
    for (const tool of background.toolChoice.from) {
      const toolId = await requiredReference(port, 'tool', tool, sourceId);
      await port.run(
        'INSERT INTO background_tool_choice (background_id, tool_id) VALUES (?, ?)',
        [backgroundId, toolId],
      );
    }
  }
}

async function writeSpells(
  port: DatabasePort,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
): Promise<void> {
  for (const spell of file.spells ?? []) {
    ids.spells.set(
      spell.key,
      await upsert(
        port,
        'spell',
        sourceId,
        spell.key,
        [
          'name',
          'spell_level',
          'school',
          'casting_time',
          'spell_range',
          'duration',
          'concentration',
          'ritual',
          'verbal',
          'somatic',
          'material',
          'material_cost_cp',
          'description',
        ],
        [
          spell.name,
          spell.spellLevel,
          spell.school,
          spell.castingTime,
          spell.spellRange,
          spell.duration,
          bool(spell.concentration),
          bool(spell.ritual),
          bool(spell.verbal),
          bool(spell.somatic),
          bool(spell.material),
          spell.materialCostCp,
          spell.description ?? null,
        ],
      ),
    );
  }
}

async function writeEffects(
  port: DatabasePort,
  sourceId: number,
  ids: PackIds,
  effects: readonly PackEffect[],
): Promise<void> {
  for (const effect of effects) {
    ids.effects.set(
      effect.key,
      await upsert(port, 'effect', sourceId, effect.key, ['name', 'description', 'base_value'], [
        effect.name,
        effect.description ?? null,
        effect.baseValue,
      ]),
    );
  }
}

/** A premade resolves its four references after every parent collection has
 *  been written, so a recipe may point at another installed pack. */
async function writeStartingEquipment(
  port: DatabasePort,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
): Promise<void> {
  for (const classEntry of file.classes ?? []) {
    await writeStartingPackages(
      port,
      sourceId,
      ids,
      classEntry.startingEquipment ?? [],
      { classId: ids.classes.get(classEntry.key)!, backgroundId: null },
    );
  }
  for (const background of file.backgrounds ?? []) {
    await writeStartingPackages(
      port,
      sourceId,
      ids,
      background.startingEquipment ?? [],
      { classId: null, backgroundId: ids.backgrounds.get(background.key)! },
    );
  }
}

async function writeStartingPackages(
  port: DatabasePort,
  sourceId: number,
  ids: PackIds,
  packages: readonly PackStartingEquipment[],
  owner: { classId: number | null; backgroundId: number | null },
): Promise<void> {
  const keep = new Set(packages.map((entry) => entry.key));
  const existing = await port.all<{ id: number; slug: string }>(
    owner.classId === null
      ? 'SELECT id, slug FROM starting_equipment_option WHERE background_id = ?'
      : 'SELECT id, slug FROM starting_equipment_option WHERE class_id = ?',
    [owner.classId ?? owner.backgroundId],
  );
  for (const row of existing) {
    if (keep.has(row.slug)) continue;
    await port.run('DELETE FROM starting_equipment_option WHERE id = ?', [row.id]);
  }

  for (const [index, entry] of packages.entries()) {
    const optionId = await upsertStartingOption(port, sourceId, entry, index + 1, owner);
    await port.run('DELETE FROM starting_equipment_entry WHERE option_id = ?', [optionId]);
    for (const [entryIndex, item] of entry.entries.entries()) {
      await writeStartingEntry(port, sourceId, optionId, entryIndex + 1, item, ids);
    }
  }
}

async function upsertStartingOption(
  port: DatabasePort,
  sourceId: number,
  entry: PackStartingEquipment,
  optionNo: number,
  owner: { classId: number | null; backgroundId: number | null },
): Promise<number> {
  const existing = await port.get<{ id: number }>(
    'SELECT id FROM starting_equipment_option WHERE source_id = ? AND slug = ?',
    [sourceId, entry.key],
  );
  if (existing !== undefined) {
    await port.run(
      `UPDATE starting_equipment_option
          SET name = ?, class_id = ?, background_id = ?, option_no = ?
        WHERE id = ?`,
      [entry.name, owner.classId, owner.backgroundId, optionNo, existing.id],
    );
    return existing.id;
  }
  await port.run(
    `INSERT INTO starting_equipment_option
       (source_id, slug, name, class_id, background_id, option_no)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [sourceId, entry.key, entry.name, owner.classId, owner.backgroundId, optionNo],
  );
  const created = await port.get<{ id: number }>(
    'SELECT id FROM starting_equipment_option WHERE source_id = ? AND slug = ?',
    [sourceId, entry.key],
  );
  if (created === undefined) throw new PackImportError(['a starting package was not written']);
  return created.id;
}

async function writeStartingEntry(
  port: DatabasePort,
  sourceId: number,
  optionId: number,
  entryNo: number,
  entry: PackStartingEquipment['entries'][number],
  ids: PackIds,
): Promise<void> {
  if ('item' in entry) {
    await port.run(
      `INSERT INTO starting_equipment_entry (option_id, entry_no, item_id, quantity)
       VALUES (?, ?, ?, ?)`,
      [optionId, entryNo, await requiredReference(port, 'item', entry.item, sourceId), entry.quantity],
    );
    return;
  }
  if ('moneyCp' in entry) {
    await port.run(
      'INSERT INTO starting_equipment_entry (option_id, entry_no, money_cp) VALUES (?, ?, ?)',
      [optionId, entryNo, entry.moneyCp],
    );
    return;
  }
  await port.run(
    'INSERT INTO starting_equipment_entry (option_id, entry_no, choose) VALUES (?, ?, ?)',
    [optionId, entryNo, entry.choose],
  );
  for (const item of entry.from) {
    await port.run(
      `INSERT INTO starting_equipment_choice_option (option_id, entry_no, item_id)
       VALUES (?, ?, ?)`,
      [optionId, entryNo, await requiredReference(port, 'item', item, sourceId)],
    );
  }
}

async function writePremades(
  port: DatabasePort,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
): Promise<void> {
  for (const premade of file.premades ?? []) {
    const classId = await requiredReference(port, 'class', premade.class, sourceId);
    const speciesId = await requiredReference(port, 'species', premade.species, sourceId);
    const backgroundId = await requiredReference(
      port,
      'background',
      premade.background,
      sourceId,
    );
    let variantId: number | null = null;
    if (premade.variant !== undefined) {
      variantId = await requiredReference(
        port,
        'species_variant',
        premade.variant,
        sourceId,
      );
      const belongs = await port.get<{ present: number }>(
        'SELECT 1 AS present FROM species_variant WHERE id = ? AND species_id = ?',
        [variantId, speciesId],
      );
      if (belongs === undefined) {
        throw new PackImportError([
          `premade "${premade.key}" chooses variant "${premade.variant}" which does not belong to species "${premade.species}"`,
        ]);
      }
    }
    ids.premades.set(
      premade.key,
      await upsert(
        port,
        'premade',
        sourceId,
        premade.key,
        ['name', 'description', 'class_id', 'species_id', 'variant_id', 'background_id'],
        [
          premade.name,
          premade.description ?? null,
          classId,
          speciesId,
          variantId,
          backgroundId,
        ],
      ),
    );
  }
}

async function writeItems(
  port: DatabasePort,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
): Promise<void> {
  for (const item of file.items ?? []) {
    ids.items.set(
      item.key,
      await upsert(
        port,
        'item',
        sourceId,
        item.key,
        ['name', 'weight', 'cost_cp', 'description', 'requires_attunement'],
        [
          item.name,
          item.weight,
          item.costCp,
          item.description ?? null,
          bool(item.requiresAttunement),
        ],
      ),
    );
  }
}

async function charactersUsingGrantSlot(
  port: DatabasePort,
  classId: number,
  classLevel: number,
  grantKind: string,
): Promise<Usage[]> {
  return charactersUsing(
    port,
    `SELECT c.name AS character
       FROM character_grant_pick p
       JOIN player_character c ON c.id = p.character_id
      WHERE p.class_id = ? AND p.class_level = ? AND p.grant_kind = ?`,
    [classId, classLevel, grantKind],
    'character_grant_pick',
  );
}

async function writeGrants(
  port: DatabasePort,
  classEntry: PackClass,
  classId: number,
  blockers: string[],
): Promise<void> {
  const grants = classEntry.grants ?? [];
  const fileKeys = new Set(grants.map((grant) => `${grant.level}:${grant.kind}`));
  const existing = await port.all<{ class_level: number; grant_kind: string }>(
    'SELECT class_level, grant_kind FROM class_grant_slot WHERE class_id = ?',
    [classId],
  );

  for (const grant of grants) {
    const slot = await port.get<{ class_id: number }>(
      `SELECT class_id FROM class_grant_slot
        WHERE class_id = ? AND class_level = ? AND grant_kind = ?`,
      [classId, grant.level, grant.kind],
    );
    if (slot) {
      await port.run(
        `UPDATE class_grant_slot SET opens = ?
          WHERE class_id = ? AND class_level = ? AND grant_kind = ?`,
        [grant.opens, classId, grant.level, grant.kind],
      );
    } else {
      await port.run(
        `INSERT INTO class_grant_slot (class_id, class_level, grant_kind, opens)
         VALUES (?, ?, ?, ?)`,
        [classId, grant.level, grant.kind, grant.opens],
      );
    }
  }

  for (const slot of existing) {
    if (fileKeys.has(`${slot.class_level}:${slot.grant_kind}`)) continue;
    const used = await charactersUsingGrantSlot(port, classId, slot.class_level, slot.grant_kind);
    if (used.length === 0) {
      await port.run(
        `DELETE FROM class_grant_slot
          WHERE class_id = ? AND class_level = ? AND grant_kind = ?`,
        [classId, slot.class_level, slot.grant_kind],
      );
      continue;
    }
    for (const usage of used) {
      blockers.push(
        `cannot replace: class "${classEntry.key}" grant "${slot.grant_kind}" at level ${slot.class_level} was removed in this version but is used by character "${usage.character}" (${usage.via})`,
      );
    }
  }
}

async function writeBackgroundSatellites(
  port: DatabasePort,
  background: PackBackground,
  ids: PackIds,
  sourceId: number,
): Promise<void> {
  const backgroundId = ids.backgrounds.get(background.key)!;
  if (background.abilities.length !== 3) {
    throw new PackImportError([
      `background "${background.key}" must list exactly three abilities`,
    ]);
  }

  await port.run('DELETE FROM background_ability WHERE background_id = ?', [backgroundId]);
  for (const ability of background.abilities) {
    const abilityId = await requiredCode(port, 'ability', ability);
    await port.run('INSERT INTO background_ability (background_id, ability_id) VALUES (?, ?)', [
      backgroundId,
      abilityId,
    ]);
  }

  await port.run('DELETE FROM background_origin_feat WHERE background_id = ?', [backgroundId]);
  for (const featRef of background.originFeats ?? []) {
    const featId = await requiredReference(port, 'feat', featRef, sourceId);
    await port.run('INSERT INTO background_origin_feat (background_id, feat_id) VALUES (?, ?)', [
      backgroundId,
      featId,
    ]);
  }

  await port.run('DELETE FROM background_skill WHERE background_id = ?', [backgroundId]);
  for (const skill of background.skills ?? []) {
    const skillId = await requiredReference(port, 'skill', skill.skill, sourceId);
    await port.run('INSERT INTO background_skill (background_id, skill_id) VALUES (?, ?)', [
      backgroundId,
      skillId,
    ]);
  }

  await port.run('DELETE FROM background_tool WHERE background_id = ?', [backgroundId]);
  for (const tool of background.tools ?? []) {
    const toolId = await requiredReference(port, 'tool', tool.tool, sourceId);
    await port.run('INSERT INTO background_tool (background_id, tool_id) VALUES (?, ?)', [
      backgroundId,
      toolId,
    ]);
  }
}

async function writeSubclassSatellites(
  port: DatabasePort,
  subclass: PackSubclass,
  ids: PackIds,
  sourceId: number,
): Promise<void> {
  const subclassId = ids.subclasses.get(subclass.key)!;

  await port.run('DELETE FROM subclass_skill WHERE subclass_id = ?', [subclassId]);
  for (const skill of subclass.skills ?? []) {
    const skillId = await requiredReference(port, 'skill', skill.skill, sourceId);
    await port.run('INSERT INTO subclass_skill (subclass_id, skill_id) VALUES (?, ?)', [
      subclassId,
      skillId,
    ]);
  }

  await port.run('DELETE FROM subclass_tool WHERE subclass_id = ?', [subclassId]);
  for (const tool of subclass.tools ?? []) {
    const toolId = await requiredReference(port, 'tool', tool.tool, sourceId);
    await port.run('INSERT INTO subclass_tool (subclass_id, tool_id) VALUES (?, ?)', [
      subclassId,
      toolId,
    ]);
  }

  await port.run('DELETE FROM subclass_armour_type WHERE subclass_id = ?', [subclassId]);
  for (const armourType of subclass.armourTypes ?? []) {
    await port.run(
      'INSERT INTO subclass_armour_type (subclass_id, armour_type) VALUES (?, ?)',
      [subclassId, armourType],
    );
  }

  await writeSubclassProgress(port, subclass, subclassId, sourceId);
}

async function writeSubclassProgress(
  port: DatabasePort,
  subclass: PackSubclass,
  subclassId: number,
  sourceId: number,
): Promise<void> {
  await port.run('DELETE FROM subclass_cantrip_count WHERE subclass_id = ?', [
    subclassId,
  ]);
  for (const count of subclass.cantripCounts ?? []) {
    await port.run(
      'INSERT INTO subclass_cantrip_count (subclass_id, class_level, cantrips) VALUES (?, ?, ?)',
      [subclassId, count.level, count.cantrips],
    );
  }

  await port.run('DELETE FROM subclass_prepared_count WHERE subclass_id = ?', [
    subclassId,
  ]);
  for (const count of preparedTotals(subclass.preparedCounts ?? [])) {
    await port.run(
      `INSERT INTO subclass_prepared_count
         (subclass_id, class_level, max_prepared)
       VALUES (?, ?, ?)`,
      [subclassId, count.level, count.maxPrepared],
    );
  }

  await port.run('DELETE FROM subclass_spell_slot WHERE subclass_id = ?', [
    subclassId,
  ]);
  for (const slot of subclass.spellSlots ?? []) {
    await port.run(
      `INSERT INTO subclass_spell_slot
         (subclass_id, class_level, slot_level, slot_count)
       VALUES (?, ?, ?, ?)`,
      [subclassId, slot.level, slot.slotLevel, slot.slotCount],
    );
  }

  await port.run('DELETE FROM subclass_spell WHERE subclass_id = ?', [subclassId]);
  for (const spellRef of subclass.spells ?? []) {
    const spellId = await requiredReference(port, 'spell', spellRef, sourceId);
    await port.run('INSERT INTO subclass_spell (subclass_id, spell_id) VALUES (?, ?)', [
      subclassId,
      spellId,
    ]);
  }
}

async function writeClassSatellites(
  port: DatabasePort,
  classEntry: PackClass,
  ids: PackIds,
  sourceId: number,
  blockers: string[],
): Promise<void> {
  const classId = ids.classes.get(classEntry.key)!;

  await writeGrants(port, classEntry, classId, blockers);
  await writeClassProgress(port, classEntry, classId);
  await writeMulticlassPrereqs(port, classEntry, classId);
  await writeCantripDamageDice(port, classEntry, classId, sourceId);
  await writeClassProficiencies(port, classEntry, classId, sourceId);
  await writeClassChoices(port, classEntry, classId, sourceId);
  await writeClassSpells(port, classEntry, classId, sourceId);

  for (const subclass of classEntry.subclasses ?? []) {
    await writeSubclassSatellites(port, subclass, ids, sourceId);
  }
}

/** A pack written for the old per-spell-level shape can carry several rows for
 *  one class level. The format stores one total now, so the highest wins, as
 *  the reader took the top row before. */
function preparedTotals(
  counts: readonly PackPreparedCount[],
): readonly { level: number; maxPrepared: number }[] {
  const best = new Map<number, number>();
  for (const count of counts) {
    const current = best.get(count.level);
    if (current === undefined || count.maxPrepared > current) {
      best.set(count.level, count.maxPrepared);
    }
  }
  return [...best.entries()].map(([level, maxPrepared]) => ({ level, maxPrepared }));
}

async function writeClassProgress(
  port: DatabasePort,
  classEntry: PackClass,
  classId: number,
): Promise<void> {
  await port.run('DELETE FROM class_cantrip_count WHERE class_id = ?', [classId]);
  for (const count of classEntry.cantripCounts ?? []) {
    await port.run(
      'INSERT INTO class_cantrip_count (class_id, class_level, cantrips) VALUES (?, ?, ?)',
      [classId, count.level, count.cantrips],
    );
  }

  await port.run('DELETE FROM class_prepared_count WHERE class_id = ?', [classId]);
  for (const count of preparedTotals(classEntry.preparedCounts ?? [])) {
    await port.run(
      `INSERT INTO class_prepared_count
         (class_id, class_level, max_prepared)
       VALUES (?, ?, ?)`,
      [classId, count.level, count.maxPrepared],
    );
  }

  await port.run('DELETE FROM class_spell_slot WHERE class_id = ?', [classId]);
  for (const slot of classEntry.spellSlots ?? []) {
    await port.run(
      `INSERT INTO class_spell_slot
         (class_id, class_level, slot_level, slot_count)
       VALUES (?, ?, ?, ?)`,
      [classId, slot.level, slot.slotLevel, slot.slotCount],
    );
  }

  await port.run('DELETE FROM class_slot_recovery WHERE class_id = ?', [classId]);
  if (classEntry.slotRecovery !== null) {
    await port.run('INSERT INTO class_slot_recovery (class_id, interval) VALUES (?, ?)', [
      classId,
      classEntry.slotRecovery,
    ]);
  }
}

async function writeMulticlassPrereqs(
  port: DatabasePort,
  classEntry: PackClass,
  classId: number,
): Promise<void> {
  await port.run('DELETE FROM class_multiclass_prereq WHERE class_id = ?', [classId]);
  await port.run('DELETE FROM class_multiclass_prereq_rule WHERE class_id = ?', [classId]);

  for (const [index, prereq] of (classEntry.multiclassPrereqs ?? []).entries()) {
    const groupNo = index + 1;
    await port.run(
      'INSERT INTO class_multiclass_prereq_rule (class_id, group_no, choose) VALUES (?, ?, ?)',
      [classId, groupNo, prereq.choose],
    );
    for (const ability of prereq.from) {
      const abilityId = await requiredCode(port, 'ability', ability);
      await port.run(
        `INSERT INTO class_multiclass_prereq
           (class_id, group_no, ability_id, min_score) VALUES (?, ?, ?, ?)`,
        [classId, groupNo, abilityId, prereq.minScore],
      );
    }
  }
}

async function writeCantripDamageDice(
  port: DatabasePort,
  classEntry: PackClass,
  classId: number,
  sourceId: number,
): Promise<void> {
  await port.run('DELETE FROM cantrip_damage_dice WHERE class_id = ?', [classId]);
  for (const entry of classEntry.cantripDamageDice ?? []) {
    const spellId = await requiredReference(port, 'spell', entry.spell, sourceId);
    await port.run(
      `INSERT INTO cantrip_damage_dice (class_id, spell_id, from_level, dice)
       VALUES (?, ?, ?, ?)`,
      [classId, spellId, entry.fromLevel, entry.dice],
    );
  }
}

async function writeClassProficiencies(
  port: DatabasePort,
  classEntry: PackClass,
  classId: number,
  sourceId: number,
): Promise<void> {
  await port.run('DELETE FROM class_saving_throw WHERE class_id = ?', [classId]);
  for (const ability of classEntry.savingThrows ?? []) {
    const abilityId = await requiredCode(port, 'ability', ability);
    await port.run('INSERT INTO class_saving_throw (class_id, ability_id) VALUES (?, ?)', [
      classId,
      abilityId,
    ]);
  }

  await port.run('DELETE FROM class_skill WHERE class_id = ?', [classId]);
  for (const skill of classEntry.skills ?? []) {
    const skillId = await requiredReference(port, 'skill', skill.skill, sourceId);
    await port.run('INSERT INTO class_skill (class_id, skill_id) VALUES (?, ?)', [
      classId,
      skillId,
    ]);
  }

  await port.run('DELETE FROM class_tool WHERE class_id = ?', [classId]);
  for (const tool of classEntry.tools ?? []) {
    const toolId = await requiredReference(port, 'tool', tool.tool, sourceId);
    await port.run('INSERT INTO class_tool (class_id, tool_id) VALUES (?, ?)', [classId, toolId]);
  }

  await port.run('DELETE FROM class_armour_type WHERE class_id = ?', [classId]);
  for (const armourType of classEntry.armourTypes ?? []) {
    await port.run('INSERT INTO class_armour_type (class_id, armour_type) VALUES (?, ?)', [
      classId,
      armourType,
    ]);
  }

  await port.run('DELETE FROM class_mastery_property_requirement WHERE class_id = ?', [classId]);
  await port.run('DELETE FROM class_weapon_category WHERE class_id = ?', [classId]);
  for (const category of classEntry.weaponCategories ?? []) {
    const categoryId = await requiredCode(port, 'weapon_category', category);
    await port.run(
      'INSERT INTO class_weapon_category (class_id, category_id) VALUES (?, ?)',
      [classId, categoryId],
    );
  }

  for (const requirement of classEntry.masteryRequirements ?? []) {
    const categoryId = await requiredCode(port, 'weapon_category', requirement.category);
    for (const property of requirement.properties) {
      const propertyId = await requiredCode(port, 'weapon_property', property);
      await port.run(
        `INSERT INTO class_mastery_property_requirement
           (class_id, category_id, property_id) VALUES (?, ?, ?)`,
        [classId, categoryId, propertyId],
      );
    }
  }
}

async function writeClassChoices(
  port: DatabasePort,
  classEntry: PackClass,
  classId: number,
  sourceId: number,
): Promise<void> {
  await writeChoice(port, 'skill', classEntry.skillChoice, classId, sourceId);
  await writeChoice(port, 'tool', classEntry.toolChoice, classId, sourceId);
}

const CHOICE_TABLES = {
  skill: { pool: 'class_skill_choice', rule: 'class_skill_choice_rule', column: 'skill_id' },
  tool: { pool: 'class_tool_choice', rule: 'class_tool_choice_rule', column: 'tool_id' },
} as const;

async function writeChoice(
  port: DatabasePort,
  kind: keyof typeof CHOICE_TABLES,
  choice: PackClass['skillChoice'],
  classId: number,
  sourceId: number,
): Promise<void> {
  const tables = CHOICE_TABLES[kind];
  await port.run(`DELETE FROM "${tables.pool}" WHERE class_id = ?`, [classId]);
  await port.run(`DELETE FROM "${tables.rule}" WHERE class_id = ?`, [classId]);
  if (choice === undefined) return;

  if (!Number.isInteger(choice.choose) || choice.choose < 1) {
    throw new PackImportError([`a class ${kind} choice must have a count of at least 1`]);
  }
  const from = choice.from ?? [];
  if (from.length === 0) {
    throw new PackImportError([`a class ${kind} choice must offer at least one ${kind}`]);
  }
  if (choice.choose > from.length) {
    throw new PackImportError([
      `a class ${kind} choice cannot require ${choice.choose} picks from ${from.length}`,
    ]);
  }

  for (const ref of from) {
    const id = await requiredReference(port, kind, ref, sourceId);
    await port.run(`INSERT INTO "${tables.pool}" (class_id, ${tables.column}) VALUES (?, ?)`, [
      classId,
      id,
    ]);
  }
  await port.run(`INSERT INTO "${tables.rule}" (class_id, choose) VALUES (?, ?)`, [
    classId,
    choice.choose,
  ]);
}

async function writeClassSpells(
  port: DatabasePort,
  classEntry: PackClass,
  classId: number,
  sourceId: number,
): Promise<void> {
  await port.run('DELETE FROM class_spell WHERE class_id = ?', [classId]);
  for (const spellRef of classEntry.spells ?? []) {
    const spellId = await requiredReference(port, 'spell', spellRef, sourceId);
    await port.run('INSERT INTO class_spell (class_id, spell_id) VALUES (?, ?)', [
      classId,
      spellId,
    ]);
  }
}

async function writeFeatSatellites(
  port: DatabasePort,
  feat: PackFeat,
  ids: PackIds,
  sourceId: number,
): Promise<void> {
  const featId = ids.feats.get(feat.key)!;

  await port.run('DELETE FROM feat_ability_prereq WHERE feat_id = ?', [featId]);
  for (const prereq of feat.abilityPrereqs ?? []) {
    const abilityId = await requiredCode(port, 'ability', prereq.ability);
    await port.run(
      'INSERT INTO feat_ability_prereq (feat_id, ability_id, min_score) VALUES (?, ?, ?)',
      [featId, abilityId, prereq.minScore],
    );
  }

  await port.run('DELETE FROM feat_effect WHERE feat_id = ?', [featId]);
  for (const effect of feat.effects ?? []) {
    await port.run('INSERT INTO feat_effect (feat_id, effect_id) VALUES (?, ?)', [
      featId,
      ids.effects.get(effect.key)!,
    ]);
  }

  await port.run('DELETE FROM feat_prereq_feature_group WHERE feat_id = ?', [featId]);
  for (const [index, group] of (feat.featurePrereqs ?? []).entries()) {
    const groupNo = index + 1;
    await port.run(
      'INSERT INTO feat_prereq_feature_group (feat_id, group_no, choose) VALUES (?, ?, ?)',
      [featId, groupNo, group.choose],
    );
    for (const feature of group.from) {
      await port.run(
        'INSERT INTO feat_prereq_feature_option (feat_id, group_no, feature_id) VALUES (?, ?, ?)',
        [featId, groupNo, await requiredReference(port, 'feature', feature, sourceId)],
      );
    }
  }
}

async function writeFeatureSatellites(
  port: DatabasePort,
  feature: PackFeature,
  ids: PackIds,
  sourceId: number,
): Promise<void> {
  const featureId = ids.features.get(feature.key)!;

  await port.run('DELETE FROM feature_spell WHERE feature_id = ?', [featureId]);
  for (const spellRef of feature.spells ?? []) {
    const spellId = await requiredReference(port, 'spell', spellRef, sourceId);
    await port.run('INSERT INTO feature_spell (feature_id, spell_id) VALUES (?, ?)', [
      featureId,
      spellId,
    ]);
  }

  await port.run('DELETE FROM granted_spell WHERE feature_id = ?', [featureId]);
  for (const granted of feature.grantedSpells ?? []) {
    const spellId = await requiredReference(port, 'spell', granted.spell, sourceId);
    await port.run(
      'INSERT INTO granted_spell (feature_id, spell_id, grant_level, replaceable) VALUES (?, ?, ?, ?)',
      [featureId, spellId, granted.grantLevel, bool(granted.replaceable)],
    );
  }

  await port.run('DELETE FROM feature_effect WHERE feature_id = ?', [featureId]);
  for (const effect of feature.effects ?? []) {
    await port.run('INSERT INTO feature_effect (feature_id, effect_id) VALUES (?, ?)', [
      featureId,
      ids.effects.get(effect.key)!,
    ]);
  }

  await writeDamageModifiers(port, 'feature_damage_modifier', featureId, feature.damageModifiers);
}

async function writeSpellSatellites(
  port: DatabasePort,
  spell: PackSpell,
  ids: PackIds,
): Promise<void> {
  const spellId = ids.spells.get(spell.key)!;

  await port.run('DELETE FROM spell_damage_type WHERE spell_id = ?', [spellId]);
  for (const damage of spell.damageTypes ?? []) {
    const damageTypeId = await requiredCode(port, 'damage_type', damage.damageType);
    await port.run(
      'INSERT INTO spell_damage_type (spell_id, damage_type_id, selection, delivery) VALUES (?, ?, ?, ?)',
      [spellId, damageTypeId, damage.selection, damage.delivery],
    );
  }

  await port.run('DELETE FROM spell_effect WHERE spell_id = ?', [spellId]);
  for (const effect of spell.effects ?? []) {
    await port.run('INSERT INTO spell_effect (spell_id, effect_id) VALUES (?, ?)', [
      spellId,
      ids.effects.get(effect.key)!,
    ]);
  }

  await writeDamageModifiers(port, 'spell_damage_modifier', spellId, spell.damageModifiers);
}

async function writeEffectSatellites(
  port: DatabasePort,
  effect: PackEffect,
  ids: PackIds,
  sourceId: number,
): Promise<void> {
  const effectId = ids.effects.get(effect.key)!;

  await writeRollModifiers(port, effect, effectId);
  await writeRecharge(port, effect, effectId);
  await writeAbilityModifiers(port, effect, effectId);
  await writeSpeed(port, effect, effectId);
  await writeDarkvision(port, effect, effectId);
  await writeCrit(port, effect, effectId);
  await writeSize(port, effect, effectId);
  await writeEffectWeaponProperties(port, effect, effectId);
  await writeEffectLanguages(port, effect, effectId, sourceId);
  await writeConditionModifiers(port, effect, effectId, sourceId);
}

async function writeRollModifiers(
  port: DatabasePort,
  effect: PackEffect,
  effectId: number,
): Promise<void> {
  await port.run('DELETE FROM effect_roll_modifier WHERE effect_id = ?', [effectId]);
  for (const modifier of effect.rollModifiers ?? []) {
    const scopeId = await requiredCode(port, 'roll_scope', modifier.scope);
    let damageTypeId: number | null = null;
    if (modifier.damageType !== undefined) {
      damageTypeId = await requiredCode(port, 'damage_type', modifier.damageType);
    }
    await port.run(
      `INSERT INTO effect_roll_modifier
         (effect_id, scope_id, kind, amount, dice, damage_type_id, trigger_text)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        effectId,
        scopeId,
        modifier.kind,
        modifier.amount,
        modifier.dice ?? null,
        damageTypeId,
        modifier.triggerText ?? null,
      ],
    );
  }
}

async function writeRecharge(
  port: DatabasePort,
  effect: PackEffect,
  effectId: number,
): Promise<void> {
  await port.run('DELETE FROM effect_recharge WHERE effect_id = ?', [effectId]);
  await port.run('DELETE FROM effect_recharge_level_bonus WHERE effect_id = ?', [effectId]);
  if (effect.recharge === undefined) return;

  await port.run(
    `INSERT INTO effect_recharge
       (effect_id, interval, uses_max, short_rest_returns)
     VALUES (?, ?, ?, ?)`,
    [
      effectId,
      effect.recharge.interval,
      effect.recharge.usesMax,
      effect.recharge.shortRestReturns ?? null,
    ],
  );
  for (const bonus of effect.recharge.levelBonuses ?? []) {
    await port.run(
      `INSERT INTO effect_recharge_level_bonus
         (effect_id, class_level, uses_bonus)
       VALUES (?, ?, ?)`,
      [effectId, bonus.classLevel, bonus.usesBonus],
    );
  }
}

async function writeAbilityModifiers(
  port: DatabasePort,
  effect: PackEffect,
  effectId: number,
): Promise<void> {
  await port.run('DELETE FROM effect_modifier WHERE effect_id = ?', [effectId]);
  for (const modifier of effect.modifiers ?? []) {
    const abilityId = await requiredCode(port, 'ability', modifier.ability);
    await port.run(
      `INSERT INTO effect_modifier
         (effect_id, ability_id, amount, max_score, max_delta, sets_to_personal_max)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        effectId,
        abilityId,
        modifier.amount,
        modifier.maxScore ?? 20,
        modifier.maxDelta ?? null,
        bool(modifier.setsToPersonalMax ?? false),
      ],
    );
  }
}

async function writeSpeed(port: DatabasePort, effect: PackEffect, effectId: number): Promise<void> {
  await port.run('DELETE FROM effect_speed WHERE effect_id = ?', [effectId]);
  if (effect.speed === undefined) return;
  await port.run('INSERT INTO effect_speed (effect_id, speed_delta) VALUES (?, ?)', [
    effectId,
    effect.speed.speedDelta,
  ]);
}

async function writeDarkvision(
  port: DatabasePort,
  effect: PackEffect,
  effectId: number,
): Promise<void> {
  await port.run('DELETE FROM effect_darkvision WHERE effect_id = ?', [effectId]);
  if (effect.darkvision === undefined) return;
  await port.run('INSERT INTO effect_darkvision (effect_id, range_feet) VALUES (?, ?)', [
    effectId,
    effect.darkvision.rangeFeet,
  ]);
}

async function writeCrit(port: DatabasePort, effect: PackEffect, effectId: number): Promise<void> {
  await port.run('DELETE FROM effect_crit WHERE effect_id = ?', [effectId]);
  if (effect.crit === undefined) return;
  await port.run('INSERT INTO effect_crit (effect_id, threshold) VALUES (?, ?)', [
    effectId,
    effect.crit.threshold,
  ]);
}

async function writeSize(port: DatabasePort, effect: PackEffect, effectId: number): Promise<void> {
  await port.run('DELETE FROM effect_size WHERE effect_id = ?', [effectId]);
  if (effect.size === undefined) return;
  await port.run('INSERT INTO effect_size (effect_id, size) VALUES (?, ?)', [
    effectId,
    effect.size,
  ]);
}

async function writeEffectWeaponProperties(
  port: DatabasePort,
  effect: PackEffect,
  effectId: number,
): Promise<void> {
  await port.run('DELETE FROM effect_weapon_property WHERE effect_id = ?', [effectId]);
  for (const property of effect.weaponProperties ?? []) {
    const propertyId = await requiredCode(port, 'weapon_property', property);
    await port.run('INSERT INTO effect_weapon_property (effect_id, property_id) VALUES (?, ?)', [
      effectId,
      propertyId,
    ]);
  }
}

async function writeEffectLanguages(
  port: DatabasePort,
  effect: PackEffect,
  effectId: number,
  sourceId: number,
): Promise<void> {
  await port.run('DELETE FROM effect_language WHERE effect_id = ?', [effectId]);
  for (const language of effect.languages ?? []) {
    const languageId = await requiredReference(port, 'language', language, sourceId);
    await port.run('INSERT INTO effect_language (effect_id, language_id) VALUES (?, ?)', [
      effectId,
      languageId,
    ]);
  }
}

async function writeConditionModifiers(
  port: DatabasePort,
  effect: PackEffect,
  effectId: number,
  sourceId: number,
): Promise<void> {
  await port.run('DELETE FROM effect_condition_modifier WHERE effect_id = ?', [effectId]);
  for (const modifier of effect.conditionModifiers ?? []) {
    const conditionId = await requiredReference(port, 'condition', modifier.condition, sourceId);
    await port.run(
      'INSERT INTO effect_condition_modifier (effect_id, condition_id, relation) VALUES (?, ?, ?)',
      [effectId, conditionId, modifier.relation],
    );
  }
}

const DAMAGE_MODIFIER_JUNCTIONS = {
  feature_damage_modifier: 'feature_id',
  item_damage_modifier: 'item_id',
  spell_damage_modifier: 'spell_id',
} as const;

type DamageModifierJunction = keyof typeof DAMAGE_MODIFIER_JUNCTIONS;

async function findOrCreateDamageModifier(
  port: DatabasePort,
  damageTypeId: number,
  relation: string,
): Promise<number> {
  const existing = await port.get<{ id: number }>(
    'SELECT id FROM damage_modifier WHERE damage_type_id = ? AND relation = ?',
    [damageTypeId, relation],
  );
  if (existing) return existing.id;

  await port.run('INSERT INTO damage_modifier (damage_type_id, relation) VALUES (?, ?)', [
    damageTypeId,
    relation,
  ]);
  return (
    await port.get<{ id: number }>(
      'SELECT id FROM damage_modifier WHERE damage_type_id = ? AND relation = ?',
      [damageTypeId, relation],
    )
  )!.id;
}

async function writeDamageModifiers(
  port: DatabasePort,
  junction: DamageModifierJunction,
  parentId: number,
  modifiers: readonly PackDamageModifierRef[] | undefined,
): Promise<void> {
  const column = DAMAGE_MODIFIER_JUNCTIONS[junction];
  await port.run(`DELETE FROM ${junction} WHERE ${column} = ?`, [parentId]);
  for (const modifier of modifiers ?? []) {
    const damageTypeId = await requiredCode(port, 'damage_type', modifier.damageType);
    const damageModifierId = await findOrCreateDamageModifier(
      port,
      damageTypeId,
      modifier.relation,
    );
    await port.run(
      `INSERT INTO ${junction} (${column}, damage_modifier_id, conditions_note) VALUES (?, ?, ?)`,
      [parentId, damageModifierId, modifier.conditionsNote ?? null],
    );
  }
}

async function writeWeapon(
  port: DatabasePort,
  itemKey: string,
  weapon: PackWeapon,
  itemId: number,
  sourceId: number,
): Promise<void> {
  if (weapon.damageType === undefined) {
    throw new PackImportError([`weapon "${itemKey}" has no damage type`]);
  }

  const categoryId = await requiredCode(port, 'weapon_category', weapon.category);
  const damageTypeId = await requiredCode(port, 'damage_type', weapon.damageType);
  let masteryId: number | null = null;
  if (weapon.masteryProperty !== undefined) {
    masteryId = await requiredCode(port, 'mastery_property', weapon.masteryProperty);
  }

  let ammunitionId: number | null = null;
  if (weapon.ammunition !== undefined) {
    ammunitionId = await requiredReference(port, 'item', weapon.ammunition, sourceId);
    const marker = await port.get<{ item_id: number }>(
      'SELECT item_id FROM ammunition WHERE item_id = ?',
      [ammunitionId],
    );
    if (!marker) {
      throw new PackImportError([
        `weapon "${itemKey}" references "${weapon.ammunition}" but that item is not ammunition`,
      ]);
    }
  }

  const values = [
    categoryId,
    weapon.damageDice,
    damageTypeId,
    masteryId,
    weapon.versatileDice ?? null,
    weapon.attackBonus ?? 0,
    weapon.damageBonus ?? 0,
    weapon.thrownRange ?? null,
    ammunitionId,
  ];

  const existing = await port.get<{ item_id: number }>(
    'SELECT item_id FROM weapon WHERE item_id = ?',
    [itemId],
  );
  if (existing) {
    await port.run(
      `UPDATE weapon
          SET category_id = ?, damage_dice = ?, damage_type_id = ?, mastery_property_id = ?,
              versatile_dice = ?, attack_bonus = ?, damage_bonus = ?, thrown_range = ?,
              ammunition_id = ?
        WHERE item_id = ?`,
      [...values, itemId],
    );
    return;
  }

  await port.run(
    `INSERT INTO weapon
       (item_id, category_id, damage_dice, damage_type_id, mastery_property_id,
        versatile_dice, attack_bonus, damage_bonus, thrown_range, ammunition_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [itemId, ...values],
  );
}

async function writeArmour(
  port: DatabasePort,
  armour: PackArmour,
  itemId: number,
): Promise<void> {
  const values = [
    armour.armourType,
    armour.baseAc,
    armour.maxDexBonus ?? null,
    bool(armour.stealthDisadvantage),
  ];
  const existing = await port.get<{ item_id: number }>(
    'SELECT item_id FROM armour WHERE item_id = ?',
    [itemId],
  );
  if (existing) {
    await port.run(
      `UPDATE armour
          SET armour_type = ?, base_ac = ?, max_dex_bonus = ?, stealth_disadvantage = ?
        WHERE item_id = ?`,
      [...values, itemId],
    );
    return;
  }
  await port.run(
    `INSERT INTO armour
       (item_id, armour_type, base_ac, max_dex_bonus, stealth_disadvantage)
     VALUES (?, ?, ?, ?, ?)`,
    [itemId, ...values],
  );
}

async function writeAmmunitionMarkers(
  port: DatabasePort,
  file: PackFile,
  ids: PackIds,
): Promise<void> {
  for (const item of file.items ?? []) {
    const itemId = ids.items.get(item.key)!;
    const existing = await port.get<{ item_id: number }>(
      'SELECT item_id FROM ammunition WHERE item_id = ?',
      [itemId],
    );
    if (item.ammunition) {
      if (!existing) await port.run('INSERT INTO ammunition (item_id) VALUES (?)', [itemId]);
    } else if (existing) {
      await port.run('DELETE FROM ammunition WHERE item_id = ?', [itemId]);
    }
  }
}

async function writeItemSatellites(
  port: DatabasePort,
  item: PackItem,
  ids: PackIds,
  sourceId: number,
): Promise<void> {
  const itemId = ids.items.get(item.key)!;

  if (item.weapon) {
    await writeWeapon(port, item.key, item.weapon, itemId, sourceId);
  } else {
    await port.run('DELETE FROM weapon WHERE item_id = ?', [itemId]);
  }

  if (item.armour) {
    await writeArmour(port, item.armour, itemId);
  } else {
    await port.run('DELETE FROM armour WHERE item_id = ?', [itemId]);
  }

  await port.run('DELETE FROM weapon_property_map WHERE item_id = ?', [itemId]);
  for (const property of item.weapon?.properties ?? []) {
    const propertyId = await requiredCode(port, 'weapon_property', property);
    await port.run('INSERT INTO weapon_property_map (item_id, property_id) VALUES (?, ?)', [
      itemId,
      propertyId,
    ]);
  }

  await port.run('DELETE FROM item_effect WHERE item_id = ?', [itemId]);
  for (const effect of item.effects ?? []) {
    await port.run('INSERT INTO item_effect (item_id, effect_id) VALUES (?, ?)', [
      itemId,
      ids.effects.get(effect.key)!,
    ]);
  }

  await writeDamageModifiers(port, 'item_damage_modifier', itemId, item.damageModifiers);
}

async function writeInvocationSatellites(
  port: DatabasePort,
  invocation: PackInvocation,
  ids: PackIds,
  sourceId: number,
): Promise<void> {
  const invocationId = ids.invocations.get(invocation.key);
  if (invocationId === undefined) return;

  await port.run('DELETE FROM invocation_prereq_feature WHERE invocation_id = ?', [invocationId]);
  for (const feature of invocation.featurePrereqs ?? []) {
    await port.run(
      'INSERT INTO invocation_prereq_feature (invocation_id, feature_id) VALUES (?, ?)',
      [invocationId, await requiredReference(port, 'feature', feature, sourceId)],
    );
  }
  await port.run('DELETE FROM invocation_prereq_invocation WHERE invocation_id = ?', [
    invocationId,
  ]);
  for (const required of invocation.invocationPrereqs ?? []) {
    await port.run(
      'INSERT INTO invocation_prereq_invocation (invocation_id, required_invocation_id) VALUES (?, ?)',
      [invocationId, await requiredReference(port, 'invocation', required, sourceId)],
    );
  }
  await port.run('DELETE FROM invocation_prereq_subclass WHERE invocation_id = ?', [
    invocationId,
  ]);
  for (const subclass of invocation.subclassPrereqs ?? []) {
    await port.run(
      'INSERT INTO invocation_prereq_subclass (invocation_id, subclass_id) VALUES (?, ?)',
      [invocationId, await requiredReference(port, 'subclass', subclass, sourceId)],
    );
  }
  await port.run('DELETE FROM invocation_effect WHERE invocation_id = ?', [invocationId]);
  for (const effect of invocation.effects ?? []) {
    const effectId = ids.effects.get(effect.key);
    if (effectId === undefined) continue;
    await port.run(
      'INSERT INTO invocation_effect (invocation_id, effect_id) VALUES (?, ?)',
      [invocationId, effectId],
    );
  }
}

async function writeSatellites(
  port: DatabasePort,
  file: PackFile,
  sourceId: number,
  ids: PackIds,
  features: readonly FeatureEntry[],
  effects: readonly PackEffect[],
  blockers: string[],
): Promise<void> {
  for (const background of file.backgrounds ?? []) {
    await writeBackgroundSatellites(port, background, ids, sourceId);
  }
  for (const classEntry of file.classes ?? []) {
    await writeClassSatellites(port, classEntry, ids, sourceId, blockers);
  }
  for (const feat of file.feats ?? []) {
    await writeFeatSatellites(port, feat, ids, sourceId);
  }
  for (const entry of features) {
    await writeFeatureSatellites(port, entry.feature, ids, sourceId);
  }
  for (const spell of file.spells ?? []) {
    await writeSpellSatellites(port, spell, ids);
  }
  for (const effect of effects) {
    await writeEffectSatellites(port, effect, ids, sourceId);
  }
  for (const invocation of file.invocations ?? []) {
    await writeInvocationSatellites(port, invocation, ids, sourceId);
  }
  await writeAmmunitionMarkers(port, file, ids);
  for (const item of file.items ?? []) {
    await writeItemSatellites(port, item, ids, sourceId);
  }
}

/** The rows `file` still names are kept; every other row in the pack is gone. */
async function findRemovalBlockers(
  port: DatabasePort,
  sourceId: number,
  file: PackFile,
): Promise<string[]> {
  const removed = await usagesOfRemovedRows(port, sourceId, declaredKeys(file));
  return removed.map(
    ({ table, slug, usage }) =>
      `cannot replace: ${tableNameInProse(table)} "${slug}" was removed in this version but is used by character "${usage.character}" (${usage.via})`,
  );
}

async function deleteRemoved(
  port: DatabasePort,
  sourceId: number,
  file: PackFile,
): Promise<void> {
  const declared = declaredKeys(file);

  for (const table of KEYED_TABLES) {
    const rows = await port.all<{ id: number; slug: string }>(
      `SELECT id, slug FROM "${table}" WHERE source_id = ?`,
      [sourceId],
    );
    const keep = declared.get(table);
    for (const row of rows) {
      if (keep?.has(row.slug)) continue;
      try {
        await port.run(`DELETE FROM "${table}" WHERE id = ?`, [row.id]);
      } catch {
        throw new PackImportError([
          `cannot remove ${tableNameInProse(table)} "${row.slug}"; it is still referenced`,
        ]);
      }
    }
  }
}

export async function importPack(
  port: DatabasePort,
  input: unknown,
  options: ImportOptions = {},
): Promise<ImportResult> {
  const { file, warnings } = await validatePack(port, input);
  const existing = await findPackSource(port, file.source.key);
  const slug = await targetSlugFor(port, file, existing, options);

  await port.exec('BEGIN');
  try {
    const sourceId = await upsertPackSource(port, file.source, existing, slug);
    if (options.mode === 'keep-both' && existing) {
      await markSuperseded(port, existing.id, sourceId);
    }

    const features = collectFeatures(file);
    const effects = collectEffects(file, features);
    const ids = await writeContent(port, file, sourceId, features, effects);

    const blockers: string[] = [];
    await writeSatellites(port, file, sourceId, ids, features, effects, blockers);
    blockers.push(...(await findRemovalBlockers(port, sourceId, file)));
    if (blockers.length > 0) throw new PackImportError(blockers);

    await deleteRemoved(port, sourceId, file);
    await port.exec('COMMIT');
    return { sourceId, sourceSlug: slug, warnings };
  } catch (error) {
    await port.exec('ROLLBACK');
    throw error;
  }
}
