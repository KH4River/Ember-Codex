import type {
  PackBackground,
  PackClass,
  PackEffect,
  PackEffectSpeed,
  PackFeat,
  PackFeature,
  PackFeatureChoice,
  PackFile,
  PackInvocation,
  PackItem,
  PackPremade,
  PackPreparedCount,
  PackSkill,
  PackTool,
  PackSkillRef,
  PackSpecies,
  PackSpell,
  PackStartingEquipment,
  PackSubclass,
  PackToolRef,
  Ref,
  SenseKind,
} from '../models/ContentPack';
import { FEATURE_CHOICE_KINDS } from '../models/ContentPack';
import { RESOURCE_TERM_KINDS } from '../models/CustomItem';
import type { PackAbilityAction, PackResource } from '../models/Sheet';
import { STANDARD_ACTION_KEYS } from '../characters/actions';
import type { DatabasePort } from '../db/DatabasePort';
import { isLocale } from '../i18n/messages';
import { defaultTranslate, tableName, type Translate } from './diagnostics';
import { replacementProblems } from './validateReplacements';
import {
  CLOSED_TABLES,
  parseReference,
  resolveCode,
  resolveReference,
  vocabularySize,
  type ClosedTable,
  type KeyedTable,
} from './references';

/**
 * Phases 1 and 2 of import validation, both entirely before BEGIN, so a
 * malformed file leaves the database untouched. Phase 1 stops at the first
 * problem; phase 2 reports all of them.
 */

/** Carries every problem found, so one error can list them all. */
export class PackValidationError extends Error {
  constructor(readonly problems: string[]) {
    super(summariseProblems(problems));
    this.name = 'PackValidationError';
  }
}

function summariseProblems(problems: string[]): string {
  if (problems.length === 1) {
    return `this pack cannot be imported: ${problems[0]}`;
  }
  const listed = problems.map((problem) => `  - ${problem}`).join('\n');
  return `this pack cannot be imported, ${problems.length} problems:\n${listed}`;
}

const TOP_LEVEL_KEYS = [
  'format',
  'formatVersion',
  'source',
  'skills',
  'tools',
  'languages',
  'conditions',
  'species',
  'backgrounds',
  'classes',
  'subclasses',
  'subclassFeatures',
  'feats',
  'spells',
  'effects',
  'items',
  'invocations',
  'metamagics',
  'premades',
] as const;

const COLLECTIONS = TOP_LEVEL_KEYS.filter((key) => key !== 'format' && key !== 'formatVersion' && key !== 'source');

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

/** How a value was called in the file, for an error message. */
function describeJsonValue(value: unknown, t: Translate): string {
  if (value === null) return t({ key: 'pack.value.null' });
  if (Array.isArray(value)) return t({ key: 'pack.value.array' });
  const type = typeof value;
  if (type === 'string') return t({ key: 'pack.value.string' });
  if (type === 'number') return t({ key: 'pack.value.number' });
  if (type === 'boolean') return t({ key: 'pack.value.boolean' });
  if (type === 'undefined') return t({ key: 'pack.value.undefined' });
  if (type === 'function') return t({ key: 'pack.value.function' });
  if (type === 'symbol') return t({ key: 'pack.value.symbol' });
  if (type === 'bigint') return t({ key: 'pack.value.bigint' });
  return t({ key: 'pack.value.object' });
}

// ---- Phase 1: structure ----

export interface PackStructureResult {
  file: PackFile;
  warnings: string[];
}

/** Throws on the first problem: once `species` is known not to be an array,
 *  every check below it would be reporting on nothing. An unknown key or a
 *  newer format version is a warning so the rest of the file is not lost. */
export function validateStructure(
  input: unknown,
  t: Translate = defaultTranslate,
): PackStructureResult {
  if (!isJsonObject(input)) {
    throw new PackValidationError([
      t({ key: 'pack.structure.notObject', values: { type: describeJsonValue(input, t) } }),
    ]);
  }
  const file = input as Record<string, unknown>;

  if (file['format'] !== 'ember-codex.pack') {
    throw new PackValidationError([
      t({
        key: 'pack.structure.format',
        values: { value: JSON.stringify(file['format']) ?? 'undefined' },
      }),
    ]);
  }
  const warnings: string[] = [];
  const formatVersion = file['formatVersion'];
  if (typeof formatVersion !== 'number') {
    throw new PackValidationError([
      t({
        key: 'pack.structure.formatVersion',
        values: { value: JSON.stringify(formatVersion) ?? 'undefined' },
      }),
    ]);
  }
  if (formatVersion !== 1) {
    warnings.push(t({ key: 'pack.structure.formatVersionAhead', values: { version: formatVersion } }));
  }

  assertSourceBlock(file['source'], t);

  // A typo in "spellz" would otherwise drop every spell in the file.
  for (const key of Object.keys(file)) {
    if (!TOP_LEVEL_KEYS.includes(key as (typeof TOP_LEVEL_KEYS)[number])) {
      warnings.push(t({ key: 'pack.structure.unknownKey', values: { key } }));
    }
  }

  for (const collection of COLLECTIONS) {
    const value = file[collection];
    if (value !== undefined && !Array.isArray(value)) {
      throw new PackValidationError([
        t({ key: 'pack.structure.collection', values: { collection } }),
      ]);
    }
  }

  return { file: file as unknown as PackFile, warnings };
}

function assertSourceBlock(source: unknown, t: Translate): void {
  if (!isJsonObject(source)) {
    throw new PackValidationError([t({ key: 'pack.structure.source' })]);
  }
  for (const field of ['key', 'name', 'version'] as const) {
    if (!isNonEmptyString(source[field])) {
      throw new PackValidationError([
        t({ key: 'pack.structure.sourceField', values: { field } }),
      ]);
    }
  }
  for (const field of ['license', 'attribution'] as const) {
    const value = source[field];
    if (value === undefined || value === null) continue;
    if (typeof value !== 'string') {
      throw new PackValidationError([
        t({ key: 'pack.structure.sourceFieldNull', values: { field } }),
      ]);
    }
  }
  const locale = source['locale'];
  if (locale !== undefined && locale !== null && !isLocale(locale)) {
    throw new PackValidationError([t({ key: 'pack.structure.sourceLocale' })]);
  }
}

// ---- Phase 2: references ----

/** The row a reference sits in: its keyed table and its key. Kept apart rather
 *  than pre-joined so the sentence can name the table in the caller's
 *  language. */
interface Holder {
  table: KeyedTable;
  key: string;
}

/** `kind` decides how it resolves: a pack reference may live in this pack or
 *  another, a vocabulary value may only be the global row. */
export interface ReferenceSite {
  kind: 'pack' | 'vocabulary';
  /** The table being referenced, e.g. 'spell' or 'damage_type'. */
  table: KeyedTable | ClosedTable;
  /** The text in the file, e.g. 'skyriding' or 'srd-5.2.1/fireball'. */
  value: string;
  /** What holds the reference, e.g. `spell "searing-smite"`. */
  heldBy: Holder;
  /** Where in the file, e.g. 'spells[0].damageTypes[0].damageType'. */
  atPath: string;
}

/** Every reference to a row a pack can own. */
export function packReferences(file: PackFile): (ReferenceSite & { table: KeyedTable })[] {
  return collectEveryReference(file).all().filter(
    (site): site is ReferenceSite & { table: KeyedTable } => site.kind === 'pack',
  );
}

/** The holder as one half-sentence: `spell "searing-smite"`. */
function holderText(holder: Holder, t: Translate): string {
  return t({
    key: 'pack.holder',
    values: { table: tableName(holder.table, t), key: holder.key },
  });
}

/** Gathers every reference in a pack file so phase 2 can resolve them. */
class ReferenceCollector {
  private readonly found: ReferenceSite[] = [];

  all(): readonly ReferenceSite[] {
    return this.found;
  }

  /** The limited uses in the file, which the walk passes on its way. */
  readonly resources: { resource: PackResource; atPath: string }[] = [];

  /** A `key` or `source/key` reference: spell, skill, feat, effect, ... */
  addPackReference(
    table: KeyedTable,
    value: string,
    heldBy: Holder,
    atPath: string,
  ): void {
    if (!isNonEmptyString(value)) return;
    this.found.push({ kind: 'pack', table, value, heldBy, atPath });
  }

  /** The same, for a list of references such as `spells: Ref[]`. */
  addPackReferences(
    table: KeyedTable,
    values: readonly string[] | undefined,
    heldBy: Holder,
    atPath: string,
  ): void {
    for (const [index, value] of (values ?? []).entries()) {
      this.addPackReference(table, value, heldBy, `${atPath}[${index}]`);
    }
  }

  /** A closed-vocabulary value: an ability code, a damage type slug, ... */
  addVocabularyReference(table: ClosedTable, value: string, heldBy: Holder, atPath: string): void {
    if (!isNonEmptyString(value)) return;
    this.found.push({ kind: 'vocabulary', table, value, heldBy, atPath });
  }

  /** The same, for a list of values such as `abilities: AbilityCode[]`. */
  addVocabularyReferences(
    table: ClosedTable,
    values: readonly string[] | undefined,
    heldBy: Holder,
    atPath: string,
  ): void {
    for (const [index, value] of (values ?? []).entries()) {
      this.addVocabularyReference(table, value, heldBy, `${atPath}[${index}]`);
    }
  }
}

/** Walks every collection and records every reference it finds. A collection
 *  nobody visits is a reference nobody checks, so each gets its own function. */
function collectEveryReference(file: PackFile): ReferenceCollector {
  const references = new ReferenceCollector();

  for (const [index, skill] of (file.skills ?? []).entries()) {
    collectSkill(references, skill, index);
  }
  for (const [index, tool] of (file.tools ?? []).entries()) {
    collectTool(references, tool, index);
  }
  for (const [index, species] of (file.species ?? []).entries()) {
    collectSpecies(references, species, index);
  }
  for (const [index, background] of (file.backgrounds ?? []).entries()) {
    collectBackground(references, background, index);
  }
  for (const [index, classEntry] of (file.classes ?? []).entries()) {
    collectClass(references, classEntry, index);
  }
  for (const [index, subclass] of (file.subclasses ?? []).entries()) {
    references.addPackReference(
      'class',
      subclass.class,
      { table: 'subclass', key: subclass.key },
      `subclasses[${index}].class`,
    );
    collectSubclass(references, subclass, `subclasses[${index}]`);
  }
  for (const [index, extension] of (file.subclassFeatures ?? []).entries()) {
    references.addPackReference(
      'subclass',
      extension.subclass,
      { table: 'subclass', key: extension.subclass },
      `subclassFeatures[${index}].subclass`,
    );
    collectFeatures(references, extension.features, `subclassFeatures[${index}].features`);
  }
  for (const [index, feat] of (file.feats ?? []).entries()) {
    collectFeat(references, feat, index);
  }
  for (const [index, spell] of (file.spells ?? []).entries()) {
    collectSpell(references, spell, index);
  }
  for (const [index, effect] of (file.effects ?? []).entries()) {
    collectEffect(references, effect, { table: 'effect', key: effect.key }, `effects[${index}]`);
  }
  for (const [index, item] of (file.items ?? []).entries()) {
    collectItem(references, item, index);
  }
  for (const [index, invocation] of (file.invocations ?? []).entries()) {
    collectInvocation(references, invocation, index);
  }
  for (const [index, metamagic] of (file.metamagics ?? []).entries()) {
    if (metamagic.resource !== undefined) {
      references.addPackReference(
        'resource',
        metamagic.resource,
        { table: 'metamagic', key: metamagic.key },
        `metamagics[${index}].resource`,
      );
    }
  }
  for (const [index, premade] of (file.premades ?? []).entries()) {
    collectPremade(references, premade, index);
  }

  return references;
}

function collectSkill(references: ReferenceCollector, skill: PackSkill, index: number): void {
  // Required even for a custom skill: it is still a check against an ability.
  references.addVocabularyReference(
    'ability',
    skill.ability,
    { table: 'skill', key: skill.key },
    `skills[${index}].ability`,
  );
}

function collectTool(references: ReferenceCollector, tool: PackTool, index: number): void {
  if (tool.ability === undefined) return;
  references.addVocabularyReference(
    'ability',
    tool.ability,
    { table: 'tool', key: tool.key },
    `tools[${index}].ability`,
  );
}

function collectSpecies(references: ReferenceCollector, species: PackSpecies, index: number): void {
  for (const [variantIndex, variant] of (species.variants ?? []).entries()) {
    const variantPath = `species[${index}].variants[${variantIndex}]`;

    collectFeatures(references, variant.features, `${variantPath}.features`);
  }
  collectFeatures(references, species.features, `species[${index}].features`);
}

function collectBackground(
  references: ReferenceCollector,
  background: PackBackground,
  index: number,
): void {
  const heldBy: Holder = { table: 'background', key: background.key };
  const atPath = `backgrounds[${index}]`;

  references.addVocabularyReferences('ability', background.abilities, heldBy, `${atPath}.abilities`);
  references.addPackReferences('feat', background.originFeats, heldBy, `${atPath}.originFeats`);
  collectProficiencies(references, heldBy, atPath, background);
  if (background.toolChoice !== undefined) {
    references.addPackReferences(
      'tool',
      background.toolChoice.from,
      heldBy,
      `${atPath}.toolChoice.from`,
    );
  }
  collectStartingEquipment(references, background.startingEquipment, heldBy, atPath);
  collectFeatures(references, background.features, `${atPath}.features`);
}

function collectStartingEquipment(
  references: ReferenceCollector,
  packages: readonly PackStartingEquipment[] | undefined,
  heldBy: Holder,
  atPath: string,
): void {
  for (const [packageIndex, entry] of (packages ?? []).entries()) {
    for (const [entryIndex, line] of entry.entries.entries()) {
      const linePath = `${atPath}.startingEquipment[${packageIndex}].entries[${entryIndex}]`;
      if ('item' in line) {
        references.addPackReference('item', line.item, heldBy, `${linePath}.item`);
      }
      if ('from' in line) {
        references.addPackReferences('item', line.from, heldBy, `${linePath}.from`);
      }
    }
  }
}

function collectResources(
  references: ReferenceCollector,
  resources: readonly PackResource[] | undefined,
  heldBy: Holder,
  atPath: string,
): void {
  for (const [index, resource] of (resources ?? []).entries()) {
    const path = `${atPath}.resources[${index}]`;
    references.resources.push({ resource, atPath: path });
    addTermReferences(references, resource.max, heldBy, `${path}.max`);
    for (const [recoveryIndex, recovery] of resource.recovery.entries()) {
      if (recovery.terms === undefined) continue;
      addTermReferences(
        references,
        recovery.terms,
        heldBy,
        `${path}.recovery[${recoveryIndex}].terms`,
      );
    }
  }
}

function addTermReferences(
  references: ReferenceCollector,
  terms: PackResource['max'],
  heldBy: Holder,
  path: string,
): void {
  for (const [index, term] of terms.entries()) {
    if (term.ability !== undefined) {
      references.addVocabularyReference('ability', term.ability, heldBy, `${path}[${index}].ability`);
    }
    if (term.class !== undefined) {
      references.addPackReference('class', term.class, heldBy, `${path}[${index}].class`);
    }
  }
}

function collectActions(
  references: ReferenceCollector,
  actions: readonly PackAbilityAction[] | undefined,
  heldBy: Holder,
  atPath: string,
): void {
  for (const [actionIndex, action] of (actions ?? []).entries()) {
    const path = `${atPath}.actions[${actionIndex}]`;
    if (action.invocation !== undefined) {
      references.addPackReference('invocation', action.invocation, heldBy, `${path}.invocation`);
    }
    if (action.whileActive !== undefined) {
      references.addPackReference('effect', action.whileActive, heldBy, `${path}.whileActive`);
    }
    if (action.ownSave !== undefined) {
      references.addVocabularyReference(
        'ability',
        action.ownSave.ability,
        heldBy,
        `${path}.ownSave.ability`,
      );
    }
    if (action.slotRestore?.class !== undefined) {
      references.addPackReference(
        'class',
        action.slotRestore.class,
        heldBy,
        `${path}.slotRestore.class`,
      );
    }
    if (action.mitigation?.ability !== undefined) {
      references.addVocabularyReference(
        'ability',
        action.mitigation.ability,
        heldBy,
        `${path}.mitigation.ability`,
      );
    }
    if (action.mitigation?.class !== undefined) {
      references.addPackReference(
        'class',
        action.mitigation.class,
        heldBy,
        `${path}.mitigation.class`,
      );
    }
    if (action.reroll?.ability !== undefined) {
      references.addVocabularyReference(
        'ability',
        action.reroll.ability,
        heldBy,
        `${path}.reroll.ability`,
      );
    }
    if (action.reroll?.class !== undefined) {
      references.addPackReference(
        'class',
        action.reroll.class,
        heldBy,
        `${path}.reroll.class`,
      );
    }
    for (const [costIndex, cost] of (action.costs ?? []).entries()) {
      if (cost.kind === 'resource') {
        references.addPackReference(
          'resource',
          cost.resource,
          heldBy,
          `${path}.costs[${costIndex}].resource`,
        );
      }
    }
    for (const [stepIndex, step] of (action.steps ?? []).entries()) {
      const stepPath = `${path}.steps[${stepIndex}]`;
      if ('ability' in step) {
        references.addVocabularyReference('ability', step.ability, heldBy, `${stepPath}.ability`);
      }
      if (step.kind === 'save' && step.dcAbility !== undefined) {
        references.addVocabularyReference(
          'ability',
          step.dcAbility,
          heldBy,
          `${stepPath}.dcAbility`,
        );
      }
      if (step.kind === 'check' && step.skill !== undefined) {
        references.addPackReference('skill', step.skill, heldBy, `${stepPath}.skill`);
      }
      if (step.kind === 'attack') {
        for (const [damageIndex, damage] of step.damage.entries()) {
          references.addVocabularyReference(
            'damage_type',
            damage.type,
            heldBy,
            `${stepPath}.damage[${damageIndex}].type`,
          );
        }
      }
      if (step.kind === 'damage' && step.type !== undefined) {
        references.addVocabularyReference('damage_type', step.type, heldBy, `${stepPath}.type`);
      }
      if (step.kind === 'damage') {
        for (const [typeIndex, type] of (step.types ?? []).entries()) {
          references.addVocabularyReference(
            'damage_type',
            type,
            heldBy,
            `${stepPath}.types[${typeIndex}]`,
          );
        }
      }
      if ((step.kind === 'damage' || step.kind === 'heal') && step.bonus?.class !== undefined) {
        references.addPackReference('class', step.bonus.class, heldBy, `${stepPath}.bonus.class`);
      }
      if (step.kind === 'apply_effect' && step.condition !== undefined) {
        references.addPackReference(
          'condition',
          step.condition,
          heldBy,
          `${stepPath}.condition`,
        );
      }
      if (step.kind === 'apply_effect' && step.effect !== undefined) {
        references.addPackReference('effect', step.effect, heldBy, `${stepPath}.effect`);
      }
      if (step.kind === 'spend' || step.kind === 'regain') {
        references.addPackReference(
          'resource',
          step.resource,
          heldBy,
          `${stepPath}.resource`,
        );
      }
      if (step.kind === 'regain' && step.amountAbility !== undefined) {
        references.addVocabularyReference(
          'ability',
          step.amountAbility,
          heldBy,
          `${stepPath}.amountAbility`,
        );
      }
      if (step.kind === 'regain' && step.amountClass !== undefined) {
        references.addPackReference(
          'class',
          step.amountClass,
          heldBy,
          `${stepPath}.amountClass`,
        );
      }
    }
  }
}

function collectInvocation(
  references: ReferenceCollector,
  invocation: PackInvocation,
  index: number,
): void {
  const heldBy: Holder = { table: 'invocation', key: invocation.key };
  const atPath = `invocations[${index}]`;
  references.addPackReferences(
    'feature',
    invocation.featurePrereqs,
    heldBy,
    `${atPath}.featurePrereqs`,
  );
  references.addPackReferences(
    'invocation',
    invocation.invocationPrereqs,
    heldBy,
    `${atPath}.invocationPrereqs`,
  );
  references.addPackReferences(
    'subclass',
    invocation.subclassPrereqs,
    heldBy,
    `${atPath}.subclassPrereqs`,
  );
  for (const [effectIndex, effect] of (invocation.effects ?? []).entries()) {
    collectEffect(references, effect, heldBy, `${atPath}.effects[${effectIndex}]`);
  }
  collectResources(references, invocation.resources, heldBy, atPath);
  collectFreeCasts(references, invocation, heldBy, atPath);
}

/** The spells cast without a slot, and the pools that count them. */
function collectFreeCasts(
  references: ReferenceCollector,
  owner: { freeCastResource?: Ref; freeSpells?: readonly { spell: Ref; resource?: Ref }[] },
  heldBy: Holder,
  atPath: string,
): void {
  if (owner.freeCastResource !== undefined) {
    references.addPackReference(
      'resource',
      owner.freeCastResource,
      heldBy,
      `${atPath}.freeCastResource`,
    );
  }
  for (const [index, free] of (owner.freeSpells ?? []).entries()) {
    const path = `${atPath}.freeSpells[${index}]`;
    references.addPackReference('spell', free.spell, heldBy, `${path}.spell`);
    if (free.resource !== undefined) {
      references.addPackReference('resource', free.resource, heldBy, `${path}.resource`);
    }
  }
}

function collectClass(references: ReferenceCollector, classEntry: PackClass, index: number): void {
  const heldBy: Holder = { table: 'class', key: classEntry.key };
  const atPath = `classes[${index}]`;

  if (classEntry.spellcastingAbility !== null && classEntry.spellcastingAbility !== undefined) {
    references.addVocabularyReference(
      'ability',
      classEntry.spellcastingAbility,
      heldBy,
      `${atPath}.spellcastingAbility`,
    );
  }
  for (const [poolIndex, pool] of (classEntry.preparedPool ?? []).entries()) {
    references.addPackReferences(
      'class',
      pool.classes,
      heldBy,
      `${atPath}.preparedPool[${poolIndex}].classes`,
    );
  }
  for (const [grantIndex, grant] of (classEntry.grants ?? []).entries()) {
    references.addVocabularyReference(
      'class_grant_kind',
      grant.kind,
      heldBy,
      `${atPath}.grants[${grantIndex}].kind`,
    );
  }

  for (const [index, change] of (classEntry.grantChanges ?? []).entries()) {
    references.addVocabularyReference(
      'class_grant_kind',
      change.kind,
      heldBy,
      `${atPath}.grantChanges[${index}].kind`,
    );
  }

  collectProficiencies(references, heldBy, atPath, classEntry);
  for (const [index, requirement] of (classEntry.masteryRequirements ?? []).entries()) {
    references.addVocabularyReference(
      'weapon_category',
      requirement.category,
      heldBy,
      `${atPath}.masteryRequirements[${index}].category`,
    );
    references.addVocabularyReferences(
      'weapon_property',
      requirement.properties,
      heldBy,
      `${atPath}.masteryRequirements[${index}].properties`,
    );
  }
  for (const [index, prereq] of (classEntry.multiclassPrereqs ?? []).entries()) {
    references.addVocabularyReferences(
      'ability',
      prereq.from,
      heldBy,
      `${atPath}.multiclassPrereqs[${index}].from`,
    );
  }
  for (const [index, ref] of (classEntry.skillChoice?.from ?? []).entries()) {
    references.addPackReference(
      'skill',
      ref,
      heldBy,
      `${atPath}.skillChoice.from[${index}]`,
    );
  }
  for (const [index, ref] of (classEntry.toolChoice?.from ?? []).entries()) {
    references.addPackReference(
      'tool',
      ref,
      heldBy,
      `${atPath}.toolChoice.from[${index}]`,
    );
  }
  for (const [index, ref] of (classEntry.multiclass?.skillChoice?.from ?? []).entries()) {
    references.addPackReference(
      'skill',
      ref,
      heldBy,
      `${atPath}.multiclass.skillChoice.from[${index}]`,
    );
  }
  for (const [index, ref] of (classEntry.multiclass?.toolChoice?.from ?? []).entries()) {
    references.addPackReference(
      'tool',
      ref,
      heldBy,
      `${atPath}.multiclass.toolChoice.from[${index}]`,
    );
  }
  for (const [index, entry] of (classEntry.multiclass?.tools ?? []).entries()) {
    references.addPackReference(
      'tool',
      entry.tool,
      heldBy,
      `${atPath}.multiclass.tools[${index}].tool`,
    );
  }
  references.addPackReferences('spell', classEntry.spells, heldBy, `${atPath}.spells`);
  for (const [index, damage] of (classEntry.cantripDamageDice ?? []).entries()) {
    references.addPackReference(
      'spell',
      damage.spell,
      heldBy,
      `${atPath}.cantripDamageDice[${index}].spell`,
    );
  }
  collectStartingEquipment(references, classEntry.startingEquipment, heldBy, atPath);
  collectResources(references, classEntry.resources, heldBy, atPath);
  collectFeatures(references, classEntry.features, `${atPath}.features`);

  for (const [subclassIndex, subclass] of (classEntry.subclasses ?? []).entries()) {
    collectSubclass(references, subclass, `${atPath}.subclasses[${subclassIndex}]`);
  }
}

function collectSubclass(references: ReferenceCollector, subclass: PackSubclass, atPath: string): void {
  const heldBy: Holder = { table: 'subclass', key: subclass.key };

  if (subclass.spellcastingAbility !== null && subclass.spellcastingAbility !== undefined) {
    references.addVocabularyReference(
      'ability',
      subclass.spellcastingAbility,
      heldBy,
      `${atPath}.spellcastingAbility`,
    );
  }
  references.addPackReferences('spell', subclass.spells, heldBy, `${atPath}.spells`);
  collectProficiencies(references, heldBy, atPath, subclass);
  collectFeatures(references, subclass.features, `${atPath}.features`);
}

/** The proficiency lists a class and a subclass both carry. `armourTypes` is not
 *  one of them: armour_type is a CHECK, not a seeded table, so phase 3 refuses it. */
interface ProficiencyGrants {
  skills?: PackSkillRef[];
  tools?: PackToolRef[];
  weaponCategories?: string[];
  savingThrows?: string[];
}

function collectProficiencies(
  references: ReferenceCollector,
  heldBy: Holder,
  atPath: string,
  grants: ProficiencyGrants,
): void {
  for (const [index, skill] of (grants.skills ?? []).entries()) {
    references.addPackReference('skill', skill.skill, heldBy, `${atPath}.skills[${index}].skill`);
  }
  for (const [index, tool] of (grants.tools ?? []).entries()) {
    references.addPackReference('tool', tool.tool, heldBy, `${atPath}.tools[${index}].tool`);
  }
  references.addVocabularyReferences(
    'weapon_category',
    grants.weaponCategories,
    heldBy,
    `${atPath}.weaponCategories`,
  );
  references.addVocabularyReferences(
    'ability',
    grants.savingThrows,
    heldBy,
    `${atPath}.savingThrows`,
  );
}

function collectFeat(references: ReferenceCollector, feat: PackFeat, index: number): void {
  const heldBy: Holder = { table: 'feat', key: feat.key };
  const atPath = `feats[${index}]`;

  references.addVocabularyReference('feat_category', feat.category, heldBy, `${atPath}.category`);
  for (const [prereqIndex, prereq] of (feat.abilityPrereqs ?? []).entries()) {
    references.addVocabularyReference(
      'ability',
      prereq.ability,
      heldBy,
      `${atPath}.abilityPrereqs[${prereqIndex}].ability`,
    );
  }
  for (const [effectIndex, effect] of (feat.effects ?? []).entries()) {
    collectEffect(references, effect, heldBy, `${atPath}.effects[${effectIndex}]`);
  }
  collectResources(references, feat.resources, heldBy, atPath);
  references.addPackReferences('spell', feat.grantedSpells, heldBy, `${atPath}.grantedSpells`);
  for (const [groupIndex, group] of (feat.featurePrereqs ?? []).entries()) {
    references.addPackReferences(
      'feature',
      group.from,
      heldBy,
      `${atPath}.featurePrereqs[${groupIndex}].from`,
    );
  }
  collectChoices(references, feat.choices, heldBy, atPath);
  collectFreeCasts(references, feat, heldBy, atPath);
}

function collectSpell(references: ReferenceCollector, spell: PackSpell, index: number): void {
  const heldBy: Holder = { table: 'spell', key: spell.key };
  references.addPackReferences('class', spell.classes, heldBy, `spells[${index}].classes`);
  collectActions(references, spell.actions, heldBy, `spells[${index}]`);
  for (const [damageIndex, damage] of (spell.damageTypes ?? []).entries()) {
    references.addVocabularyReference(
      'damage_type',
      damage.damageType,
      heldBy,
      `spells[${index}].damageTypes[${damageIndex}].damageType`,
    );
  }
  for (const [effectIndex, effect] of (spell.effects ?? []).entries()) {
    collectEffect(
      references,
      effect,
      heldBy,
      `spells[${index}].effects[${effectIndex}]`,
    );
  }
  collectDamageModifiers(
    references,
    heldBy,
    `spells[${index}].damageModifiers`,
    spell.damageModifiers,
  );
}

function collectItem(references: ReferenceCollector, item: PackItem, index: number): void {
  const heldBy: Holder = { table: 'item', key: item.key };
  const atPath = `items[${index}]`;

  if (item.weapon?.damageType !== undefined) {
    references.addVocabularyReference(
      'damage_type',
      item.weapon.damageType,
      heldBy,
      `${atPath}.weapon.damageType`,
    );
  }
  if (item.weapon?.ammunition !== undefined) {
    references.addPackReference(
      'item',
      item.weapon.ammunition,
      heldBy,
      `${atPath}.weapon.ammunition`,
    );
  }
  for (const [effectIndex, effect] of (item.effects ?? []).entries()) {
    collectEffect(references, effect, heldBy, `${atPath}.effects[${effectIndex}]`);
  }
  collectActions(references, item.actions, heldBy, atPath);
  collectDamageModifiers(references, heldBy, `${atPath}.damageModifiers`, item.damageModifiers);
}

function collectPremade(
  references: ReferenceCollector,
  premade: PackPremade,
  index: number,
): void {
  const heldBy: Holder = { table: 'premade', key: premade.key };
  const atPath = `premades[${index}]`;

  references.addPackReference('class', premade.class, heldBy, `${atPath}.class`);
  references.addPackReference('species', premade.species, heldBy, `${atPath}.species`);
  if (premade.variant !== undefined) {
    references.addPackReference('species_variant', premade.variant, heldBy, `${atPath}.variant`);
  }
  references.addPackReference('background', premade.background, heldBy, `${atPath}.background`);
}

/** Features nest inside the thing that owns them, never inside another feature. */
function collectFeatures(
  references: ReferenceCollector,
  features: readonly PackFeature[] | undefined,
  atPath: string,
): void {
  for (const [index, feature] of (features ?? []).entries()) {
    const featurePath = `${atPath}[${index}]`;
    const heldBy: Holder = { table: 'feature', key: feature.key };

    references.addPackReferences('spell', feature.spells, heldBy, `${featurePath}.spells`);
    if (feature.replaces !== undefined) {
      references.addPackReference('feature', feature.replaces, heldBy, `${featurePath}.replaces`);
    }
    if (feature.expands !== undefined) {
      references.addPackReference('feature', feature.expands, heldBy, `${featurePath}.expands`);
    }
    for (const [grantIndex, granted] of (feature.grantedSpells ?? []).entries()) {
      references.addPackReference(
        'spell',
        granted.spell,
        heldBy,
        `${featurePath}.grantedSpells[${grantIndex}].spell`,
      );
      if (granted.swapClass !== undefined) {
        references.addPackReference(
          'class',
          granted.swapClass,
          heldBy,
          `${featurePath}.grantedSpells[${grantIndex}].swapClass`,
        );
      }
    }
    for (const [effectIndex, effect] of (feature.effects ?? []).entries()) {
      collectEffect(references, effect, heldBy, `${featurePath}.effects[${effectIndex}]`);
    }
    collectDamageModifiers(
      references,
      heldBy,
      `${featurePath}.damageModifiers`,
      feature.damageModifiers,
    );
    collectChoices(references, feature.choices, heldBy, featurePath);
    collectFreeCasts(references, feature, heldBy, featurePath);
    collectResources(references, feature.resources, heldBy, featurePath);
    collectActions(references, feature.actions, heldBy, featurePath);
    collectFeatures(references, feature.options, `${featurePath}.options`);
  }
}

function collectChoices(
  references: ReferenceCollector,
  choices: readonly PackFeatureChoice[] | undefined,
  heldBy: Holder,
  ownerPath: string,
): void {
  for (const [choiceIndex, choice] of (choices ?? []).entries()) {
    const choicePath = `${ownerPath}.choices[${choiceIndex}]`;
    if (choice.spellClass !== undefined) {
      references.addPackReference('class', choice.spellClass, heldBy, `${choicePath}.spellClass`);
    }
    references.addPackReferences(
      'class',
      choice.spellClasses,
      heldBy,
      `${choicePath}.spellClasses`,
    );
    if (choice.invocation !== undefined) {
      references.addPackReference(
        'invocation',
        choice.invocation.ref,
        heldBy,
        `${choicePath}.invocation.ref`,
      );
    }
    for (const [optionIndex, option] of (choice.options ?? []).entries()) {
      const atPath = `${choicePath}.options[${optionIndex}]`;
      if ('skill' in option) {
        references.addPackReference('skill', option.skill, heldBy, `${atPath}.skill`);
      } else if ('tool' in option) {
        references.addPackReference('tool', option.tool, heldBy, `${atPath}.tool`);
      } else if ('language' in option) {
        references.addPackReference('language', option.language, heldBy, `${atPath}.language`);
      } else if ('feat' in option) {
        references.addPackReference('feat', option.feat, heldBy, `${atPath}.feat`);
      } else if ('spell' in option) {
        references.addPackReference('spell', option.spell, heldBy, `${atPath}.spell`);
      } else if ('ability' in option) {
        references.addVocabularyReference('ability', option.ability, heldBy, `${atPath}.ability`);
      } else if ('feature' in option) {
        references.addPackReference('feature', option.feature, heldBy, `${atPath}.feature`);
      } else if ('invocation' in option) {
        references.addPackReference(
          'invocation',
          option.invocation,
          heldBy,
          `${atPath}.invocation`,
        );
      } else if ('metamagic' in option) {
        references.addPackReference(
          'metamagic',
          option.metamagic,
          heldBy,
          `${atPath}.metamagic`,
        );
      }
    }
  }
}

function collectEffect(
  references: ReferenceCollector,
  effect: PackEffect,
  heldBy: Holder,
  atPath: string,
): void {
  for (const [index, modifier] of (effect.rollModifiers ?? []).entries()) {
    references.addVocabularyReference(
      'roll_scope',
      modifier.scope,
      heldBy,
      `${atPath}.rollModifiers[${index}].scope`,
    );
    if (modifier.damageType !== undefined) {
      references.addVocabularyReference(
        'damage_type',
        modifier.damageType,
        heldBy,
        `${atPath}.rollModifiers[${index}].damageType`,
      );
    }
    if (modifier.spell?.class !== undefined) {
      references.addPackReference(
        'class',
        modifier.spell.class,
        heldBy,
        `${atPath}.rollModifiers[${index}].spell.class`,
      );
    }
    if (modifier.spell?.damageType !== undefined) {
      references.addVocabularyReference(
        'damage_type',
        modifier.spell.damageType,
        heldBy,
        `${atPath}.rollModifiers[${index}].spell.damageType`,
      );
    }
    if (modifier.ability !== undefined) {
      references.addVocabularyReference(
        'ability',
        modifier.ability,
        heldBy,
        `${atPath}.rollModifiers[${index}].ability`,
      );
    }
    if (modifier.basis !== undefined) {
      references.addVocabularyReference(
        'ability',
        modifier.basis,
        heldBy,
        `${atPath}.rollModifiers[${index}].basis`,
      );
    }
    if (modifier.skill !== undefined) {
      references.addPackReference(
        'skill',
        modifier.skill,
        heldBy,
        `${atPath}.rollModifiers[${index}].skill`,
      );
    }
    if (modifier.when !== undefined && modifier.when.kind === 'ability_at_least') {
      references.addVocabularyReference(
        'ability',
        modifier.when.ability,
        heldBy,
        `${atPath}.rollModifiers[${index}].when.ability`,
      );
    }
  }
  for (const [index, trait] of (effect.traits ?? []).entries()) {
    const path = `${atPath}.traits[${index}]`;
    if (trait.ability !== undefined) {
      references.addVocabularyReference('ability', trait.ability, heldBy, `${path}.ability`);
    }
    if (trait.spell !== undefined) {
      references.addPackReference('spell', trait.spell, heldBy, `${path}.spell`);
    }
    if (trait.resource !== undefined) {
      references.addPackReference('resource', trait.resource, heldBy, `${path}.resource`);
    }
  }
  if (effect.whileActive !== undefined) {
    references.addPackReference('effect', effect.whileActive, heldBy, `${atPath}.whileActive`);
  }
  if (effect.cantripRange !== undefined) {
    references.addPackReference(
      'class',
      effect.cantripRange.class,
      heldBy,
      `${atPath}.cantripRange.class`,
    );
  }
  const armourClass = effect.armourClass;
  if (armourClass !== undefined) {
    for (const [index, ability] of (armourClass.abilities ?? []).entries()) {
      references.addVocabularyReference(
        'ability',
        ability,
        heldBy,
        `${atPath}.armourClass.abilities[${index}]`,
      );
    }
  }
  for (const [index, modifier] of (effect.modifiers ?? []).entries()) {
    references.addVocabularyReference(
      'ability',
      modifier.ability,
      heldBy,
      `${atPath}.modifiers[${index}].ability`,
    );
  }
  for (const [index, property] of (effect.weaponProperties ?? []).entries()) {
    references.addVocabularyReference(
      'weapon_property',
      property,
      heldBy,
      `${atPath}.weaponProperties[${index}]`,
    );
  }
  for (const [index, language] of (effect.languages ?? []).entries()) {
    references.addPackReference('language', language, heldBy, `${atPath}.languages[${index}]`);
  }
  for (const [index, modifier] of (effect.conditionModifiers ?? []).entries()) {
    references.addPackReference(
      'condition',
      modifier.condition,
      heldBy,
      `${atPath}.conditionModifiers[${index}].condition`,
    );
  }
}

function collectDamageModifiers(
  references: ReferenceCollector,
  heldBy: Holder,
  atPath: string,
  modifiers: readonly { damageType: string }[] | undefined,
): void {
  for (const [index, modifier] of (modifiers ?? []).entries()) {
    references.addVocabularyReference(
      'damage_type',
      modifier.damageType,
      heldBy,
      `${atPath}[${index}].damageType`,
    );
  }
}

/** The message for one reference that did not resolve. */
function describeUnresolved(
  site: ReferenceSite,
  reason: 'no-such-key' | 'no-such-pack',
  t: Translate,
  missingPack?: string,
): string {
  if (reason === 'no-such-pack') {
    return t({
      key: 'pack.reference.packMissing',
      values: {
        heldBy: holderText(site.heldBy, t),
        value: site.value,
        pack: missingPack ?? '',
      },
    });
  }
  return t({
    key: 'pack.reference.missing',
    values: {
      table: tableName(site.table, t),
      value: site.value,
      heldBy: holderText(site.heldBy, t),
      atPath: site.atPath,
    },
  });
}

/** The keys the file itself declares. A bare reference means "this pack's own
 *  row", and after import that is exactly this set -- not the same pack's old
 *  rows, which the replace loop is about to rewrite or remove. */
export function declaredKeys(file: PackFile): Map<KeyedTable, Set<string>> {
  const keys = new Map<KeyedTable, Set<string>>();
  const add = (table: KeyedTable, key: unknown): void => {
    if (!isNonEmptyString(key)) return;
    const set = keys.get(table);
    if (set) set.add(key);
    else keys.set(table, new Set([key]));
  };
  const addActions = (actions: readonly PackAbilityAction[] | undefined): void => {
    for (const action of actions ?? []) {
      add('ability_action', action.key);
      for (const [index, step] of (action.steps ?? []).entries()) {
        if (step.kind === 'apply_effect' && step.duration !== undefined) {
          add('duration', `${action.key}-${index + 1}`);
        }
      }
    }
  };
  const addResources = (list: readonly PackResource[] | undefined): void => {
    for (const resource of list ?? []) add('resource', resource.key);
  };
  const addFeatures = (features: readonly PackFeature[] | undefined): void => {
    for (const feature of features ?? []) {
      add('feature', feature.key);
      for (const effect of feature.effects ?? []) add('effect', effect.key);
      addResources(feature.resources);
      addActions(feature.actions);
      addFeatures(feature.options);
    }
  };

  for (const entry of file.skills ?? []) add('skill', entry.key);
  for (const entry of file.tools ?? []) add('tool', entry.key);
  for (const entry of file.languages ?? []) add('language', entry.key);
  for (const entry of file.conditions ?? []) add('condition', entry.key);

  for (const entry of file.species ?? []) {
    add('species', entry.key);
    addFeatures(entry.features);
    for (const variant of entry.variants ?? []) {
      add('species_variant', variant.key);
      addFeatures(variant.features);
    }
  }
  for (const entry of file.backgrounds ?? []) {
    add('background', entry.key);
    addFeatures(entry.features);
    for (const starting of entry.startingEquipment ?? []) {
      add('starting_equipment_option', starting.key);
    }
  }
  for (const entry of file.classes ?? []) {
    add('class', entry.key);
    addResources(entry.resources);
    addFeatures(entry.features);
    for (const starting of entry.startingEquipment ?? []) {
      add('starting_equipment_option', starting.key);
    }
    for (const subclass of entry.subclasses ?? []) {
      add('subclass', subclass.key);
      addFeatures(subclass.features);
    }
  }
  for (const subclass of file.subclasses ?? []) {
    add('subclass', subclass.key);
    addFeatures(subclass.features);
  }
  for (const extension of file.subclassFeatures ?? []) {
    addFeatures(extension.features);
  }
  for (const entry of file.feats ?? []) {
    add('feat', entry.key);
    addResources(entry.resources);
    for (const effect of entry.effects ?? []) add('effect', effect.key);
  }
  for (const entry of file.spells ?? []) {
    add('spell', entry.key);
    addActions(entry.actions);
    for (const effect of entry.effects ?? []) add('effect', effect.key);
  }
  for (const entry of file.effects ?? []) add('effect', entry.key);
  for (const entry of file.items ?? []) {
    add('item', entry.key);
    addActions(entry.actions);
    for (const effect of entry.effects ?? []) add('effect', effect.key);
  }
  for (const entry of file.invocations ?? []) {
    add('invocation', entry.key);
    addResources(entry.resources);
    for (const effect of entry.effects ?? []) add('effect', effect.key);
  }
  for (const entry of file.metamagics ?? []) add('metamagic', entry.key);
  for (const entry of file.premades ?? []) add('premade', entry.key);

  return keys;
}

/** The four vocabularies a pack may extend. The table name and the collection
 *  that declares it differ: `condition` is declared in `conditions`. */
const PACK_EXTENSIBLE_VOCABULARY = [
  { table: 'skill', declaredIn: 'skills' },
  { table: 'tool', declaredIn: 'tools' },
  { table: 'language', declaredIn: 'languages' },
  { table: 'condition', declaredIn: 'conditions' },
] as const satisfies readonly { table: KeyedTable; declaredIn: ExtendableCollection }[];

type ExtendableCollection = 'skills' | 'tools' | 'languages' | 'conditions';

/** A pack may add vocabulary, but not redefine a global slug. On `condition`
 *  that is what stops two packs producing two "Poisoned" rows. A CHECK cannot
 *  express it: it compares the file against rows that already exist. */
async function findRedefinedGlobalVocabulary(
  port: DatabasePort,
  file: PackFile,
  t: Translate,
): Promise<string[]> {
  const problems: string[] = [];
  for (const { table, declaredIn } of PACK_EXTENSIBLE_VOCABULARY) {
    for (const entry of file[declaredIn] ?? []) {
      if (!isNonEmptyString(entry.key)) continue;
      const existing = await port.get<{ id: number }>(
        `SELECT id FROM "${table}" WHERE source_id IS NULL AND slug = ?`,
        [entry.key],
      );
      if (!existing) continue;
      problems.push(
        t({
          key: 'pack.reference.global',
          values: { table: tableName(table, t), key: entry.key },
        }),
      );
    }
  }
  return problems;
}

/** An unseeded vocabulary table is reported apart from an unknown value: the
 *  first means missing seed data, the second means a bad pack. */
export async function validateReferences(
  port: DatabasePort,
  file: PackFile,
  t: Translate = defaultTranslate,
): Promise<string[]> {
  const missingSeedTables = await findTablesWithNoSeedData(port);
  if (missingSeedTables.length > 0) {
    return missingSeedTables.map((table) =>
      t({ key: 'pack.reference.noSeed', values: { table: tableName(table, t) } }),
    );
  }

  const problems = await findRedefinedGlobalVocabulary(port, file, t);
  problems.push(...premadeProblems(file, t));
  problems.push(...masteryRequirementProblems(file, t));
  problems.push(...multiclassPrereqProblems(file, t));
  problems.push(...(await replacementProblems(port, file, t)));
  const references = collectEveryReference(file);
  problems.push(...resourceProblems(references, t));
  const declared = declaredKeys(file);
  for (const site of references.all()) {
    const problem = await checkOne(site, port, file.source.key, declared, t);
    if (problem !== undefined) problems.push(problem);
  }
  return problems;
}

/** Limited uses say how many there are: something is added up, or a table
 *  gives the number at each level. */
function resourceProblems({ resources }: ReferenceCollector, t: Translate): string[] {
  return resources
    .filter(({ resource }) => !hasMax(resource))
    .map(({ atPath }) => t({ key: 'pack.resource.noMax', values: { path: atPath } }));
}

function hasMax({ max, maxByLevel = [] }: PackResource): boolean {
  if (max.some(({ kind }) => !RESOURCE_TERM_KINDS.includes(kind))) return false;
  return max.length > 0 || maxByLevel.length > 0;
}

/** A premade names four things and nothing else. The keys are unique in the
 *  database, but a duplicate in one file would otherwise fail after BEGIN. */
function premadeProblems(file: PackFile, t: Translate): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const [index, premade] of (file.premades ?? []).entries()) {
    const atPath = `premades[${index}]`;
    for (const field of ['key', 'name', 'class', 'species', 'background'] as const) {
      if (!isNonEmptyString(premade[field])) {
        problems.push(t({ key: 'pack.premade.field', values: { path: atPath, field } }));
      }
    }
    if (isNonEmptyString(premade.key)) {
      if (seen.has(premade.key)) {
        problems.push(
          t({ key: 'pack.premade.duplicateKey', values: { path: atPath, key: premade.key } }),
        );
      }

      seen.add(premade.key);
    }
    if (premade.variant !== undefined && !isNonEmptyString(premade.variant)) {
      problems.push(t({ key: 'pack.premade.variant', values: { path: atPath } }));
    }
  }
  return problems;
}

/** A requirement only makes sense inside a category the class may master, and
 *  each category needs at least one property to test. Reference existence is
 *  checked by the vocabulary pass; this is the cross-field rule. */
function masteryRequirementProblems(file: PackFile, t: Translate): string[] {
  const problems: string[] = [];
  for (const [classIndex, classEntry] of (file.classes ?? []).entries()) {
    const allowed = new Set(classEntry.weaponCategories ?? []);
    for (const [index, requirement] of (classEntry.masteryRequirements ?? []).entries()) {
      const atPath = `classes[${classIndex}].masteryRequirements[${index}]`;
      if (!allowed.has(requirement.category)) {
        problems.push(
          t({
            key: 'pack.mastery.category',
            values: { path: atPath, category: requirement.category, class: classIndex },
          }),
        );
      }
      const properties = requirement.properties ?? [];
      if (properties.length === 0) {
        problems.push(t({ key: 'pack.mastery.propertiesEmpty', values: { path: atPath } }));
      }
      if (new Set(properties).size !== properties.length) {
        problems.push(t({ key: 'pack.mastery.propertiesRepeat', values: { path: atPath } }));
      }
    }
  }
  return problems;
}

/** A group must name at least one ability and ask for no more than it lists.
 *  The score range is a database CHECK too; this reports it before BEGIN. */
function multiclassPrereqProblems(file: PackFile, t: Translate): string[] {
  const problems: string[] = [];
  for (const [classIndex, classEntry] of (file.classes ?? []).entries()) {
    for (const [index, prereq] of (classEntry.multiclassPrereqs ?? []).entries()) {
      const atPath = `classes[${classIndex}].multiclassPrereqs[${index}]`;
      const abilities = prereq.from ?? [];
      if (abilities.length === 0) {
        problems.push(t({ key: 'pack.multiclass.from', values: { path: atPath } }));
      }
      if (!Number.isInteger(prereq.choose) || prereq.choose < 1) {
        problems.push(t({ key: 'pack.multiclass.choose', values: { path: atPath } }));
      } else if (prereq.choose > abilities.length) {
        problems.push(
          t({
            key: 'pack.multiclass.chooseTooMany',
            values: { path: atPath, choose: prereq.choose, total: abilities.length },
          }),
        );
      }
      if (
        !Number.isInteger(prereq.minScore) ||
        prereq.minScore < 1 ||
        prereq.minScore > 20
      ) {
        problems.push(t({ key: 'pack.multiclass.minScore', values: { path: atPath } }));
      }
      if (new Set(abilities).size !== abilities.length) {
        problems.push(t({ key: 'pack.multiclass.fromRepeat', values: { path: atPath } }));
      }
    }
  }
  return problems;
}

async function findTablesWithNoSeedData(port: DatabasePort): Promise<ClosedTable[]> {
  const empty: ClosedTable[] = [];
  for (const table of Object.keys(CLOSED_TABLES) as ClosedTable[]) {
    const size = await vocabularySize(port, table);
    if (size === 0) empty.push(table);
  }
  return empty;
}

async function checkOne(
  site: ReferenceSite,
  port: DatabasePort,
  ownSourceKey: string,
  declared: ReadonlyMap<KeyedTable, ReadonlySet<string>>,
  t: Translate,
): Promise<string | undefined> {
  if (site.kind === 'vocabulary') {
    const result = await resolveCode(port, site.table as ClosedTable, site.value);
    if (result.found) return undefined;
    return t({
      key: 'pack.reference.unknown',
      values: {
        value: site.value,
        heldBy: holderText(site.heldBy, t),
        atPath: site.atPath,
        table: tableName(site.table, t),
      },
    });
  }

  const table = site.table as KeyedTable;
  const { source, key } = parseReference(site.value);
  if (source === null) {
    if (declared.get(table)?.has(key)) return undefined;
    const global = await resolveReference(port, table, site.value, null);
    if (global.found) return undefined;
    return describeUnresolved(site, 'no-such-key', t);
  }

  if (source === ownSourceKey) {
    if (declared.get(table)?.has(key)) return undefined;
    return describeUnresolved(site, 'no-such-key', t);
  }

  const result = await resolveReference(port, table, site.value, null);
  if (result.found) return undefined;
  if (result.reason === 'no-such-pack') {
    return describeUnresolved(site, result.reason, t, result.source ?? undefined);
  }
  return describeUnresolved(site, result.reason, t);
}

/** Runs phase 1 then phase 2, and throws once with everything found. Content
 *  gaps are warnings: the parts the app can represent still import. */
export interface PackValidationResult {
  file: PackFile;
  warnings: string[];
}

export async function validatePack(
  port: DatabasePort,
  input: unknown,
  t: Translate = defaultTranslate,
): Promise<PackValidationResult> {
  const { file, warnings } = validateStructure(input, t);
  const problems = await validateReferences(port, file, t);
  if (problems.length > 0) throw new PackValidationError(problems);
  return { file, warnings: [...warnings, ...packWarnings(file, t)] };
}

/** Findings that keep the pack importable. A typo in the file is still
 *  visible, but the rest of the pack is not lost. */
export function packWarnings(file: PackFile, t: Translate = defaultTranslate): string[] {
  const warnings: string[] = [];
  warnings.push(...featureChoiceWarnings(file, t));
  warnings.push(...backgroundToolChoiceWarnings(file, t));
  warnings.push(...preparedCountWarnings(file, t));
  warnings.push(...attackCountWarnings(file, t));
  warnings.push(...resourceWarnings(file, t));
  warnings.push(...actionWarnings(file, t));
  warnings.push(...castingProgressionWarnings(file, t));
  warnings.push(...effectWarnings(file, t));
  return warnings;
}

/** A resource's uses table is content, and the importer keeps the highest total
 *  for a repeated level. An out-of-range value would reach the SQL CHECK, so
 *  name the path here first. */
function resourceWarnings(file: PackFile, t: Translate): string[] {
  const warnings: string[] = [];
  for (const [index, classEntry] of (file.classes ?? []).entries()) {
    collectResourceWarnings(
      classEntry.resources ?? [],
      warnings,
      `classes[${index}].resources`,
      t,
    );
    collectFeatureResourceWarnings(
      classEntry.features ?? [],
      warnings,
      `classes[${index}].features`,
      t,
    );
    for (const [subIndex, subclass] of (classEntry.subclasses ?? []).entries()) {
      collectFeatureResourceWarnings(
        subclass.features ?? [],
        warnings,
        `classes[${index}].subclasses[${subIndex}].features`,
        t,
      );
    }
  }
  for (const [index, species] of (file.species ?? []).entries()) {
    collectFeatureResourceWarnings(
      species.features ?? [],
      warnings,
      `species[${index}].features`,
      t,
    );
  }
  for (const [index, background] of (file.backgrounds ?? []).entries()) {
    collectFeatureResourceWarnings(
      background.features ?? [],
      warnings,
      `backgrounds[${index}].features`,
      t,
    );
  }
  for (const [index, feat] of (file.feats ?? []).entries()) {
    collectResourceWarnings(feat.resources ?? [], warnings, `feats[${index}].resources`, t);
  }
  return warnings;
}

function collectFeatureResourceWarnings(
  features: readonly PackFeature[],
  warnings: string[],
  path: string,
  t: Translate,
): void {
  for (const [index, feature] of features.entries()) {
    const at = `${path}[${index}]`;
    collectResourceWarnings(feature.resources ?? [], warnings, `${at}.resources`, t);
    collectFeatureResourceWarnings(feature.options ?? [], warnings, `${at}.options`, t);
  }
}

function collectResourceWarnings(
  resources: readonly PackResource[],
  warnings: string[],
  path: string,
  t: Translate,
): void {
  for (const [index, resource] of resources.entries()) {
    const at = `${path}[${index}]`;
    if (
      resource.minimum !== undefined &&
      (!Number.isInteger(resource.minimum) || resource.minimum < 0)
    ) {
      warnings.push(t({ key: 'pack.warning.negativeMinimum', values: { path: at } }));
    }
    for (const [recoveryIndex, recovery] of resource.recovery.entries()) {
      const from = recovery.fromLevel;
      if (from !== undefined && (!Number.isInteger(from) || from < 1 || from > 20)) {
        const recoveryAt = `${at}.recovery[${recoveryIndex}]`;
        warnings.push(t({ key: 'pack.warning.fromLevelRange', values: { path: recoveryAt } }));
      }
      const dice = recovery.restDice;
      if (dice !== undefined) {
        const diceAt = `${at}.recovery[${recoveryIndex}]`;
        if (!/^[1-9]\d*d[1-9]\d*$/.test(dice)) {
          warnings.push(t({ key: 'pack.warning.restDiceFormat', values: { path: diceAt } }));
        }
        if (recovery.event !== 'long_rest') {
          warnings.push(t({ key: 'pack.warning.restDiceEvent', values: { path: diceAt } }));
        }
      }
    }
    const seen = new Set<number>();
    for (const [rowIndex, row] of (resource.maxByLevel ?? []).entries()) {
      const rowAt = `${at}.maxByLevel[${rowIndex}]`;
      if (!Number.isInteger(row.level) || row.level < 1 || row.level > 20) {
        warnings.push(t({ key: 'pack.warning.levelRange', values: { path: rowAt } }));
      }
      if (!Number.isInteger(row.max) || row.max < 0) {
        warnings.push(t({ key: 'pack.warning.negativeMax', values: { path: rowAt } }));
      }
      if (seen.has(row.level)) {
        warnings.push(
          t({ key: 'pack.warning.repeatLevel', values: { path: rowAt, level: row.level } }),
        );
      }
      seen.add(row.level);
    }
  }
}

/** A reaction's row is mostly optional, so a value the SQL CHECK would refuse
 *  is named here first: a reroll's kind needs its base, and a reduction that
 *  subtracts needs dice or a class level to subtract. */
function actionWarnings(file: PackFile, t: Translate): string[] {
  const warnings: string[] = [];
  for (const [index, classEntry] of (file.classes ?? []).entries()) {
    collectFeatureActionWarnings(
      classEntry.features,
      `classes[${index}].features`,
      warnings,
      t,
    );
    for (const [subIndex, subclass] of (classEntry.subclasses ?? []).entries()) {
      collectFeatureActionWarnings(
        subclass.features,
        `classes[${index}].subclasses[${subIndex}].features`,
        warnings,
        t,
      );
    }
  }
  for (const [index, species] of (file.species ?? []).entries()) {
    collectFeatureActionWarnings(species.features, `species[${index}].features`, warnings, t);
    for (const [variantIndex, variant] of (species.variants ?? []).entries()) {
      collectFeatureActionWarnings(
        variant.features,
        `species[${index}].variants[${variantIndex}].features`,
        warnings,
        t,
      );
    }
  }
  for (const [index, background] of (file.backgrounds ?? []).entries()) {
    collectFeatureActionWarnings(
      background.features,
      `backgrounds[${index}].features`,
      warnings,
      t,
    );
  }
  for (const [index, spell] of (file.spells ?? []).entries()) {
    collectActionWarnings(spell.actions, `spells[${index}].actions`, warnings, t);
  }
  for (const [index, item] of (file.items ?? []).entries()) {
    collectActionWarnings(item.actions, `items[${index}].actions`, warnings, t);
  }
  return warnings;
}

function collectFeatureActionWarnings(
  features: readonly PackFeature[] | undefined,
  path: string,
  warnings: string[],
  t: Translate,
): void {
  for (const [index, feature] of (features ?? []).entries()) {
    const at = `${path}[${index}]`;
    collectActionWarnings(feature.actions, `${at}.actions`, warnings, t);
    collectFeatureActionWarnings(feature.options, `${at}.options`, warnings, t);
  }
}

function collectActionWarnings(
  actions: readonly PackAbilityAction[] | undefined,
  path: string,
  warnings: string[],
  t: Translate,
): void {
  for (const [index, action] of (actions ?? []).entries()) {
    const at = `${path}[${index}]`;
    if (action.mitigation !== undefined) {
      const mitigation = action.mitigation;
      if (
        mitigation.operation === 'reduce' &&
        mitigation.dice === undefined &&
        mitigation.class === undefined
      ) {
        warnings.push(t({ key: 'pack.warning.mitigationValue', values: { path: at } }));
      }
      if (
        mitigation.multiplier !== undefined &&
        (!Number.isInteger(mitigation.multiplier) || mitigation.multiplier < 1)
      ) {
        warnings.push(
          t({ key: 'pack.warning.mitigationMultiplier', values: { path: at } }),
        );
      }
    }
    if (action.reroll !== undefined) {
      const reroll = action.reroll;
      if (reroll.bonusKind === 'constant' && reroll.amount === undefined) {
        warnings.push(t({ key: 'pack.warning.rerollAmount', values: { path: at } }));
      }
      if (reroll.bonusKind === 'ability_modifier' && reroll.ability === undefined) {
        warnings.push(t({ key: 'pack.warning.rerollAbility', values: { path: at } }));
      }
      if (reroll.bonusKind === 'class_level' && reroll.class === undefined) {
        warnings.push(t({ key: 'pack.warning.rerollClass', values: { path: at } }));
      }
    }
  }
}

/** A roll modifier's bases are fractions and its predicate is one per row; an
 *  AC formula is a base plus its abilities. A zero fraction, a basis without
 *  its ability, a threshold without a score, a non-positive AC base or a
 *  repeated ability would each reach a SQL constraint, so name the row first. */
function effectWarnings(file: PackFile, t: Translate): string[] {
  const warnings: string[] = [];
  collectEffectWarnings(file.effects, 'effects', warnings, t);
  for (const [index, feat] of (file.feats ?? []).entries()) {
    collectEffectWarnings(feat.effects, `feats[${index}].effects`, warnings, t);
  }
  for (const [index, spell] of (file.spells ?? []).entries()) {
    collectEffectWarnings(spell.effects, `spells[${index}].effects`, warnings, t);
  }
  for (const [index, item] of (file.items ?? []).entries()) {
    collectEffectWarnings(item.effects, `items[${index}].effects`, warnings, t);
  }
  for (const [index, invocation] of (file.invocations ?? []).entries()) {
    collectEffectWarnings(
      invocation.effects,
      `invocations[${index}].effects`,
      warnings,
      t,
    );
  }
  for (const [index, classEntry] of (file.classes ?? []).entries()) {
    featureEffectWarnings(
      classEntry.features,
      `classes[${index}].features`,
      warnings,
      t,
    );
    for (const [subIndex, subclass] of (classEntry.subclasses ?? []).entries()) {
      featureEffectWarnings(
        subclass.features,
        `classes[${index}].subclasses[${subIndex}].features`,
        warnings,
        t,
      );
    }
  }
  for (const [index, species] of (file.species ?? []).entries()) {
    featureEffectWarnings(species.features, `species[${index}].features`, warnings, t);
    for (const [variantIndex, variant] of (species.variants ?? []).entries()) {
      featureEffectWarnings(
        variant.features,
        `species[${index}].variants[${variantIndex}].features`,
        warnings,
        t,
      );
    }
  }
  for (const [index, background] of (file.backgrounds ?? []).entries()) {
    featureEffectWarnings(
      background.features,
      `backgrounds[${index}].features`,
      warnings,
      t,
    );
  }
  return warnings;
}

function featureEffectWarnings(
  features: readonly PackFeature[] | undefined,
  path: string,
  warnings: string[],
  t: Translate,
): void {
  for (const [index, feature] of (features ?? []).entries()) {
    const at = `${path}[${index}]`;
    collectEffectWarnings(feature.effects, `${at}.effects`, warnings, t);
    featureEffectWarnings(feature.options, `${at}.options`, warnings, t);
  }
}

function collectEffectWarnings(
  effects: readonly PackEffect[] | undefined,
  path: string,
  warnings: string[],
  t: Translate,
): void {
  for (const [index, effect] of (effects ?? []).entries()) {
    for (const [rowIndex, modifier] of (effect.rollModifiers ?? []).entries()) {
      const at = `${path}[${index}].rollModifiers[${rowIndex}]`;
      const multiplier = modifier.multiplier;
      if (
        multiplier !== undefined &&
        (!Number.isInteger(multiplier.numerator) ||
          !Number.isInteger(multiplier.denominator) ||
          multiplier.numerator < 1 ||
          multiplier.denominator < 1)
      ) {
        warnings.push(t({ key: 'pack.warning.multiplier', values: { path: at } }));
      }
      if (modifier.kind === 'ability' && modifier.basis === undefined) {
        warnings.push(t({ key: 'pack.warning.basis', values: { path: at } }));
      }
      if (
        modifier.when !== undefined &&
        modifier.when.kind === 'ability_at_least' &&
        !Number.isInteger(modifier.when.score)
      ) {
        warnings.push(t({ key: 'pack.warning.whenScore', values: { path: at } }));
      }
    }
    const armourClass = effect.armourClass;
    if (armourClass !== undefined) {
      const atPath = `${path}[${index}].armourClass`;
      if (!Number.isInteger(armourClass.base) || armourClass.base < 0) {
        warnings.push(t({ key: 'pack.warning.armourClassBase', values: { path: atPath } }));
      }
      const seen = new Set<string>();
      for (const ability of armourClass.abilities ?? []) {
        if (seen.has(ability)) {
          warnings.push(
            t({
              key: 'pack.warning.armourClassAbility',
              values: { path: atPath, ability },
            }),
          );
        }
        seen.add(ability);
      }
    }
    for (const [rowIndex, override] of (effect.actionOverrides ?? []).entries()) {
      if (STANDARD_ACTION_KEYS.includes(override.action)) continue;
      warnings.push(
        t({
          key: 'pack.warning.overrideAction',
          values: {
            path: `${path}[${index}].actionOverrides[${rowIndex}]`,
            action: override.action,
          },
        }),
      );
    }
    if (
      effect.extraActions !== undefined &&
      (!Number.isInteger(effect.extraActions) || effect.extraActions < 1)
    ) {
      warnings.push(
        t({ key: 'pack.warning.extraActions', values: { path: `${path}[${index}]` } }),
      );
    }
    if (
      effect.hpMaxPerLevel !== undefined &&
      (!Number.isInteger(effect.hpMaxPerLevel) || effect.hpMaxPerLevel < 1)
    ) {
      warnings.push(
        t({ key: 'pack.warning.hpMaxPerLevel', values: { path: `${path}[${index}]` } }),
      );
    }
    const speedRows: { row: PackEffectSpeed; at: string }[] = [];
    if (effect.speed !== undefined) {
      speedRows.push({ row: effect.speed, at: `${path}[${index}].speed` });
    }
    for (const [rowIndex, row] of (effect.speeds ?? []).entries()) {
      speedRows.push({ row, at: `${path}[${index}].speeds[${rowIndex}]` });
    }
    for (const { row, at } of speedRows) {
      const kind = row.kind ?? 'walk';
      if (!SPEED_KINDS.has(kind)) {
        warnings.push(
          t({ key: 'pack.warning.speedKind', values: { path: at, kind } }),
        );
      }
      if (kind !== 'walk' && row.byLevel !== undefined) {
        warnings.push(t({ key: 'pack.warning.speedLevelKind', values: { path: at } }));
      }
      if (kind !== 'walk' && row.multiplier !== undefined) {
        warnings.push(t({ key: 'pack.warning.speedMultiplier', values: { path: at } }));
      }
      if (kind === 'walk' && row.fixed !== undefined) {
        warnings.push(t({ key: 'pack.warning.speedFixed', values: { path: at } }));
      }
    }
    const senseRows: { kind: SenseKind; rangeFeet: number; at: string }[] = [];
    if (effect.darkvision !== undefined) {
      senseRows.push({
        kind: 'darkvision',
        rangeFeet: effect.darkvision.rangeFeet,
        at: `${path}[${index}].darkvision`,
      });
    }
    for (const [rowIndex, row] of (effect.senses ?? []).entries()) {
      senseRows.push({
        kind: row.kind,
        rangeFeet: row.rangeFeet,
        at: `${path}[${index}].senses[${rowIndex}]`,
      });
    }
    for (const { kind, rangeFeet, at } of senseRows) {
      if (!SENSE_KINDS.has(kind)) {
        warnings.push(
          t({ key: 'pack.warning.senseKind', values: { path: at, kind } }),
        );
      }
      if (!Number.isInteger(rangeFeet) || rangeFeet < 1) {
        warnings.push(t({ key: 'pack.warning.senseRange', values: { path: at } }));
      }
    }
  }
}

const SUBCLASS_CASTING = new Set(['none', 'full', 'half', 'third']);

const SPEED_KINDS = new Set(['walk', 'fly', 'climb', 'swim', 'hover']);
const SENSE_KINDS = new Set([
  'darkvision',
  'blindsight',
  'tremorsense',
  'truesight',
]);

/** A subclass's own progression is what the shared caster table reads. An
 *  unknown value would reach the column's CHECK, so say which row it is. */
function castingProgressionWarnings(file: PackFile, t: Translate): string[] {
  const warnings: string[] = [];
  for (const [index, classEntry] of (file.classes ?? []).entries()) {
    for (const [subIndex, subclass] of (classEntry.subclasses ?? []).entries()) {
      const progression = subclass.castingProgression;
      if (progression === undefined) continue;
      if (SUBCLASS_CASTING.has(progression)) continue;
      warnings.push(
        t({
          key: 'pack.warning.castingProgression',
          values: { class: index, subclass: subIndex, value: progression },
        }),
      );
    }
  }
  return warnings;
}

/** The attacks table reaches two SQL CHECKs (level 1..20, attacks >= 1), so an
 *  out-of-range row would abort the import. Name the path first. */
function attackCountWarnings(file: PackFile, t: Translate): string[] {
  const warnings: string[] = [];
  for (const [index, classEntry] of (file.classes ?? []).entries()) {
    const seen = new Set<number>();
    for (const count of classEntry.attackCounts ?? []) {
      const path = `classes[${index}].attackCounts`;
      if (count.level < 1 || count.level > 20) {
        warnings.push(
          t({ key: 'pack.warning.attackLevel', values: { path, level: count.level } }),
        );
      }
      if (count.attacks < 1) {
        warnings.push(
          t({
            key: 'pack.warning.attacks',
            values: { path, level: count.level, attacks: count.attacks },
          }),
        );
      }
      if (seen.has(count.level)) {
        warnings.push(
          t({ key: 'pack.warning.attackRepeat', values: { path, level: count.level } }),
        );
      }
      seen.add(count.level);
    }
  }
  return warnings;
}

/** The 2014 shape stored one row per spell level, so a pack written then can
 *  repeat a class level. The importer keeps the highest total; say so instead
 *  of dropping the extra row silently. */
function preparedCountWarnings(file: PackFile, t: Translate): string[] {
  const warnings: string[] = [];
  for (const [index, classEntry] of (file.classes ?? []).entries()) {
    collectPreparedWarnings(
      classEntry.preparedCounts ?? [],
      warnings,
      `classes[${index}].preparedCounts`,
      t,
    );
    for (const [subIndex, subclass] of (classEntry.subclasses ?? []).entries()) {
      collectPreparedWarnings(
        subclass.preparedCounts ?? [],
        warnings,
        `classes[${index}].subclasses[${subIndex}].preparedCounts`,
        t,
      );
    }
  }
  return warnings;
}

function collectPreparedWarnings(
  counts: readonly PackPreparedCount[],
  warnings: string[],
  path: string,
  t: Translate,
): void {
  const seen = new Set<number>();
  for (const [index, count] of counts.entries()) {
    if (seen.has(count.level)) {
      warnings.push(
        t({
          key: 'pack.warning.repeatLevel',
          values: { path: `${path}[${index}]`, level: count.level },
        }),
      );
    }
    seen.add(count.level);
  }
}

function featureChoiceWarnings(file: PackFile, t: Translate): string[] {
  const warnings: string[] = [];
  for (const [index, background] of (file.backgrounds ?? []).entries()) {
    collectFeatureChoiceWarnings(
      background.features ?? [],
      warnings,
      `backgrounds[${index}].features`,
      t,
    );
  }
  for (const [speciesIndex, species] of (file.species ?? []).entries()) {
    collectFeatureChoiceWarnings(
      species.features ?? [],
      warnings,
      `species[${speciesIndex}].features`,
      t,
    );
    for (const [variantIndex, variant] of (species.variants ?? []).entries()) {
      collectFeatureChoiceWarnings(
        variant.features ?? [],
        warnings,
        `species[${speciesIndex}].variants[${variantIndex}].features`,
        t,
      );
    }
  }
  for (const [classIndex, classEntry] of (file.classes ?? []).entries()) {
    collectFeatureChoiceWarnings(
      classEntry.features ?? [],
      warnings,
      `classes[${classIndex}].features`,
      t,
    );
    for (const [subclassIndex, subclass] of (classEntry.subclasses ?? []).entries()) {
      collectFeatureChoiceWarnings(
        subclass.features ?? [],
        warnings,
        `classes[${classIndex}].subclasses[${subclassIndex}].features`,
        t,
      );
    }
  }
  return warnings;
}

function collectFeatureChoiceWarnings(
  features: readonly PackFeature[],
  warnings: string[],
  path: string,
  t: Translate,
): void {
  for (const [index, feature] of features.entries()) {
    const at = `${path}[${index}]`;
    for (const [choiceIndex, choice] of (feature.choices ?? []).entries()) {
      const choiceAt = `${at}.choices[${choiceIndex}]`;
      if (!isNonEmptyString(choice.key)) {
        warnings.push(t({ key: 'pack.warning.choiceKey', values: { path: choiceAt } }));
      }
      if (!Number.isInteger(choice.choose) || (choice.choose ?? 0) < 1) {
        warnings.push(t({ key: 'pack.warning.choiceChoose', values: { path: choiceAt } }));
      }
      if (!KNOWN_CHOICE_KINDS.has(choice.kind)) {
        warnings.push(
          t({ key: 'pack.warning.choiceKind', values: { path: choiceAt, kind: choice.kind } }),
        );
      }
      if (
        choice.pool !== undefined &&
        choice.pool !== 'class_spell' &&
        choice.pool !== 'spellbook' &&
        choice.pool !== 'any_class'
      ) {
        warnings.push(
          t({ key: 'pack.warning.choicePool', values: { path: choiceAt, pool: choice.pool } }),
        );
      }
      const minSpellLevel = choice.minSpellLevel;
      const maxSpellLevel = choice.maxSpellLevel;
      if (
        (minSpellLevel !== undefined &&
          (!Number.isInteger(minSpellLevel) || minSpellLevel < 0 || minSpellLevel > 9)) ||
        (maxSpellLevel !== undefined &&
          (!Number.isInteger(maxSpellLevel) || maxSpellLevel < 0 || maxSpellLevel > 9)) ||
        (minSpellLevel !== undefined &&
          maxSpellLevel !== undefined &&
          minSpellLevel > maxSpellLevel)
      ) {
        warnings.push(
          t({ key: 'pack.warning.choiceSpellLevel', values: { path: choiceAt } }),
        );
      }
      for (const [countIndex, count] of (choice.counts ?? []).entries()) {
        if (!Number.isInteger(count.level) || count.level < 1 || count.level > 20) {
          warnings.push(
            t({
              key: 'pack.warning.levelRange',
              values: { path: `${choiceAt}.counts[${countIndex}]` },
            }),
          );
        }
        if (!Number.isInteger(count.count) || count.count < 0) {
          warnings.push(
            t({
              key: 'pack.warning.negativeCount',
              values: { path: `${choiceAt}.counts[${countIndex}]` },
            }),
          );
        }
      }
      for (const [optionIndex, option] of (choice.options ?? []).entries()) {
        if (!optionMatchesKind(choice.kind, option)) {
          warnings.push(
            t({
              key: 'pack.warning.choiceOption',
              values: { path: choiceAt, index: optionIndex, kind: choice.kind },
            }),
          );
        }
      }
    }
    collectFeatureChoiceWarnings(feature.options ?? [], warnings, `${at}.options`, t);
    for (const [optionIndex, option] of (feature.options ?? []).entries()) {
      const optionAt = `${at}.options[${optionIndex}]`;
      if (!isNonEmptyString(option.key)) {
        warnings.push(t({ key: 'pack.warning.optionKey', values: { path: optionAt } }));
      }
    }
  }
}

function optionMatchesKind(kind: string, option: unknown): boolean {
  if (!isJsonObject(option)) return false;
  if ('text' in option) return true;
  if (kind === 'skill_or_tool') return 'skill' in option || 'tool' in option;
  const expected = OPTION_KEY_FOR_KIND[kind];
  if (expected === undefined) return false;
  return expected in option;
}

const KNOWN_CHOICE_KINDS = new Set<string>(FEATURE_CHOICE_KINDS);

const OPTION_KEY_FOR_KIND: Readonly<Record<string, string>> = {
  skill: 'skill',
  skill_expertise: 'skill',
  tool: 'tool',
  language: 'language',
  origin_feat: 'feat',
  ability: 'ability',
  spell: 'spell',
  spellbook: 'spell',
  feature_option: 'feature',
  invocation: 'invocation',
  metamagic: 'metamagic',
  fighting_style: 'feat',
};

function backgroundToolChoiceWarnings(file: PackFile, t: Translate): string[] {
  const warnings: string[] = [];
  for (const [index, background] of (file.backgrounds ?? []).entries()) {
    const choice = background.toolChoice;
    if (choice === undefined) continue;
    const at = `backgrounds[${index}].toolChoice`;
    if (choice.from.length === 0) {
      warnings.push(t({ key: 'pack.warning.toolPool', values: { path: at } }));
    }
    if (choice.choose > choice.from.length) {
      warnings.push(t({ key: 'pack.warning.toolChoose', values: { path: at } }));
    }
  }
  return warnings;
}
