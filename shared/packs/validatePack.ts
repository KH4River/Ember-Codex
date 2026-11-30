import type {
  PackBackground,
  PackClass,
  PackEffect,
  PackFeat,
  PackFeature,
  PackFile,
  PackInvocation,
  PackItem,
  PackPremade,
  PackPreparedCount,
  PackSkill,
  PackSkillRef,
  PackSpecies,
  PackSpell,
  PackStartingEquipment,
  PackSubclass,
  PackToolRef,
} from '../models/ContentPack';
import { FEATURE_CHOICE_KINDS } from '../models/ContentPack';
import type { PackAbilityAction, PackResource } from '../models/Sheet';
import type { DatabasePort } from '../db/DatabasePort';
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
  'feats',
  'spells',
  'effects',
  'items',
  'invocations',
  'premades',
] as const;

const COLLECTIONS = TOP_LEVEL_KEYS.filter((key) => key !== 'format' && key !== 'formatVersion' && key !== 'source');

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

/** "damage_type" -> "damage type". For prose only, never for SQL. */
function tableNameInProse(table: KeyedTable | ClosedTable): string {
  return table.replace(/_/g, ' ');
}

/** How a value was called in the file, for an error message. */
function describeJsonValue(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'an array';
  return typeof value;
}

// ---- Phase 1: structure ----

export interface PackStructureResult {
  file: PackFile;
  warnings: string[];
}

/** Throws on the first problem: once `species` is known not to be an array,
 *  every check below it would be reporting on nothing. An unknown key or a
 *  newer format version is a warning so the rest of the file is not lost. */
export function validateStructure(input: unknown): PackStructureResult {
  if (!isJsonObject(input)) {
    throw new PackValidationError([
      `a pack file must be a JSON object, got ${describeJsonValue(input)}`,
    ]);
  }
  const file = input as Record<string, unknown>;

  if (file['format'] !== 'ember-codex.pack') {
    throw new PackValidationError([
      `"format" must be "ember-codex.pack", got ${JSON.stringify(file['format'])}`,
    ]);
  }
  const warnings: string[] = [];
  const formatVersion = file['formatVersion'];
  if (typeof formatVersion !== 'number') {
    throw new PackValidationError([
      `"formatVersion" must be 1, got ${JSON.stringify(formatVersion)}`,
    ]);
  }
  if (formatVersion !== 1) {
    warnings.push(
      `this pack declares formatVersion ${formatVersion}; reading its known fields best-effort`,
    );
  }

  assertSourceBlock(file['source']);

  // A typo in "spellz" would otherwise drop every spell in the file.
  for (const key of Object.keys(file)) {
    if (!TOP_LEVEL_KEYS.includes(key as (typeof TOP_LEVEL_KEYS)[number])) {
      warnings.push(`ignored unknown top-level key "${key}"`);
    }
  }

  for (const collection of COLLECTIONS) {
    const value = file[collection];
    if (value !== undefined && !Array.isArray(value)) {
      throw new PackValidationError([`"${collection}" must be an array if present`]);
    }
  }

  return { file: file as unknown as PackFile, warnings };
}

function assertSourceBlock(source: unknown): void {
  if (!isJsonObject(source)) {
    throw new PackValidationError(['"source" must be an object naming the pack']);
  }
  for (const field of ['key', 'name', 'version'] as const) {
    if (!isNonEmptyString(source[field])) {
      throw new PackValidationError([`"source.${field}" must be a non-empty string`]);
    }
  }
  for (const field of ['license', 'attribution'] as const) {
    const value = source[field];
    if (value === undefined || value === null) continue;
    if (typeof value !== 'string') {
      throw new PackValidationError([`"source.${field}" must be a string or null`]);
    }
  }
}

// ---- Phase 2: references ----

/** `kind` decides how it resolves: a pack reference may live in this pack or
 *  another, a vocabulary value may only be the global row. */
interface ReferenceSite {
  kind: 'pack' | 'vocabulary';
  /** The table being referenced, e.g. 'spell' or 'damage_type'. */
  table: KeyedTable | ClosedTable;
  /** The text in the file, e.g. 'skyriding' or 'srd-5.2.1/fireball'. */
  value: string;
  /** What holds the reference, e.g. 'spell "searing-smite"'. */
  heldBy: string;
  /** Where in the file, e.g. 'spells[0].damageTypes[0].damageType'. */
  atPath: string;
}

/** Gathers every reference in a pack file so phase 2 can resolve them. */
class ReferenceCollector {
  private readonly found: ReferenceSite[] = [];

  all(): readonly ReferenceSite[] {
    return this.found;
  }

  /** A `key` or `source/key` reference: spell, skill, feat, effect, ... */
  addPackReference(table: KeyedTable, value: string, heldBy: string, atPath: string): void {
    if (!isNonEmptyString(value)) return;
    this.found.push({ kind: 'pack', table, value, heldBy, atPath });
  }

  /** The same, for a list of references such as `spells: Ref[]`. */
  addPackReferences(
    table: KeyedTable,
    values: readonly string[] | undefined,
    heldBy: string,
    atPath: string,
  ): void {
    for (const [index, value] of (values ?? []).entries()) {
      this.addPackReference(table, value, heldBy, `${atPath}[${index}]`);
    }
  }

  /** A closed-vocabulary value: an ability code, a damage type slug, ... */
  addVocabularyReference(table: ClosedTable, value: string, heldBy: string, atPath: string): void {
    if (!isNonEmptyString(value)) return;
    this.found.push({ kind: 'vocabulary', table, value, heldBy, atPath });
  }

  /** The same, for a list of values such as `abilities: AbilityCode[]`. */
  addVocabularyReferences(
    table: ClosedTable,
    values: readonly string[] | undefined,
    heldBy: string,
    atPath: string,
  ): void {
    for (const [index, value] of (values ?? []).entries()) {
      this.addVocabularyReference(table, value, heldBy, `${atPath}[${index}]`);
    }
  }
}

/** Walks every collection and records every reference it finds. A collection
 *  nobody visits is a reference nobody checks, so each gets its own function. */
function collectEveryReference(file: PackFile): readonly ReferenceSite[] {
  const references = new ReferenceCollector();

  for (const [index, skill] of (file.skills ?? []).entries()) {
    collectSkill(references, skill, index);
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
  for (const [index, feat] of (file.feats ?? []).entries()) {
    collectFeat(references, feat, index);
  }
  for (const [index, spell] of (file.spells ?? []).entries()) {
    collectSpell(references, spell, index);
  }
  for (const [index, effect] of (file.effects ?? []).entries()) {
    collectEffect(references, effect, `effect "${effect.key}"`, `effects[${index}]`);
  }
  for (const [index, item] of (file.items ?? []).entries()) {
    collectItem(references, item, index);
  }
  for (const [index, invocation] of (file.invocations ?? []).entries()) {
    collectInvocation(references, invocation, index);
  }
  for (const [index, premade] of (file.premades ?? []).entries()) {
    collectPremade(references, premade, index);
  }

  return references.all();
}

function collectSkill(references: ReferenceCollector, skill: PackSkill, index: number): void {
  // Required even for a custom skill: it is still a check against an ability.
  references.addVocabularyReference(
    'ability',
    skill.ability,
    `skill "${skill.key}"`,
    `skills[${index}].ability`,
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
  const heldBy = `background "${background.key}"`;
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
  heldBy: string,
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
  heldBy: string,
  atPath: string,
): void {
  for (const [index, resource] of (resources ?? []).entries()) {
    const path = `${atPath}.resources[${index}]`;
    for (const [termIndex, term] of resource.max.entries()) {
      if (term.ability !== undefined) {
        references.addVocabularyReference(
          'ability',
          term.ability,
          heldBy,
          `${path}.max[${termIndex}].ability`,
        );
      }
      if (term.class !== undefined) {
        references.addPackReference('class', term.class, heldBy, `${path}.max[${termIndex}].class`);
      }
    }
  }
}

function collectActions(
  references: ReferenceCollector,
  actions: readonly PackAbilityAction[] | undefined,
  heldBy: string,
  atPath: string,
): void {
  for (const [actionIndex, action] of (actions ?? []).entries()) {
    const path = `${atPath}.actions[${actionIndex}]`;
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
      if (step.kind === 'damage') {
        references.addVocabularyReference('damage_type', step.type, heldBy, `${stepPath}.type`);
      }
      if (step.kind === 'apply_effect' && step.condition !== undefined) {
        references.addPackReference(
          'condition',
          step.condition,
          heldBy,
          `${stepPath}.condition`,
        );
      }
      if (step.kind === 'spend' || step.kind === 'regain') {
        references.addPackReference(
          'resource',
          step.resource,
          heldBy,
          `${stepPath}.resource`,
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
  const heldBy = `invocation "${invocation.key}"`;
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
}

function collectClass(references: ReferenceCollector, classEntry: PackClass, index: number): void {
  const heldBy = `class "${classEntry.key}"`;
  const atPath = `classes[${index}]`;

  if (classEntry.spellcastingAbility !== null && classEntry.spellcastingAbility !== undefined) {
    references.addVocabularyReference(
      'ability',
      classEntry.spellcastingAbility,
      heldBy,
      `${atPath}.spellcastingAbility`,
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
  const heldBy = `subclass "${subclass.key}"`;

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
  heldBy: string,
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
  const heldBy = `feat "${feat.key}"`;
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
  for (const [groupIndex, group] of (feat.featurePrereqs ?? []).entries()) {
    references.addPackReferences(
      'feature',
      group.from,
      heldBy,
      `${atPath}.featurePrereqs[${groupIndex}].from`,
    );
  }
}

function collectSpell(references: ReferenceCollector, spell: PackSpell, index: number): void {
  const heldBy = `spell "${spell.key}"`;
  collectActions(references, spell.actions, heldBy, `spells[${index}]`);
  for (const [damageIndex, damage] of (spell.damageTypes ?? []).entries()) {
    references.addVocabularyReference(
      'damage_type',
      damage.damageType,
      `spell "${spell.key}"`,
      `spells[${index}].damageTypes[${damageIndex}].damageType`,
    );
  }
  for (const [effectIndex, effect] of (spell.effects ?? []).entries()) {
    collectEffect(
      references,
      effect,
      `spell "${spell.key}"`,
      `spells[${index}].effects[${effectIndex}]`,
    );
  }
  collectDamageModifiers(
    references,
    `spell "${spell.key}"`,
    `spells[${index}].damageModifiers`,
    spell.damageModifiers,
  );
}

function collectItem(references: ReferenceCollector, item: PackItem, index: number): void {
  const heldBy = `item "${item.key}"`;
  const atPath = `items[${index}]`;

  if (item.weapon?.damageType !== undefined) {
    references.addVocabularyReference(
      'damage_type',
      item.weapon.damageType,
      heldBy,
      `${atPath}.weapon.damageType`,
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
  const heldBy = `premade "${premade.key}"`;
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
    const heldBy = `feature "${feature.key}"`;

    references.addPackReferences('spell', feature.spells, heldBy, `${featurePath}.spells`);
    for (const [grantIndex, granted] of (feature.grantedSpells ?? []).entries()) {
      references.addPackReference(
        'spell',
        granted.spell,
        heldBy,
        `${featurePath}.grantedSpells[${grantIndex}].spell`,
      );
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
    collectFeatureChoices(references, feature, heldBy, featurePath);
    collectResources(references, feature.resources, heldBy, featurePath);
    collectActions(references, feature.actions, heldBy, featurePath);
    collectFeatures(references, feature.options, `${featurePath}.options`);
  }
}

function collectFeatureChoices(
  references: ReferenceCollector,
  feature: PackFeature,
  heldBy: string,
  featurePath: string,
): void {
  for (const [choiceIndex, choice] of (feature.choices ?? []).entries()) {
    const choicePath = `${featurePath}.choices[${choiceIndex}]`;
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
      }
    }
  }
}

function collectEffect(
  references: ReferenceCollector,
  effect: PackEffect,
  heldBy: string,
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
  heldBy: string,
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
  missingPack?: string,
): string {
  if (reason === 'no-such-pack') {
    return `${site.heldBy} references "${site.value}" but no pack "${missingPack}" is installed`;
  }
  const subject = tableNameInProse(site.table as KeyedTable);
  return `${subject} "${site.value}" is referenced by ${site.heldBy} at ${site.atPath} but is not in this pack`;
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
  for (const entry of file.feats ?? []) {
    add('feat', entry.key);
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
    for (const effect of entry.effects ?? []) add('effect', effect.key);
  }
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
      const subject = tableNameInProse(table);
      problems.push(
        `${subject} "${entry.key}" already exists as global vocabulary — reference it rather than redefining it`,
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
): Promise<string[]> {
  const missingSeedTables = await findTablesWithNoSeedData(port);
  if (missingSeedTables.length > 0) {
    return missingSeedTables.map(
      (table) =>
        `cannot check this pack: the ${tableNameInProse(table)} table is empty, so the seed data is missing`,
    );
  }

  const problems = await findRedefinedGlobalVocabulary(port, file);
  problems.push(...premadeProblems(file));
  problems.push(...masteryRequirementProblems(file));
  problems.push(...multiclassPrereqProblems(file));
  const declared = declaredKeys(file);
  for (const site of collectEveryReference(file)) {
    const problem = await checkOne(site, port, file.source.key, declared);
    if (problem !== undefined) problems.push(problem);
  }
  return problems;
}

/** A premade names four things and nothing else. The keys are unique in the
 *  database, but a duplicate in one file would otherwise fail after BEGIN. */
function premadeProblems(file: PackFile): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const [index, premade] of (file.premades ?? []).entries()) {
    const atPath = `premades[${index}]`;
    for (const field of ['key', 'name', 'class', 'species', 'background'] as const) {
      if (!isNonEmptyString(premade[field])) {
        problems.push(`${atPath}.${field} must be a non-empty string`);
      }
    }
    if (isNonEmptyString(premade.key)) {
      if (seen.has(premade.key)) {
        problems.push(`${atPath}.key "${premade.key}" repeats a premade key`);
      }
      seen.add(premade.key);
    }
    if (premade.variant !== undefined && !isNonEmptyString(premade.variant)) {
      problems.push(`${atPath}.variant must be a non-empty string when present`);
    }
  }
  return problems;
}

/** A requirement only makes sense inside a category the class may master, and
 *  each category needs at least one property to test. Reference existence is
 *  checked by the vocabulary pass; this is the cross-field rule. */
function masteryRequirementProblems(file: PackFile): string[] {
  const problems: string[] = [];
  for (const [classIndex, classEntry] of (file.classes ?? []).entries()) {
    const allowed = new Set(classEntry.weaponCategories ?? []);
    for (const [index, requirement] of (classEntry.masteryRequirements ?? []).entries()) {
      const atPath = `classes[${classIndex}].masteryRequirements[${index}]`;
      if (!allowed.has(requirement.category)) {
        problems.push(
          `${atPath}.category "${requirement.category}" is not in classes[${classIndex}].weaponCategories`,
        );
      }
      const properties = requirement.properties ?? [];
      if (properties.length === 0) {
        problems.push(`${atPath}.properties must name at least one weapon property`);
      }
      if (new Set(properties).size !== properties.length) {
        problems.push(`${atPath}.properties repeats a weapon property`);
      }
    }
  }
  return problems;
}

/** A group must name at least one ability and ask for no more than it lists.
 *  The score range is a database CHECK too; this reports it before BEGIN. */
function multiclassPrereqProblems(file: PackFile): string[] {
  const problems: string[] = [];
  for (const [classIndex, classEntry] of (file.classes ?? []).entries()) {
    for (const [index, prereq] of (classEntry.multiclassPrereqs ?? []).entries()) {
      const atPath = `classes[${classIndex}].multiclassPrereqs[${index}]`;
      const abilities = prereq.from ?? [];
      if (abilities.length === 0) {
        problems.push(`${atPath}.from must name at least one ability`);
      }
      if (!Number.isInteger(prereq.choose) || prereq.choose < 1) {
        problems.push(`${atPath}.choose must be at least 1`);
      } else if (prereq.choose > abilities.length) {
        problems.push(
          `${atPath}.choose cannot require ${prereq.choose} of ${abilities.length} abilities`,
        );
      }
      if (
        !Number.isInteger(prereq.minScore) ||
        prereq.minScore < 1 ||
        prereq.minScore > 20
      ) {
        problems.push(`${atPath}.minScore must be between 1 and 20`);
      }
      if (new Set(abilities).size !== abilities.length) {
        problems.push(`${atPath}.from repeats an ability`);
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
): Promise<string | undefined> {
  if (site.kind === 'vocabulary') {
    const result = await resolveCode(port, site.table as ClosedTable, site.value);
    if (result.found) return undefined;
    const subject = tableNameInProse(site.table as ClosedTable);
    return `${site.value} is referenced by ${site.heldBy} at ${site.atPath} but is not a known ${subject}`;
  }

  const table = site.table as KeyedTable;
  const { source, key } = parseReference(site.value);
  if (source === null) {
    if (declared.get(table)?.has(key)) return undefined;
    const global = await resolveReference(port, table, site.value, null);
    if (global.found) return undefined;
    return describeUnresolved(site, 'no-such-key');
  }

  if (source === ownSourceKey) {
    if (declared.get(table)?.has(key)) return undefined;
    return describeUnresolved(site, 'no-such-key');
  }

  const result = await resolveReference(port, table, site.value, null);
  if (result.found) return undefined;
  if (result.reason === 'no-such-pack') {
    return describeUnresolved(site, result.reason, result.source ?? undefined);
  }
  return describeUnresolved(site, result.reason);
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
): Promise<PackValidationResult> {
  const { file, warnings } = validateStructure(input);
  const problems = await validateReferences(port, file);
  if (problems.length > 0) throw new PackValidationError(problems);
  return { file, warnings: [...warnings, ...packWarnings(file)] };
}

/** Findings that keep the pack importable. A typo in the file is still
 *  visible, but the rest of the pack is not lost. */
export function packWarnings(file: PackFile): string[] {
  const warnings: string[] = [];
  warnings.push(...featureChoiceWarnings(file));
  warnings.push(...backgroundToolChoiceWarnings(file));
  warnings.push(...preparedCountWarnings(file));
  warnings.push(...attackCountWarnings(file));
  warnings.push(...resourceWarnings(file));
  warnings.push(...castingProgressionWarnings(file));
  return warnings;
}

/** A resource's uses table is content, and the importer keeps the highest total
 *  for a repeated level. An out-of-range value would reach the SQL CHECK, so
 *  name the path here first. */
function resourceWarnings(file: PackFile): string[] {
  const warnings: string[] = [];
  for (const [index, classEntry] of (file.classes ?? []).entries()) {
    collectResourceWarnings(
      classEntry.resources ?? [],
      warnings,
      `classes[${index}].resources`,
    );
    collectFeatureResourceWarnings(
      classEntry.features ?? [],
      warnings,
      `classes[${index}].features`,
    );
    for (const [subIndex, subclass] of (classEntry.subclasses ?? []).entries()) {
      collectFeatureResourceWarnings(
        subclass.features ?? [],
        warnings,
        `classes[${index}].subclasses[${subIndex}].features`,
      );
    }
  }
  for (const [index, species] of (file.species ?? []).entries()) {
    collectFeatureResourceWarnings(
      species.features ?? [],
      warnings,
      `species[${index}].features`,
    );
  }
  for (const [index, background] of (file.backgrounds ?? []).entries()) {
    collectFeatureResourceWarnings(
      background.features ?? [],
      warnings,
      `backgrounds[${index}].features`,
    );
  }
  return warnings;
}

function collectFeatureResourceWarnings(
  features: readonly PackFeature[],
  warnings: string[],
  path: string,
): void {
  for (const [index, feature] of features.entries()) {
    const at = `${path}[${index}]`;
    collectResourceWarnings(feature.resources ?? [], warnings, `${at}.resources`);
    collectFeatureResourceWarnings(feature.options ?? [], warnings, `${at}.options`);
  }
}

function collectResourceWarnings(
  resources: readonly PackResource[],
  warnings: string[],
  path: string,
): void {
  for (const [index, resource] of resources.entries()) {
    const at = `${path}[${index}]`;
    if (
      resource.minimum !== undefined &&
      (!Number.isInteger(resource.minimum) || resource.minimum < 0)
    ) {
      warnings.push(`${at}.minimum cannot be negative`);
    }
    const seen = new Set<number>();
    for (const [rowIndex, row] of (resource.maxByLevel ?? []).entries()) {
      const rowAt = `${at}.maxByLevel[${rowIndex}]`;
      if (!Number.isInteger(row.level) || row.level < 1 || row.level > 20) {
        warnings.push(`${rowAt}.level must be between 1 and 20`);
      }
      if (!Number.isInteger(row.max) || row.max < 0) {
        warnings.push(`${rowAt}.max cannot be negative`);
      }
      if (seen.has(row.level)) {
        warnings.push(`${rowAt} repeats level ${row.level}; the highest total is kept`);
      }
      seen.add(row.level);
    }
  }
}

const SUBCLASS_CASTING = new Set(['none', 'full', 'half', 'third']);

/** A subclass's own progression is what the shared caster table reads. An
 *  unknown value would reach the column's CHECK, so say which row it is. */
function castingProgressionWarnings(file: PackFile): string[] {
  const warnings: string[] = [];
  for (const [index, classEntry] of (file.classes ?? []).entries()) {
    for (const [subIndex, subclass] of (classEntry.subclasses ?? []).entries()) {
      const progression = subclass.castingProgression;
      if (progression === undefined) continue;
      if (SUBCLASS_CASTING.has(progression)) continue;
      warnings.push(
        `classes[${index}].subclasses[${subIndex}].castingProgression "${progression}" is unknown; the subclass casts on its class's progression`,
      );
    }
  }
  return warnings;
}

/** The attacks table reaches two SQL CHECKs (level 1..20, attacks >= 1), so an
 *  out-of-range row would abort the import. Name the path first. */
function attackCountWarnings(file: PackFile): string[] {
  const warnings: string[] = [];
  for (const [index, classEntry] of (file.classes ?? []).entries()) {
    const seen = new Set<number>();
    for (const count of classEntry.attackCounts ?? []) {
      const path = `classes[${index}].attackCounts`;
      if (count.level < 1 || count.level > 20) {
        warnings.push(`${path}: level ${count.level} is outside 1..20`);
      }
      if (count.attacks < 1) {
        warnings.push(`${path}: level ${count.level} grants ${count.attacks} attacks`);
      }
      if (seen.has(count.level)) {
        warnings.push(`${path}: level ${count.level} appears twice`);
      }
      seen.add(count.level);
    }
  }
  return warnings;
}

/** The 2014 shape stored one row per spell level, so a pack written then can
 *  repeat a class level. The importer keeps the highest total; say so instead
 *  of dropping the extra row silently. */
function preparedCountWarnings(file: PackFile): string[] {
  const warnings: string[] = [];
  for (const [index, classEntry] of (file.classes ?? []).entries()) {
    collectPreparedWarnings(
      classEntry.preparedCounts ?? [],
      warnings,
      `classes[${index}].preparedCounts`,
    );
    for (const [subIndex, subclass] of (classEntry.subclasses ?? []).entries()) {
      collectPreparedWarnings(
        subclass.preparedCounts ?? [],
        warnings,
        `classes[${index}].subclasses[${subIndex}].preparedCounts`,
      );
    }
  }
  return warnings;
}

function collectPreparedWarnings(
  counts: readonly PackPreparedCount[],
  warnings: string[],
  path: string,
): void {
  const seen = new Set<number>();
  for (const [index, count] of counts.entries()) {
    if (seen.has(count.level)) {
      warnings.push(`${path}[${index}] repeats level ${count.level}; the highest total is kept`);
    }
    seen.add(count.level);
  }
}

function featureChoiceWarnings(file: PackFile): string[] {
  const warnings: string[] = [];
  for (const [index, background] of (file.backgrounds ?? []).entries()) {
    collectFeatureChoiceWarnings(background.features ?? [], warnings, `backgrounds[${index}].features`);
  }
  for (const [speciesIndex, species] of (file.species ?? []).entries()) {
    collectFeatureChoiceWarnings(species.features ?? [], warnings, `species[${speciesIndex}].features`);
    for (const [variantIndex, variant] of (species.variants ?? []).entries()) {
      collectFeatureChoiceWarnings(
        variant.features ?? [],
        warnings,
        `species[${speciesIndex}].variants[${variantIndex}].features`,
      );
    }
  }
  for (const [classIndex, classEntry] of (file.classes ?? []).entries()) {
    collectFeatureChoiceWarnings(
      classEntry.features ?? [],
      warnings,
      `classes[${classIndex}].features`,
    );
    for (const [subclassIndex, subclass] of (classEntry.subclasses ?? []).entries()) {
      collectFeatureChoiceWarnings(
        subclass.features ?? [],
        warnings,
        `classes[${classIndex}].subclasses[${subclassIndex}].features`,
      );
    }
  }
  return warnings;
}

function collectFeatureChoiceWarnings(
  features: readonly PackFeature[],
  warnings: string[],
  path: string,
): void {
  for (const [index, feature] of features.entries()) {
    const at = `${path}[${index}]`;
    for (const [choiceIndex, choice] of (feature.choices ?? []).entries()) {
      const choiceAt = `${at}.choices[${choiceIndex}]`;
      if (!isNonEmptyString(choice.key)) {
        warnings.push(`${choiceAt}.key is missing; the choice is kept only as text`);
      }
      if (!Number.isInteger(choice.choose) || (choice.choose ?? 0) < 1) {
        warnings.push(`${choiceAt}.choose must be at least 1; using 1`);
      }
      if (!KNOWN_CHOICE_KINDS.has(choice.kind)) {
        warnings.push(
          `${choiceAt}.kind "${choice.kind}" is unknown; the pick is kept as text`,
        );
      }
      for (const [countIndex, count] of (choice.counts ?? []).entries()) {
        if (!Number.isInteger(count.level) || count.level < 1 || count.level > 20) {
          warnings.push(`${choiceAt}.counts[${countIndex}].level must be between 1 and 20`);
        }
        if (!Number.isInteger(count.count) || count.count < 0) {
          warnings.push(`${choiceAt}.counts[${countIndex}].count cannot be negative`);
        }
      }
      for (const [optionIndex, option] of (choice.options ?? []).entries()) {
        if (!optionMatchesKind(choice.kind, option)) {
          warnings.push(
            `${choiceAt}.options[${optionIndex}] does not match choice kind "${choice.kind}"; it is kept as text`,
          );
        }
      }
    }
    collectFeatureChoiceWarnings(feature.options ?? [], warnings, `${at}.options`);
    for (const [optionIndex, option] of (feature.options ?? []).entries()) {
      const optionAt = `${at}.options[${optionIndex}]`;
      if (!isNonEmptyString(option.key)) {
        warnings.push(`${optionAt}.key is missing; the child feature cannot be referenced`);
      }
    }
  }
}

function optionMatchesKind(kind: string, option: unknown): boolean {
  if (!isJsonObject(option)) return false;
  if ('text' in option) return true;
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
};

function backgroundToolChoiceWarnings(file: PackFile): string[] {
  const warnings: string[] = [];
  for (const [index, background] of (file.backgrounds ?? []).entries()) {
    const choice = background.toolChoice;
    if (choice === undefined) continue;
    const at = `backgrounds[${index}].toolChoice`;
    if (choice.from.length === 0) {
      warnings.push(`${at} has no pool; the background grants no tool choice`);
    }
    if (choice.choose > choice.from.length) {
      warnings.push(`${at}.choose is larger than its pool; the picker is capped at the pool`);
    }
  }
  return warnings;
}
