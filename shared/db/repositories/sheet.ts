import { COIN_KINDS } from '../../characters/coins';
import { withCantripRange } from '../../characters/cantripRange';
import { invocationPicks } from '../../characters/invocationChoices';
import { writeRollPreferences } from './characters';
import { message, text, type DisplayText } from '../../i18n/messages';
import type { DatabasePort } from '../DatabasePort';
import type {
  ActionCost,
  ActionDetail,
  ActionStep,
  ActiveEffect,
  CharacterActionUse,
  CharacterResource,
  CombatState,
  ConcentrationState,
  ResourceDetail,
  SenseKind,
  SheetActionMitigation,
  SheetActionOverride,
  SheetActionReroll,
  SheetClassContent,
  SheetCombatSave,
  SheetConditionInfo,
  SheetData,
  SheetEffect,
  SheetFeatureContent,
  SheetItemContent,
  SheetInvocationContent,
  SheetMetamagicContent,
  SheetResource,
  SheetSkillContent,
  SheetSlotMax,
  SheetSpellContent,
  SheetSpellDamage,
  SheetSpellFreeCast,
  SheetTool,
  SheetTraining,
  SheetUseDetail,
  SheetWeaponContent,
  SpeedKind,
} from '../../models/Sheet';
import type { PackAbilityAction, PackOwnSave, PackResourceRecovery, PackResourceTerm, PackStepBonus } from '../../models/Sheet';
import type { ArmourChoice, CharacterRollLogEntry, CharacterCondition, CharacterEffectUses, CharacterSpellSlotSpend, ContentChoice, PickChange } from '../../models/Character';
import type { AbilityCode, ArmourType, CastingProgression, ChoiceChange, DamageRelation, MasteryProperty, PackDuration, PackEffectTrait, PackRollCondition, PackSpellFilter, PreparedChange, Ref, SpellSchool, WeaponCategory, WeaponProperty } from '../../models/ContentPack';
import type { PackHealTarget, PackStepAmountKind } from '../../models/Sheet';
import { loadCharacter, findCharacterId } from './characters';
import { deriveActions } from '../../characters/actions';
import type { ClassAttackCount } from '../../characters/actions';
import {
  abilityModifier,
  effectiveAbilityScore,
  openEffects,
  proficiencyBonusFor,
} from '../../characters/derive';
import { hpBonusFor } from '../../characters/hpBonus';
import { ownedFeatRefs } from '../../characters/ownedFeats';
import { casterLevel, type CasterLevelEntry } from '../../characters/multiclass';
import { WEAPON_DAMAGE } from '../../characters/sheetText';
import { ROLL_LOG_TTL_MS, rollLogIsFresh } from '../../characters/rollLog';

/** The sheet reads content and state through this file. No component sees a
 *  database id. */

function reference(owner: string | null, slug: string): string {
  return owner === null ? slug : `${owner}/${slug}`;
}

/** A pack action sits in the group its owner names. */
const OWNER_GROUPS: Record<ActionDetail['ownerKind'], ActionDetail['group']> = {
  feature: 'feature',
  spell: 'magic',
  item: 'item',
  character: 'standard',
};

export async function loadSheet(
  port: DatabasePort,
  uuid: string,
): Promise<SheetData | undefined> {
  const character = await loadCharacter(port, uuid);
  if (character === undefined) return undefined;
  const id = await findCharacterId(port, uuid);
  if (id === undefined) return undefined;
  // Content tables list every pack's rows. The character owns only the
  // features its classes, subclass, species and background reach.
  const owned = await readOwnedFeatures(port, character);
  const features = [...owned.contents, ...(await readSheetFeats(port, character))];
  const items = await readSheetItems(port, character);
  const classes = await readSheetClasses(port, character);
  const invocationCasts = await readInvocationCasts(port, character);
  const listedSpells = await readSheetSpells(port, character, owned, {
    casts: invocationCasts,
    warlock: classes.find((entry) => entry.castingProgression === 'pact')?.ref ?? null,
  });
  const training = await readSheetTraining(port, character, owned.levels);
  const invocations = await readSheetInvocations(port, character);
  const effects = await readSheetEffects(
    port,
    id,
    character,
    owned.levels,
    owned.contents,
    listedSpells,
    invocations,
  );
  const activeEffects = await readActiveEffects(port, id);
  const open = openEffects(effects, activeEffects);
  const spells = withCantripRange(listedSpells, open);
  const metamagics = await readMetamagics(port);
  const spellFreeCasts = [
    ...(await readSpellFreeCasts(port)),
    ...(await readFeatFreeCasts(port, ownedFeatRefs(character))),
    ...invocationCasts,
  ];
  const level = character.classes.reduce((sum, entry) => sum + entry.level, 0);
  const resources = await readResources(port, id, character, owned.levels);
  const spellSlotMax = await readSpellSlotMax(port, character);
  const packActions = await readActions(port, character, owned.levels, {
    modifier: (ability) => abilityModifier(effectiveAbilityScore(character, ability, open)),
    proficiencyBonus: proficiencyBonusFor(level),
    pactLevel: spellSlotMax.find((entry) => entry.pool === 'pact')?.level ?? null,
  });
  const derived = deriveActions({
    character,
    items,
    spells,
    classes,
    training,
    attackCounts: await readClassAttackCounts(port, character),
    proficiencyBonus: proficiencyBonusFor(level),
    effects: open,
    resources,
    actions: packActions,
    features,
    metamagics,
    spellFreeCasts,
  });

  return {
    character: withEffectHpMax(character, effects),
    resources,
    actions: [...packActions, ...derived],
    activeEffects,
    concentration: await readConcentration(port, id),
    combat: await readCombat(port, id),
    conditions: character.conditions,
    conditionContent: await readSheetConditions(port),
    uses: character.effects,
    actionUses: await readActionUses(port, id),
    spellSlots: character.spellSlotSpends,
    rollLog: await readRollLog(port, id),
    skills: await readSheetSkills(port),
    classes,
    items,
    spells,
    features,
    metamagics,
    invocations,
    spellFreeCasts,
    effects,
    training,
    speed: await readSpeciesSpeed(port, character.species),
    useDetails: await readUseDetails(port, character),
    spellSlotMax,
  };
}

/** The attacks table, narrowed to the classes the character holds. */
async function readClassAttackCounts(
  port: DatabasePort,
  character: SheetData['character'],
): Promise<ClassAttackCount[]> {
  const rows = await port.all<{
    class_slug: string;
    class_owner: string | null;
    class_level: number;
    attacks: number;
  }>(
    `SELECT c.slug AS class_slug, o.slug AS class_owner,
            t.class_level, t.attacks
       FROM class_attack_count t
       JOIN class c ON c.id = t.class_id
       LEFT JOIN source o ON o.id = c.source_id`,
  );
  const held = new Set(character.classes.map((entry) => entry.class));
  const counts: ClassAttackCount[] = [];
  for (const row of rows) {
    const classRef = reference(row.class_owner, row.class_slug);
    if (!held.has(classRef)) continue;
    counts.push({ class: classRef, level: row.class_level, attacks: row.attacks });
  }
  return counts;
}

interface FeatureOwnerRow {
  slug: string;
  name: string;
  description: string | null;
  owner: string | null;
  level: number | null;
  free_cast: 'at_will' | 'short_rest' | 'long_rest' | null;
  free_cast_resource_slug: string | null;
  free_cast_resource_owner: string | null;
  replaces_slug: string | null;
  replaces_owner: string | null;
  expands_slug: string | null;
  expands_owner: string | null;
  expands_name: string | null;
  metamagic: number;
  class_slug: string | null;
  class_owner: string | null;
  class_name: string | null;
  subclass_slug: string | null;
  subclass_owner: string | null;
  subclass_name: string | null;
  species_slug: string | null;
  species_owner: string | null;
  species_name: string | null;
  variant_slug: string | null;
  variant_owner: string | null;
  variant_name: string | null;
  background_slug: string | null;
  background_owner: string | null;
  background_name: string | null;
  option_child: number;
  /** The parent is itself an option, so the pick that names it decides. */
  option_grandchild: number;
  parent_slug: string | null;
  parent_owner: string | null;
}

/** The feats the character holds, as rows beside its other features. */
async function readSheetFeats(
  port: DatabasePort,
  character: SheetData['character'],
): Promise<SheetFeatureContent[]> {
  const held = ownedFeatRefs(character);
  const rows = await port.all<{
    slug: string;
    owner: string | null;
    name: string;
    description: string;
    free_cast: 'at_will' | 'short_rest' | 'long_rest' | null;
    resource_slug: string | null;
    resource_owner: string | null;
  }>(
    `SELECT f.slug, o.slug AS owner, f.name, f.description, f.free_cast,
            r.slug AS resource_slug, ro.slug AS resource_owner
       FROM feat f
       LEFT JOIN source o ON o.id = f.source_id
       LEFT JOIN feat_free_cast_resource ffr ON ffr.feat_id = f.id
       LEFT JOIN resource r ON r.id = ffr.resource_id
       LEFT JOIN source ro ON ro.id = r.source_id
      ORDER BY f.name COLLATE NOCASE, o.slug, f.slug`,
  );
  const changes = await readChanges(
    port,
    `SELECT f.slug, o.slug AS owner, ch.change_rule AS change
       FROM feat_choice ch
       JOIN feat f ON f.id = ch.feat_id
       LEFT JOIN source o ON o.id = f.source_id
      WHERE ch.change_rule IS NOT NULL`,
  );
  const feats: SheetFeatureContent[] = [];
  for (const row of rows) {
    const ref = reference(row.owner, row.slug);
    if (!held.has(ref)) continue;
    feats.push({
      ref,
      name: row.name,
      description: row.description,
      ownerKind: 'feat',
      owner: 'feat',
      ownerName: '',
      level: null,
      ...changesOf(changes, ref),
      ...(row.free_cast === null ? {} : { freeCast: row.free_cast }),
      ...(row.resource_slug === null
        ? {}
        : { freeCastResource: reference(row.resource_owner, row.resource_slug) }),
    });
  }
  return feats;
}

/** When something each feature or feat gave may be replaced, by its ref. */
async function readChanges(
  port: DatabasePort,
  sql: string,
): Promise<Map<Ref, Set<ChoiceChange>>> {
  const rows = await port.all<{ slug: string; owner: string | null; change: ChoiceChange }>(sql);
  const changes = new Map<Ref, Set<ChoiceChange>>();
  for (const row of rows) {
    const ref = reference(row.owner, row.slug);
    changes.set(ref, (changes.get(ref) ?? new Set()).add(row.change));
  }
  return changes;
}

function changesOf(
  changes: ReadonlyMap<Ref, ReadonlySet<ChoiceChange>>,
  ref: Ref,
): Pick<SheetFeatureContent, 'changes'> {
  const own = changes.get(ref);
  if (own === undefined) return {};
  return { changes: [...own] };
}

interface OwnedFeatures {
  /** Feature ref to the level the character reaches it at. */
  levels: Map<Ref, number>;
  contents: SheetFeatureContent[];
}

/** The feature refs a character actually reaches. A class feature needs that
 *  class at its level; a subclass feature needs the chosen subclass; a species
 *  or background feature needs that origin. A feature offered as one option of
 *  another choice needs the pick that names it. */
async function readOwnedFeatures(
  port: DatabasePort,
  character: SheetData['character'],
): Promise<OwnedFeatures> {
  const rows = await port.all<FeatureOwnerRow>(
    `SELECT f.slug, f.name, f.description, fo.slug AS owner, f.level, f.free_cast,
            fr.slug AS free_cast_resource_slug, fro.slug AS free_cast_resource_owner,
            c.slug AS class_slug, co.slug AS class_owner, c.name AS class_name,
            sc.slug AS subclass_slug, sco.slug AS subclass_owner, sc.name AS subclass_name,
            sp.slug AS species_slug, spo.slug AS species_owner, sp.name AS species_name,
            v.slug AS variant_slug, vo.slug AS variant_owner, v.name AS variant_name,
            b.slug AS background_slug, bo.slug AS background_owner, b.name AS background_name,
            rf.slug AS replaces_slug, rfo.slug AS replaces_owner,
            xf.slug AS expands_slug, xfo.slug AS expands_owner, xf.name AS expands_name,
            EXISTS (
              SELECT 1 FROM feature_choice_option o
               WHERE o.option_feature_id = f.id
            ) AS option_child,
            EXISTS (
              SELECT 1 FROM feature_choice_option o
               WHERE o.option_feature_id = f.parent_feature_id
            ) AS option_grandchild,
            pf.slug AS parent_slug, pfo.slug AS parent_owner,
            EXISTS (
              SELECT 1 FROM feature_choice fc
               WHERE fc.feature_id = f.id AND fc.kind = 'metamagic'
            ) AS metamagic
       FROM feature f
       LEFT JOIN source fo ON fo.id = f.source_id
       LEFT JOIN feature pf ON pf.id = f.parent_feature_id
       LEFT JOIN source pfo ON pfo.id = pf.source_id
       LEFT JOIN feature_free_cast_resource ffr ON ffr.feature_id = f.id
       LEFT JOIN resource fr ON fr.id = ffr.resource_id
       LEFT JOIN source fro ON fro.id = fr.source_id
       LEFT JOIN class c ON c.id = f.class_id
       LEFT JOIN source co ON co.id = c.source_id
       LEFT JOIN subclass sc ON sc.id = f.subclass_id
       LEFT JOIN source sco ON sco.id = sc.source_id
       LEFT JOIN species sp ON sp.id = f.species_id
       LEFT JOIN source spo ON spo.id = sp.source_id
       LEFT JOIN species_variant v ON v.id = f.variant_id
       LEFT JOIN source vo ON vo.id = v.source_id
       LEFT JOIN background b ON b.id = f.background_id
       LEFT JOIN source bo ON bo.id = b.source_id
       LEFT JOIN feature rf ON rf.id = f.replaces_feature_id
       LEFT JOIN source rfo ON rfo.id = rf.source_id
       LEFT JOIN feature xf ON xf.id = f.expands_feature_id
       LEFT JOIN source xfo ON xfo.id = xf.source_id`,
  );

  const changes = await readChanges(
    port,
    `SELECT f.slug, o.slug AS owner, ch.change_rule AS change
       FROM feature_choice ch
       JOIN feature f ON f.id = ch.feature_id
       LEFT JOIN source o ON o.id = f.source_id
      WHERE ch.change_rule IS NOT NULL
     UNION
     SELECT f.slug, o.slug, f.prepared_change
       FROM feature f
       LEFT JOIN source o ON o.id = f.source_id
      WHERE f.prepared_change IS NOT NULL
     UNION
     SELECT f.slug, o.slug, 'long_rest_one'
       FROM granted_spell gs
       JOIN feature f ON f.id = gs.feature_id
       LEFT JOIN source o ON o.id = f.source_id
      WHERE gs.swap_class_id IS NOT NULL`,
  );
  const classLevels = new Map<Ref, number>();
  const subclassLevels = new Map<Ref, number>();
  for (const entry of character.classes) {
    classLevels.set(entry.class, entry.level);
    if (entry.subclass !== null) subclassLevels.set(entry.subclass, entry.level);
  }
  const totalLevel = character.classes.reduce((sum, entry) => sum + entry.level, 0);
  const picked = new Set<Ref>();
  for (const pick of character.featureChoices) {
    if ('feature' in pick.payload) picked.add(pick.payload.feature);
  }

  const owned: OwnedFeatures = { levels: new Map(), contents: [] };
  const replaced = new Set<Ref>();
  for (const row of rows) {
    const ref = reference(row.owner, row.slug);
    if (row.option_child === 1 && !picked.has(ref)) continue;
    if (row.option_grandchild === 1 && row.parent_slug !== null) {
      if (!picked.has(reference(row.parent_owner, row.parent_slug))) continue;
    }
    let reached: number | null = null;
    if (row.class_slug !== null) {
      reached = classLevels.get(reference(row.class_owner, row.class_slug)) ?? null;
    } else if (row.subclass_slug !== null) {
      reached = subclassLevels.get(reference(row.subclass_owner, row.subclass_slug)) ?? null;
    } else if (
      row.species_slug !== null &&
      character.species === reference(row.species_owner, row.species_slug)
    ) {
      reached = totalLevel;
    } else if (
      row.variant_slug !== null &&
      character.variant === reference(row.variant_owner, row.variant_slug)
    ) {
      reached = totalLevel;
    } else if (
      row.background_slug !== null &&
      character.background === reference(row.background_owner, row.background_slug)
    ) {
      reached = totalLevel;
    }
    if (reached === null) continue;
    if (row.level !== null && row.level > reached) continue;
    owned.levels.set(ref, reached);
    if (row.replaces_slug !== null) replaced.add(reference(row.replaces_owner, row.replaces_slug));
    const owner = featureOwner(row);
    if (owner === null) continue;
    owned.contents.push({
      ref,
      name: row.name,
      description: row.description,
      ownerKind: owner.kind,
      owner: owner.ref,
      ownerName: owner.name,
      level: row.level,
      ...changesOf(changes, ref),
      ...(row.free_cast === null ? {} : { freeCast: row.free_cast }),
      ...(row.free_cast_resource_slug === null
        ? {}
        : {
            freeCastResource: reference(
              row.free_cast_resource_owner,
              row.free_cast_resource_slug,
            ),
          }),
      ...(row.metamagic === 1 ? { metamagic: true } : {}),
      ...expansionOf(row),
    });
  }
  return withoutReplaced(owned, replaced);
}

/** A feature a reached subclass feature replaces is not owned: nothing it
 *  carries (text, pool, action, effect) reaches the sheet. */
function withoutReplaced(owned: OwnedFeatures, replaced: ReadonlySet<Ref>): OwnedFeatures {
  const levels = new Map(owned.levels);
  for (const ref of replaced) levels.delete(ref);
  const contents = owned.contents
    .filter((content) => !replaced.has(content.ref))
    .map((content) => withOwnedExpansion(content, levels));
  return { levels, contents };
}

/** A feature names what it expands only once the character has that feature. */
function withOwnedExpansion(
  content: SheetFeatureContent,
  levels: ReadonlyMap<Ref, number>,
): SheetFeatureContent {
  if (content.expands === undefined || levels.has(content.expands.ref)) return content;
  const { expands: _unreached, ...rest } = content;
  return rest;
}

function expansionOf(row: FeatureOwnerRow): Pick<SheetFeatureContent, 'expands'> {
  if (row.expands_slug === null || row.expands_name === null) return {};
  return { expands: { ref: reference(row.expands_owner, row.expands_slug), name: row.expands_name } };
}

function featureOwner(row: FeatureOwnerRow): {
  kind: SheetFeatureContent['ownerKind'];
  ref: Ref;
  name: string;
} | null {
  if (row.class_slug !== null) {
    return {
      kind: 'class',
      ref: reference(row.class_owner, row.class_slug),
      name: row.class_name ?? '',
    };
  }
  if (row.subclass_slug !== null) {
    return {
      kind: 'subclass',
      ref: reference(row.subclass_owner, row.subclass_slug),
      name: row.subclass_name ?? '',
    };
  }
  if (row.species_slug !== null) {
    return {
      kind: 'species',
      ref: reference(row.species_owner, row.species_slug),
      name: row.species_name ?? '',
    };
  }
  if (row.variant_slug !== null) {
    return {
      kind: 'variant',
      ref: reference(row.variant_owner, row.variant_slug),
      name: row.variant_name ?? '',
    };
  }
  if (row.background_slug !== null) {
    return {
      kind: 'background',
      ref: reference(row.background_owner, row.background_slug),
      name: row.background_name ?? '',
    };
  }
  return null;
}

interface EffectOwnerLink {
  effect_id: number;
  source: Ref;
}

/** The highest row at or below the owner's level, as a progression table is
 *  read. */
function atLevel<T extends { owner_level: number }>(
  rows: readonly T[],
  level: number,
): T | undefined {
  let best: T | undefined;
  for (const row of rows) {
    if (row.owner_level > level) continue;
    if (best === undefined || row.owner_level > best.owner_level) best = row;
  }
  return best;
}

/** The value a heal or damage step adds beside its dice, or null. */
function stepValueBonus(row: {
  bonus_kind: PackStepAmountKind | null;
  bonus_amount: number | null;
  bonus_ability: AbilityCode | null;
  bonus_class_slug: string | null;
  bonus_class_owner: string | null;
  bonus_multiplier: number | null;
  bonus_plus_ability: AbilityCode | null;
}): PackStepBonus | null {
  if (row.bonus_kind === null) return null;
  return {
    kind: row.bonus_kind,
    amount: row.bonus_amount ?? undefined,
    ability: row.bonus_ability ?? undefined,
    class:
      row.bonus_class_slug === null
        ? undefined
        : reference(row.bonus_class_owner, row.bonus_class_slug),
    multiplier: row.bonus_multiplier ?? 1,
    ...(row.bonus_plus_ability === null ? {} : { plusAbility: row.bonus_plus_ability }),
  };
}

/** The columns a plain delta row leaves out. */
function speedShape(row: { multiplier: number; fixed_speed: number | null }): {
  multiplier?: number;
  fixed?: number;
} {
  const shape: { multiplier?: number; fixed?: number } = {};
  if (row.multiplier > 1) shape.multiplier = row.multiplier;
  if (row.fixed_speed !== null) shape.fixed = row.fixed_speed;
  return shape;
}

/** The row's predicate, or null when it always applies. `when_ability_id` and
 *  `basis_id` are SET NULL on delete, so a condition whose ability is gone
 *  cannot be evaluated and does not apply. */
function rollCondition(row: {
  when_kind: 'always' | 'proficient' | 'not_proficient' | 'ability_at_least';
  when_ability: AbilityCode | null;
  when_min: number | null;
}): PackRollCondition | null {
  if (row.when_kind === 'always') return null;
  if (row.when_kind === 'ability_at_least') {
    if (row.when_ability === null || row.when_min === null) return null;
    return { kind: 'ability_at_least', ability: row.when_ability, score: row.when_min };
  }
  return { kind: row.when_kind };
}

/** Applies the difference between what the owned effects give now and what the
 *  character was last saved with, to the maximum and to the current points, as
 *  a level's gain does. A bonus that goes away takes its points back, never
 *  below 0 current or 1 maximum. */
function withEffectHpMax(
  character: SheetData['character'],
  effects: readonly SheetEffect[],
): SheetData['character'] {
  const owned = effects
    .filter((effect) => !effect.requiresActive)
    .reduce((sum, effect) => sum + effect.hpMaxBonus, 0);
  const applied = character.hp.maxBonus ?? 0;
  const change = owned - applied;
  const max = Math.max(1, character.hp.max + change);
  const current = Math.min(max, Math.max(0, character.hp.current + change));
  const { maxBonus: _applied, ...hp } = character.hp;
  if (owned === 0) return { ...character, hp: { ...hp, max, current } };
  return { ...character, hp: { ...hp, max, current, maxBonus: owned } };
}

/** The invocations the character has, with the choices each one opens. */
async function readSheetInvocations(
  port: DatabasePort,
  character: SheetData['character'],
): Promise<SheetInvocationContent[]> {
  const rows = await port.all<{
    id: number;
    slug: string;
    owner: string | null;
    name: string;
    description: string;
  }>(
    `SELECT i.id, i.slug, o.slug AS owner, i.name, i.description
       FROM invocation i
       LEFT JOIN source o ON o.id = i.source_id
      ORDER BY i.name COLLATE NOCASE, o.slug, i.slug`,
  );
  const opened = await port.all<{
    invocation_id: number;
    key: string;
    choose: number;
    every_rest: number;
  }>(
    `SELECT l.invocation_id, c.choice_key AS key, c.choose, l.every_rest
       FROM feature_choice_invocation l
       JOIN feature_choice c ON c.id = l.choice_id
      ORDER BY c.choice_key`,
  );
  const changeOf = (everyRest: number): PickChange | null => {
    if (everyRest === 1) return 'short_rest_any';
    return null;
  };
  return rows
    .map(({ id, slug, owner, name, description }) => ({
      ref: reference(owner, slug),
      name,
      description,
      opens: opened
        .filter((choice) => choice.invocation_id === id)
        .map(({ key, choose, every_rest }) => ({ key, choose, change: changeOf(every_rest) })),
    }))
    .filter((invocation) => character.invocations.includes(invocation.ref));
}

/** The spells an invocation's own picks name. */
function pickedSpellsOf(
  character: SheetData['character'],
  invocations: readonly SheetInvocationContent[],
  source: Ref,
): Ref[] {
  const invocation = invocations.find((entry) => entry.ref === source);
  if (invocation === undefined) return [];
  const [taken] = invocationPicks(character.featureChoices, source);
  const keys = invocation.opens.map((choice) => choice.key);
  return character.featureChoices.flatMap((pick) => {
    if (pick.feature !== taken?.feature || !keys.includes(pick.choiceKey)) return [];
    if (!('spell' in pick.payload)) return [];
    return [pick.payload.spell];
  });
}

/** Every path a character can own an effect through. An unequipped item and an
 *  invocation the character did not pick never reach this list. */
async function readMetamagics(port: DatabasePort): Promise<SheetMetamagicContent[]> {
  const rows = await port.all<{
    slug: string;
    name: string;
    description: string | null;
    cost: number;
    effect_json: string | null;
    resource_slug: string | null;
    resource_owner: string | null;
    owner: string | null;
  }>(
    `SELECT m.slug, m.name, m.description, m.cost, m.effect_json, o.slug AS owner,
            r.slug AS resource_slug, ro.slug AS resource_owner
       FROM metamagic m
       LEFT JOIN source o ON o.id = m.source_id
       LEFT JOIN resource r ON r.id = m.resource_id
       LEFT JOIN source ro ON ro.id = r.source_id
      ORDER BY m.slug`,
  );
  return rows.map((row) => ({
    ref: reference(row.owner, row.slug),
    name: row.name,
    description: row.description,
    cost: row.cost,
    resource:
      row.resource_slug === null
        ? null
        : reference(row.resource_owner, row.resource_slug),
    effect:
      row.effect_json === null
        ? null
        : (JSON.parse(row.effect_json) as SheetMetamagicContent['effect']),
  }));
}

async function readSpellFreeCasts(port: DatabasePort): Promise<SheetSpellFreeCast[]> {
  const rows = await port.all<{
    feature_source: string | null;
    feature_slug: string;
    spell_source: string | null;
    spell_slug: string;
    interval: 'short_rest' | 'long_rest';
    resource_slug: string | null;
    resource_owner: string | null;
  }>(
    `SELECT fs.slug AS feature_source, f.slug AS feature_slug,
            ss.slug AS spell_source, s.slug AS spell_slug, sfc.interval,
            r.slug AS resource_slug, ro.slug AS resource_owner
       FROM spell_free_cast sfc
       JOIN feature f ON f.id = sfc.feature_id
       LEFT JOIN source fs ON fs.id = f.source_id
       JOIN spell s ON s.id = sfc.spell_id
       LEFT JOIN source ss ON ss.id = s.source_id
       LEFT JOIN resource r ON r.id = sfc.resource_id
       LEFT JOIN source ro ON ro.id = r.source_id
      ORDER BY f.slug, s.slug`,
  );
  return rows.map((row) => ({
    feature: reference(row.feature_source, row.feature_slug),
    spell: reference(row.spell_source, row.spell_slug),
    interval: row.interval,
    resource:
      row.resource_slug === null
        ? null
        : reference(row.resource_owner, row.resource_slug),
  }));
}

/** The fixed spells the feats the character holds cast without a slot. */
async function readFeatFreeCasts(
  port: DatabasePort,
  heldFeats: ReadonlySet<Ref>,
): Promise<SheetSpellFreeCast[]> {
  const rows = await port.all<{
    feat_source: string | null;
    feat_slug: string;
    spell_source: string | null;
    spell_slug: string;
    interval: 'short_rest' | 'long_rest';
    resource_slug: string | null;
    resource_owner: string | null;
  }>(
    `SELECT fs.slug AS feat_source, f.slug AS feat_slug,
            ss.slug AS spell_source, s.slug AS spell_slug, ffc.interval,
            r.slug AS resource_slug, ro.slug AS resource_owner
       FROM feat_free_cast ffc
       JOIN feat f ON f.id = ffc.feat_id
       LEFT JOIN source fs ON fs.id = f.source_id
       JOIN spell s ON s.id = ffc.spell_id
       LEFT JOIN source ss ON ss.id = s.source_id
       LEFT JOIN resource r ON r.id = ffc.resource_id
       LEFT JOIN source ro ON ro.id = r.source_id
      ORDER BY f.slug, s.slug`,
  );
  return rows
    .filter((row) => heldFeats.has(reference(row.feat_source, row.feat_slug)))
    .map((row) => ({
      feature: reference(row.feat_source, row.feat_slug),
      held: true,
      spell: reference(row.spell_source, row.spell_slug),
      interval: row.interval,
      resource:
        row.resource_slug === null
          ? null
          : reference(row.resource_owner, row.resource_slug),
    }));
}

/** The spells the character's invocations cast without a slot. */
async function readInvocationCasts(
  port: DatabasePort,
  character: SheetData['character'],
): Promise<SheetSpellFreeCast[]> {
  const rows = await port.all<{
    invocation_slug: string;
    invocation_owner: string | null;
    spell_slug: string;
    spell_owner: string | null;
    interval: 'at_will' | 'long_rest';
    maximum_dice: number;
    resource_slug: string | null;
    resource_owner: string | null;
  }>(
    `SELECT i.slug AS invocation_slug, io.slug AS invocation_owner,
            s.slug AS spell_slug, so.slug AS spell_owner,
            isp.interval, isp.maximum_dice,
            r.slug AS resource_slug, ro.slug AS resource_owner
       FROM invocation_spell isp
       JOIN invocation i ON i.id = isp.invocation_id
       LEFT JOIN source io ON io.id = i.source_id
       JOIN spell s ON s.id = isp.spell_id
       LEFT JOIN source so ON so.id = s.source_id
       LEFT JOIN resource r ON r.id = isp.resource_id
       LEFT JOIN source ro ON ro.id = r.source_id
      ORDER BY i.slug, s.slug`,
  );
  const held = new Set(character.invocations);
  return rows
    .filter((row) => held.has(reference(row.invocation_owner, row.invocation_slug)))
    .map((row) => ({
      feature: reference(row.invocation_owner, row.invocation_slug),
      held: true,
      spell: reference(row.spell_owner, row.spell_slug),
      interval: row.interval,
      ...(row.maximum_dice === 1 ? { maximumDice: true } : {}),
      resource:
        row.resource_slug === null
          ? null
          : reference(row.resource_owner, row.resource_slug),
    }));
}

function spellFilterOf(row: {
  spell_cantrip: number;
  spell_school: SpellSchool | null;
  spell_class_slug: string | null;
  spell_class_owner: string | null;
  spell_damage_type: string | null;
  spell_picked: number;
}): { spell?: PackSpellFilter } {
  const spell: PackSpellFilter = {};
  if (row.spell_cantrip === 1) spell.cantrip = true;
  if (row.spell_school !== null) spell.school = row.spell_school;
  if (row.spell_class_slug !== null) {
    spell.class = reference(row.spell_class_owner, row.spell_class_slug);
  }
  if (row.spell_damage_type !== null) spell.damageType = row.spell_damage_type;
  if (row.spell_picked === 1) spell.picked = true;
  if (Object.keys(spell).length === 0) return {};
  return { spell };
}

function weaponStyleOf(
  row: { off_hand_modifier: number; two_handed_minimum: number | null } | undefined,
): Pick<SheetEffect, 'weaponStyle'> {
  if (row === undefined) return {};
  return {
    weaponStyle: {
      offHandModifier: row.off_hand_modifier === 1,
      ...(row.two_handed_minimum === null ? {} : { twoHandedMinimum: row.two_handed_minimum }),
    },
  };
}

async function readSheetEffects(
  port: DatabasePort,
  characterId: number,
  character: SheetData['character'],
  ownedFeatures: ReadonlyMap<Ref, number>,
  features: readonly SheetFeatureContent[],
  spells: readonly SheetSpellContent[],
  invocationContents: readonly SheetInvocationContent[],
): Promise<SheetEffect[]> {
  const links: EffectOwnerLink[] = [];
  const featureRows = await port.all<{
    effect_id: number;
    slug: string;
    owner: string | null;
  }>(
    `SELECT fe.effect_id, f.slug, fo.slug AS owner
       FROM feature_effect fe
       JOIN feature f ON f.id = fe.feature_id
       LEFT JOIN source fo ON fo.id = f.source_id`,
  );
  for (const row of featureRows) {
    const ref = reference(row.owner, row.slug);
    if (!ownedFeatures.has(ref)) continue;
    links.push({ effect_id: row.effect_id, source: ref });
  }

  const invocationRows = await port.all<{
    effect_id: number;
    slug: string;
    owner: string | null;
  }>(
    `SELECT ie.effect_id, i.slug, io.slug AS owner
       FROM invocation_effect ie
       JOIN invocation i ON i.id = ie.invocation_id
       LEFT JOIN source io ON io.id = i.source_id`,
  );
  const invocations = new Set(character.invocations);
  for (const row of invocationRows) {
    const ref = reference(row.owner, row.slug);
    if (!invocations.has(ref)) continue;
    links.push({ effect_id: row.effect_id, source: ref });
  }

  const featRows = await port.all<{
    effect_id: number;
    slug: string;
    owner: string | null;
  }>(
    `SELECT fe.effect_id, f.slug, fo.slug AS owner
       FROM feat_effect fe
       JOIN feat f ON f.id = fe.feat_id
       LEFT JOIN source fo ON fo.id = f.source_id`,
  );
  const feats = ownedFeatRefs(character);
  for (const row of featRows) {
    const ref = reference(row.owner, row.slug);
    if (!feats.has(ref)) continue;
    links.push({ effect_id: row.effect_id, source: ref });
  }

  const itemRows = await port.all<{
    effect_id: number;
    slug: string;
    owner: string | null;
  }>(
    `SELECT ie.effect_id, i.slug, io.slug AS owner
       FROM item_effect ie
       JOIN item i ON i.id = ie.item_id
       LEFT JOIN source io ON io.id = i.source_id`,
  );
  const equipped = new Set(
    character.items.filter((entry) => entry.equipped).map((entry) => entry.item),
  );
  for (const row of itemRows) {
    const ref = reference(row.owner, row.slug);
    if (!equipped.has(ref)) continue;
    links.push({ effect_id: row.effect_id, source: ref });
  }

  const chosen = new Map<number, Ref>();
  for (const link of links) {
    if (chosen.has(link.effect_id)) continue;
    chosen.set(link.effect_id, link.source);
  }
  // The character's own effect rows link the effect but not a content owner.
  const ownRows = await port.all<{ effect_id: number }>(
    'SELECT effect_id FROM character_effect_uses WHERE character_id = ?',
    [characterId],
  );
  for (const row of ownRows) {
    if (chosen.has(row.effect_id)) continue;
    chosen.set(row.effect_id, 'character');
  }
  // A spell's effect is read only when it can be cast; it never applies from
  // being prepared, so it is merged after the passive set is taken.
  const passive = new Set(chosen.keys());
  const spellRows = await port.all<{
    effect_id: number;
    slug: string;
    owner: string | null;
  }>(
    `SELECT se.effect_id, s.slug, so.slug AS owner
       FROM spell_effect se
       JOIN spell s ON s.id = se.spell_id
       LEFT JOIN source so ON so.id = s.source_id`,
  );
  const knownSpells = new Set(spells.map((spell) => spell.ref));
  for (const row of spellRows) {
    const ref = reference(row.owner, row.slug);
    if (!knownSpells.has(ref)) continue;
    if (chosen.has(row.effect_id)) continue;
    chosen.set(row.effect_id, ref);
  }
  // So is the effect an action of a feature or an item opens: Rage has to
  // count from the press, not from the next time the sheet is read.
  const windowRows = await port.all<{
    effect_id: number;
    feature_slug: string | null;
    feature_owner: string | null;
    item_slug: string | null;
    item_owner: string | null;
  }>(
    `SELECT st.effect_id, f.slug AS feature_slug, fo.slug AS feature_owner,
            i.slug AS item_slug, io.slug AS item_owner
       FROM ability_action_step st
       JOIN ability_action a ON a.id = st.action_id
       LEFT JOIN feature f ON f.id = a.feature_id
       LEFT JOIN source fo ON fo.id = f.source_id
       LEFT JOIN item i ON i.id = a.item_id
       LEFT JOIN source io ON io.id = i.source_id
      WHERE st.effect_id IS NOT NULL`,
  );
  const carried = new Set(character.items.map((entry) => entry.item));
  for (const row of windowRows) {
    if (chosen.has(row.effect_id)) continue;
    if (row.feature_slug !== null) {
      const feature = reference(row.feature_owner, row.feature_slug);
      if (ownedFeatures.has(feature)) chosen.set(row.effect_id, feature);
    } else if (row.item_slug !== null) {
      const item = reference(row.item_owner, row.item_slug);
      if (carried.has(item)) chosen.set(row.effect_id, item);
    }
  }
  // An effect named by an open active row is read here, so its rows reach
  // `liveEffects`; when the window closes it leaves this list again.
  const activeRows = await port.all<{
    effect_id: number;
    feature_slug: string | null;
    feature_owner: string | null;
  }>(
    `SELECT e.effect_id, f.slug AS feature_slug, fo.slug AS feature_owner
       FROM character_active_effect e
       LEFT JOIN feature f ON f.id = e.feature_id
       LEFT JOIN source fo ON fo.id = f.source_id
      WHERE e.character_id = ? AND e.effect_id IS NOT NULL`,
    [characterId],
  );
  for (const row of activeRows) {
    if (chosen.has(row.effect_id)) continue;
    chosen.set(
      row.effect_id,
      row.feature_slug === null
        ? 'character'
        : reference(row.feature_owner, row.feature_slug),
    );
  }
  if (chosen.size === 0) return [];

  const rows = await port.all<{
    id: number;
    slug: string;
    name: string;
    owner: string | null;
    while_slug: string | null;
    while_owner: string | null;
  }>(
    `SELECT e.id, e.slug, e.name, o.slug AS owner,
            w.slug AS while_slug, wo.slug AS while_owner
       FROM effect e
       LEFT JOIN source o ON o.id = e.source_id
       LEFT JOIN effect w ON w.id = e.while_effect_id
       LEFT JOIN source wo ON wo.id = w.source_id
      ORDER BY o.slug, e.slug`,
  );
  const speeds = await port.all<{
    effect_id: number;
    kind: SpeedKind;
    speed_delta: number;
    multiplier: number;
    fixed_speed: number | null;
  }>('SELECT effect_id, kind, speed_delta, multiplier, fixed_speed FROM effect_speed');
  const senses = await port.all<{
    effect_id: number;
    kind: SenseKind;
    range_feet: number;
  }>('SELECT effect_id, kind, range_feet FROM effect_sense');
  const modifiers = await port.all<{
    effect_id: number;
    ability: AbilityCode;
    amount: number;
    max_score: number;
    max_delta: number | null;
    sets_to_personal_max: number;
  }>(
    `SELECT m.effect_id, a.code AS ability, m.amount, m.max_score, m.max_delta,
            m.sets_to_personal_max
       FROM effect_modifier m JOIN ability a ON a.id = m.ability_id`,
  );
  const rolls = await port.all<{
    modifier_id: number;
    effect_id: number;
    scope: SheetEffect['rollModifiers'][number]['scope'];
    ability: AbilityCode | null;
    kind: SheetEffect['rollModifiers'][number]['kind'];
    amount: number;
    dice: string | null;
    damage_type: string | null;
    trigger_text: string | null;
    basis: AbilityCode | null;
    multiplier_num: number;
    multiplier_den: number;
    when_kind: 'always' | 'proficient' | 'not_proficient' | 'ability_at_least';
    when_ability: AbilityCode | null;
    when_min: number | null;
    limit_kind: 'none' | 'turn' | 'rest';
    weapon_range: 'melee' | 'ranged' | null;
    skill_slug: string | null;
    skill_owner: string | null;
    min_amount: number | null;
    spell_cantrip: number;
    spell_school: SpellSchool | null;
    spell_class_slug: string | null;
    spell_class_owner: string | null;
    spell_damage_type: string | null;
    spell_picked: number;
  }>(
    `SELECT m.id AS modifier_id, m.effect_id, s.code AS scope, a.code AS ability,
            m.kind, m.amount, m.dice, dt.slug AS damage_type, m.trigger_text,
            b.code AS basis, m.multiplier_num, m.multiplier_den, m.when_kind,
            wa.code AS when_ability, m.when_min, m.limit_kind, m.weapon_range,
            m.spell_cantrip, m.spell_school, sc.slug AS spell_class_slug,
            sco.slug AS spell_class_owner, sdt.slug AS spell_damage_type,
            sk.slug AS skill_slug, sko.slug AS skill_owner, m.min_amount,
            m.spell_picked
       FROM effect_roll_modifier m
       JOIN roll_scope s ON s.id = m.scope_id
       LEFT JOIN ability a ON a.id = m.ability_id
       LEFT JOIN ability b ON b.id = m.basis_id
       LEFT JOIN ability wa ON wa.id = m.when_ability_id
       LEFT JOIN damage_type dt ON dt.id = m.damage_type_id
       LEFT JOIN class sc ON sc.id = m.spell_class_id
       LEFT JOIN source sco ON sco.id = sc.source_id
       LEFT JOIN damage_type sdt ON sdt.id = m.spell_damage_type_id
       LEFT JOIN skill sk ON sk.id = m.skill_id
       LEFT JOIN source sko ON sko.id = sk.source_id`,
  );
  const rollLevels = await port.all<{
    modifier_id: number;
    owner_level: number;
    amount: number | null;
    dice: string | null;
  }>(
    `SELECT modifier_id, owner_level, amount, dice
       FROM effect_roll_modifier_by_level
      ORDER BY modifier_id, owner_level`,
  );
  const speedLevels = await port.all<{
    effect_id: number;
    owner_level: number;
    speed_delta: number;
  }>(
    `SELECT effect_id, owner_level, speed_delta
       FROM effect_speed_by_level
      ORDER BY effect_id, owner_level`,
  );
  const crits = await port.all<{ effect_id: number; threshold: number }>(
    'SELECT effect_id, threshold FROM effect_crit',
  );
  const weaponProperties = await port.all<{
    effect_id: number;
    property: WeaponProperty;
  }>(
    `SELECT m.effect_id, p.code AS property
       FROM effect_weapon_property m JOIN weapon_property p ON p.id = m.property_id`,
  );
  const conditionModifiers = await port.all<{
    effect_id: number;
    condition_slug: string;
    condition_owner: string | null;
    relation: SheetEffect['conditionModifiers'][number]['relation'];
  }>(
    `SELECT m.effect_id, c.slug AS condition_slug, co.slug AS condition_owner,
            m.relation
       FROM effect_condition_modifier m
       JOIN condition c ON c.id = m.condition_id
       LEFT JOIN source co ON co.id = c.source_id`,
  );
  const damageModifiers = await port.all<{
    effect_id: number;
    damage_type: Ref;
    relation: DamageRelation;
  }>(
    `SELECT m.effect_id, dt.slug AS damage_type, m.relation
       FROM effect_damage_modifier m
       JOIN damage_type dt ON dt.id = m.damage_type_id`,
  );
  const saveProficiencies = await port.all<{ effect_id: number; ability: AbilityCode }>(
    `SELECT m.effect_id, a.code AS ability
       FROM effect_save_proficiency m
       JOIN ability a ON a.id = m.ability_id`,
  );
  const recharges = await port.all<{
    effect_id: number;
    interval: 'short_rest' | 'long_rest' | 'permanent';
    uses_max: number;
    short_rest_returns: number | null;
  }>(
    `SELECT effect_id, interval, uses_max, short_rest_returns FROM effect_recharge`,
  );
  const armourClasses = await port.all<{
    effect_id: number;
    kind: 'formula' | 'bonus' | 'minimum';
    base_ac: number;
    requires_no_armour: number;
    requires_no_shield: number;
    requires_no_heavy_armour: number;
    requires_armour: number;
  }>(
    `SELECT effect_id, kind, base_ac, requires_no_armour, requires_no_shield,
            requires_no_heavy_armour, requires_armour
       FROM effect_armour_class`,
  );
  const armourClassAbilities = await port.all<{ effect_id: number; ability: AbilityCode }>(
    `SELECT m.effect_id, a.code AS ability
       FROM effect_armour_class_ability m JOIN ability a ON a.id = m.ability_id
      ORDER BY m.effect_id, a.code`,
  );
  const actionOverrides = await port.all<{
    effect_id: number;
    action: string;
    activation: SheetActionOverride['activation'];
  }>(
    `SELECT effect_id, action, activation
       FROM effect_action_override
      ORDER BY effect_id, action`,
  );
  const extraActions = await port.all<{ effect_id: number; amount: number }>(
    'SELECT effect_id, amount FROM effect_extra_action',
  );
  const weaponStyles = await port.all<{
    effect_id: number;
    off_hand_modifier: number;
    two_handed_minimum: number | null;
  }>('SELECT effect_id, off_hand_modifier, two_handed_minimum FROM effect_weapon_style');
  const cantripRanges = await port.all<{
    effect_id: number;
    slug: string;
    owner: string | null;
    owner_level: number;
    min_range: number;
    bonus_range: number;
    per_level: number;
    spell_picked: number;
  }>(
    `SELECT r.effect_id, c.slug, o.slug AS owner, r.owner_level, r.min_range, r.bonus_range,
            r.per_level, r.spell_picked
       FROM effect_cantrip_range r
       JOIN class c ON c.id = r.class_id
       LEFT JOIN source o ON o.id = c.source_id`,
  );
  const traits = await port.all<{
    effect_id: number;
    kind: PackEffectTrait['kind'];
    amount: number | null;
    ability: AbilityCode | null;
    spell_slug: string | null;
    spell_owner: string | null;
    resource_slug: string | null;
    resource_owner: string | null;
  }>(
    `SELECT t.effect_id, t.kind, t.amount, a.code AS ability,
            s.slug AS spell_slug, so.slug AS spell_owner,
            r.slug AS resource_slug, ro.slug AS resource_owner
       FROM effect_trait t
       LEFT JOIN ability a ON a.id = t.ability_id
       LEFT JOIN spell s ON s.id = t.spell_id
       LEFT JOIN source so ON so.id = s.source_id
       LEFT JOIN resource r ON r.id = t.resource_id
       LEFT JOIN source ro ON ro.id = r.source_id
      ORDER BY t.effect_id, t.kind`,
  );
  const hpMaxPerLevel = await port.all<{ effect_id: number; per_level: number }>(
    'SELECT effect_id, per_level FROM effect_hp_max',
  );

  const effects: SheetEffect[] = [];
  const characterLevel = character.classes.reduce((sum, entry) => sum + entry.level, 0);
  const levelFor = (source: Ref): number => {
    const feature = features.find((entry) => entry.ref === source);
    if (feature === undefined) return characterLevel;
    if (feature.ownerKind === 'class') {
      return (
        character.classes.find((entry) => entry.class === feature.owner)?.level ??
        characterLevel
      );
    }
    if (feature.ownerKind === 'subclass') {
      return (
        character.classes.find((entry) => entry.subclass === feature.owner)?.level ??
        characterLevel
      );
    }
    return characterLevel;
  };
  /** How often a longer range is added: once, or once a level of its class. */
  const rangeSteps = (row: { slug: string; owner: string | null; per_level: number }): number => {
    if (row.per_level === 0) return 1;
    const ref = reference(row.owner, row.slug);
    return character.classes.find((entry) => entry.class === ref)?.level ?? 0;
  };
  for (const row of rows) {
    const source = chosen.get(row.id);
    if (source === undefined) continue;
    const ownerLevel = levelFor(source);
    const speedAtLevel = atLevel(
      speedLevels.filter((entry) => entry.effect_id === row.id),
      ownerLevel,
    );
    const crit = crits.find((entry) => entry.effect_id === row.id);
    const recharge = recharges.find((entry) => entry.effect_id === row.id);
    const armourClass = armourClasses.find((entry) => entry.effect_id === row.id);
    const picked = pickedSpellsOf(character, invocationContents, source);
    const cantripRange = cantripRanges.find(
      (entry) => entry.effect_id === row.id && entry.owner_level <= ownerLevel,
    );
    effects.push({
      ref: reference(row.owner, row.slug),
      source,
      name: row.name,
      speeds: speeds
        .filter((entry) => entry.effect_id === row.id)
        .map((entry) => ({
          kind: entry.kind,
          delta:
            entry.kind === 'walk'
              ? speedAtLevel?.speed_delta ?? entry.speed_delta
              : entry.speed_delta,
          ...speedShape(entry),
        })),
      senses: senses
        .filter((entry) => entry.effect_id === row.id)
        .map((entry) => ({ kind: entry.kind, rangeFeet: entry.range_feet })),
      abilityModifiers: modifiers
        .filter((entry) => entry.effect_id === row.id)
        .map((entry) => ({
          ability: entry.ability,
          amount: entry.amount,
          maxScore: entry.max_score,
          maxDelta: entry.max_delta,
          setsToPersonalMax: entry.sets_to_personal_max === 1,
        })),
      armourClass:
        armourClass === undefined
          ? null
          : {
              kind: armourClass.kind,
              base: armourClass.base_ac,
              abilities: armourClassAbilities
                .filter((entry) => entry.effect_id === row.id)
                .map((entry) => entry.ability),
              requiresNoArmour: armourClass.requires_no_armour === 1,
              requiresNoShield: armourClass.requires_no_shield === 1,
              requiresNoHeavyArmour: armourClass.requires_no_heavy_armour === 1,
              ...(armourClass.requires_armour === 1 ? { requiresArmour: true } : {}),
            },
      rollModifiers: rolls
        .filter((entry) => entry.effect_id === row.id)
        .map((entry) => {
          const levelRow = atLevel(
            rollLevels.filter((level) => level.modifier_id === entry.modifier_id),
            ownerLevel,
          );
          return {
            id: entry.modifier_id,
            scope: entry.scope,
            ability: entry.ability,
            kind: entry.kind,
            amount: levelRow?.amount ?? entry.amount,
            dice: levelRow?.dice ?? entry.dice,
            damageType: entry.damage_type,
            trigger: entry.trigger_text,
            basis: entry.basis,
            multiplier: {
              numerator: entry.multiplier_num,
              denominator: entry.multiplier_den,
            },
            when: rollCondition(entry),
            limit: entry.limit_kind,
            ...(entry.weapon_range === null ? {} : { weaponRange: entry.weapon_range }),
            ...(entry.skill_slug === null ? {} : { skill: entry.skill_slug }),
            ...(entry.min_amount === null ? {} : { minAmount: entry.min_amount }),
            ...spellFilterOf(entry),
          };
        }),
      requiresActive: !passive.has(row.id),
      critThreshold: crit?.threshold ?? null,
      weaponProperties: weaponProperties
        .filter((entry) => entry.effect_id === row.id)
        .map((entry) => entry.property),
      conditionModifiers: conditionModifiers
        .filter((entry) => entry.effect_id === row.id)
        .map((entry) => ({
          condition: reference(entry.condition_owner, entry.condition_slug),
          relation: entry.relation,
        })),
      damageModifiers: damageModifiers
        .filter((entry) => entry.effect_id === row.id)
        .map((entry) => ({ damageType: entry.damage_type, relation: entry.relation })),
      saveProficiencies: saveProficiencies
        .filter((entry) => entry.effect_id === row.id)
        .map((entry) => entry.ability),
      actionOverrides: actionOverrides
        .filter((entry) => entry.effect_id === row.id)
        .map((entry) => ({ action: entry.action, activation: entry.activation })),
      extraActions:
        extraActions.find((entry) => entry.effect_id === row.id)?.amount ?? 0,
      hpMaxBonus: hpBonusFor(
        hpMaxPerLevel.find((entry) => entry.effect_id === row.id)?.per_level ?? 0,
        ownerLevel,
      ),
      ...weaponStyleOf(weaponStyles.find((entry) => entry.effect_id === row.id)),
      ...(cantripRange === undefined
        ? {}
        : {
            cantripRange: {
              class: reference(cantripRange.owner, cantripRange.slug),
              minRange: cantripRange.min_range,
              bonusRange: cantripRange.bonus_range * rangeSteps(cantripRange),
              ...(cantripRange.spell_picked === 1 ? { picked: true } : {}),
            },
          }),
      ...(picked.length === 0 ? {} : { pickedSpells: picked }),
      ...(row.while_slug === null
        ? {}
        : { whileActive: reference(row.while_owner, row.while_slug) }),
      ...traitsOf(traits.filter((entry) => entry.effect_id === row.id)),
      recharge:
        recharge === undefined
          ? null
          : {
              interval: recharge.interval,
              max: recharge.uses_max,
              shortRestReturns: recharge.short_rest_returns,
            },
    });
  }
  return effects.sort(
    (a, b) => a.source.localeCompare(b.source) || a.name.localeCompare(b.name),
  );
}

function traitsOf(
  rows: readonly {
    kind: PackEffectTrait['kind'];
    amount: number | null;
    ability: AbilityCode | null;
    spell_slug: string | null;
    spell_owner: string | null;
    resource_slug: string | null;
    resource_owner: string | null;
  }[],
): Pick<SheetEffect, 'traits'> {
  if (rows.length === 0) return {};
  return {
    traits: rows.map((row) => ({
      kind: row.kind,
      ...(row.amount === null ? {} : { amount: row.amount }),
      ...(row.ability === null ? {} : { ability: row.ability }),
      ...(row.spell_slug === null ? {} : { spell: reference(row.spell_owner, row.spell_slug) }),
      ...(row.resource_slug === null
        ? {}
        : { resource: reference(row.resource_owner, row.resource_slug) }),
    })),
  };
}

async function readUseDetails(
  port: DatabasePort,
  character: SheetData['character'],
): Promise<SheetUseDetail[]> {
  const level = character.classes.reduce((sum, entry) => sum + entry.level, 0);
  const rows = await port.all<{
    slug: string;
    name: string;
    owner: string | null;
    uses_max: number;
    bonus: number;
  }>(
    `SELECT e.slug, e.name, o.slug AS owner, r.uses_max,
            COALESCE((
              SELECT SUM(b.uses_bonus) FROM effect_recharge_level_bonus b
               WHERE b.effect_id = e.id AND b.class_level <= ?
            ), 0) AS bonus
       FROM effect e
       JOIN effect_recharge r ON r.effect_id = e.id
       LEFT JOIN source o ON o.id = e.source_id
      ORDER BY o.slug, e.slug`,
    [level],
  );
  return rows.map((row) => ({
    ref: reference(row.owner, row.slug),
    name: row.name,
    max: row.uses_max + row.bonus,
  }));
}

/** A character with two casting classes shares one slot table; Pact Magic is
 *  its own pool and comes from the Warlock's own rows. */
async function readSpellSlotMax(
  port: DatabasePort,
  character: SheetData['character'],
): Promise<SheetSlotMax[]> {
  const classRows = await port.all<{
    id: number;
    slug: string;
    owner: string | null;
    casting_progression: CastingProgression;
  }>(
    `SELECT c.id, c.slug, o.slug AS owner, c.casting_progression
       FROM class c LEFT JOIN source o ON o.id = c.source_id`,
  );
  const subclassRows = await port.all<{
    slug: string;
    owner: string | null;
    casting_progression: CastingProgression;
  }>(
    `SELECT s.slug, o.slug AS owner, s.casting_progression
       FROM subclass s LEFT JOIN source o ON o.id = s.source_id`,
  );
  const casting: CasterLevelEntry[] = [];
  let pactClassId: number | null = null;
  let pactLevel = 0;
  for (const entry of character.classes) {
    const row = classRows.find(
      (candidate) => reference(candidate.owner, candidate.slug) === entry.class,
    );
    if (row === undefined) continue;
    casting.push({ level: entry.level, progression: row.casting_progression });
    if (row.casting_progression === 'pact') {
      pactClassId = row.id;
      pactLevel = entry.level;
    }
    if (entry.subclass === null) continue;
    // Eldritch Knight and Arcane Trickster cast from a `third` subclass, so
    // the progression can live one table down.
    const subclass = subclassRows.find(
      (candidate) => reference(candidate.owner, candidate.slug) === entry.subclass,
    );
    if (subclass !== undefined) {
      casting.push({ level: entry.level, progression: subclass.casting_progression });
    }
  }

  const sharedLevel = casterLevel(casting);
  const combined = await port.all<{
    caster_level: number;
    slot_level: number;
    slot_count: number;
  }>('SELECT caster_level, slot_level, slot_count FROM multiclass_spell_slot');
  const rows: SheetSlotMax[] = combined
    .filter((row) => row.caster_level === sharedLevel && row.slot_count > 0)
    .map((row) => ({ pool: 'spellcasting', level: row.slot_level, max: row.slot_count }));

  if (pactClassId !== null) {
    const pact = await port.all<{ slot_level: number; slot_count: number }>(
      `SELECT slot_level, slot_count FROM class_spell_slot
        WHERE class_id = ? AND class_level = ?`,
      [pactClassId, pactLevel],
    );
    for (const row of pact) {
      if (row.slot_count > 0) {
        rows.push({ pool: 'pact', level: row.slot_level, max: row.slot_count });
      }
    }
  }
  return rows;
}

async function readResources(
  port: DatabasePort,
  characterId: number,
  character: SheetData['character'],
  ownedFeatures: ReadonlyMap<Ref, number>,
): Promise<SheetResource[]> {
  const details = await readResourceDetails(port);
  const rows = await port.all<{
    resource_id: number;
    spent: number;
    max_override: number | null;
    short_rest_generation: number;
    long_rest_generation: number;
    rests_left: number | null;
  }>(
    `SELECT resource_id, spent, max_override, short_rest_generation, long_rest_generation,
            rests_left
       FROM character_resource WHERE character_id = ?`,
    [characterId],
  );
  const byId = new Map(rows.map((row) => [row.resource_id, row]));
  const classLevels = new Map<Ref, number>();
  for (const entry of character.classes) classLevels.set(entry.class, entry.level);
  return details
    .filter((detail) => ownsResource(character, detail.resource, ownedFeatures))
    .map((detail) => {
      const row = byId.get(detail.id);
      const level = resourceOwnerLevel(character, detail.resource, classLevels, ownedFeatures);
      return {
        ...detail.resource,
        level,
        spent: row?.spent ?? 0,
        maxOverride: row?.max_override ?? null,
        shortRestGeneration: row?.short_rest_generation ?? 0,
        longRestGeneration: row?.long_rest_generation ?? 0,
        ...(row?.rests_left == null ? {} : { restsLeft: row.rests_left }),
      };
    });
}

/** The level a resource's uses table is read at: the class level for a class
 *  pool, the character level for a feat's or an invocation's, the feature's
 *  reach otherwise. */
function resourceOwnerLevel(
  character: SheetData['character'],
  resource: ResourceDetail,
  classLevels: ReadonlyMap<Ref, number>,
  ownedFeatures: ReadonlyMap<Ref, number>,
): number {
  if (resource.classRef !== null) return classLevels.get(resource.classRef) ?? 0;
  if (resource.featRef !== undefined || resource.invocationRef !== undefined) {
    return character.classes.reduce((sum, entry) => sum + entry.level, 0);
  }
  return ownedFeatures.get(resource.featureRef ?? '') ?? 0;
}

/** A resource belongs to a character through its class, the feature that
 *  grants it, or a feat or invocation it holds. A pack-level row with none is nobody's. */
function ownsResource(
  character: SheetData['character'],
  resource: ResourceDetail,
  ownedFeatures: ReadonlyMap<Ref, number>,
): boolean {
  if (resource.classRef !== null) {
    return character.classes.some((entry) => entry.class === resource.classRef);
  }
  if (resource.featureRef !== null) return ownedFeatures.has(resource.featureRef);
  if (resource.featRef !== undefined) return ownedFeatRefs(character).has(resource.featRef);
  if (resource.invocationRef !== undefined) {
    return character.invocations.includes(resource.invocationRef);
  }
  return false;
}

interface ResourceDetailRow {
  id: number;
  slug: string;
  name: string;
  owner: string | null;
  class_slug: string | null;
  class_owner: string | null;
  feature_slug: string | null;
  feature_owner: string | null;
  feat_slug: string | null;
  feat_owner: string | null;
  invocation_slug: string | null;
  invocation_owner: string | null;
  max_minimum: number | null;
  use_dice: string | null;
}

async function readResourceDetails(
  port: DatabasePort,
): Promise<{ id: number; resource: ResourceDetail }[]> {
  const rows = await port.all<ResourceDetailRow>(
    `SELECT r.id, r.slug, r.name, o.slug AS owner, r.max_minimum, r.use_dice,
            iv.slug AS invocation_slug, ivo.slug AS invocation_owner,
            c.slug AS class_slug, co.slug AS class_owner,
            f.slug AS feature_slug, fo.slug AS feature_owner,
            ft.slug AS feat_slug, fto.slug AS feat_owner
       FROM resource r
       LEFT JOIN source o ON o.id = r.source_id
       LEFT JOIN class c ON c.id = r.class_id
       LEFT JOIN source co ON co.id = c.source_id
       LEFT JOIN feature f ON f.id = r.feature_id
       LEFT JOIN source fo ON fo.id = f.source_id
       LEFT JOIN feat ft ON ft.id = r.feat_id
       LEFT JOIN source fto ON fto.id = ft.source_id
       LEFT JOIN invocation iv ON iv.id = r.invocation_id
       LEFT JOIN source ivo ON ivo.id = iv.source_id
      ORDER BY r.display_order, r.slug`,
  );
  const terms = await port.all<{
    resource_id: number;
    kind: PackResourceTerm['kind'];
    amount: number | null;
    multiplier: number;
    ability: AbilityCode | null;
    class_slug: string | null;
    class_owner: string | null;
    note: string | null;
  }>(
    `SELECT t.resource_id, t.kind, t.amount, t.multiplier, a.code AS ability,
            c.slug AS class_slug, co.slug AS class_owner, t.note
       FROM resource_max_term t
       LEFT JOIN ability a ON a.id = t.ability_id
       LEFT JOIN class c ON c.id = t.class_id
       LEFT JOIN source co ON co.id = c.source_id
      ORDER BY t.resource_id, t.term_no`,
  );
  const recovery = await port.all<{
    resource_id: number;
    event: PackResourceRecovery['event'];
    amount: number | null;
    from_level: number;
    rest_dice: string | null;
    up_to: number | null;
  }>(
    `SELECT resource_id, event, amount, from_level, rest_dice, up_to
       FROM resource_recovery ORDER BY resource_id, event`,
  );
  const recoveryTerms = await port.all<{
    resource_id: number;
    event: PackResourceRecovery['event'];
    kind: PackResourceTerm['kind'];
    amount: number | null;
    multiplier: number;
    ability: AbilityCode | null;
    class_slug: string | null;
    class_owner: string | null;
    note: string | null;
  }>(
    `SELECT t.resource_id, t.event, t.kind, t.amount, t.multiplier, a.code AS ability,
            c.slug AS class_slug, co.slug AS class_owner, t.note
       FROM resource_recovery_term t
       LEFT JOIN ability a ON a.id = t.ability_id
       LEFT JOIN class c ON c.id = t.class_id
       LEFT JOIN source co ON co.id = c.source_id
      ORDER BY t.resource_id, t.event, t.term_no`,
  );
  const maxByLevel = await port.all<{
    resource_id: number;
    level: number;
    max: number;
  }>(
    `SELECT resource_id, class_level AS level, max_uses AS max
       FROM resource_max_by_level
      ORDER BY resource_id, class_level`,
  );

  return rows.map((row) => {
    const resourceTerms: PackResourceTerm[] = terms
      .filter((term) => term.resource_id === row.id)
      .map((term) => ({
        kind: term.kind,
        amount: term.amount ?? undefined,
        multiplier: term.multiplier,
        ability: term.ability ?? undefined,
        class:
          term.class_slug === null
            ? undefined
            : reference(term.class_owner, term.class_slug),
        note: term.note ?? undefined,
      }));
    return {
      id: row.id,
      resource: {
        ref: reference(row.owner, row.slug),
        name: row.name,
        classRef:
          row.class_slug === null ? null : reference(row.class_owner, row.class_slug),
        featureRef:
          row.feature_slug === null
            ? null
            : reference(row.feature_owner, row.feature_slug),
        ...(row.feat_slug === null
          ? {}
          : { featRef: reference(row.feat_owner, row.feat_slug) }),
        ...(row.invocation_slug === null
          ? {}
          : { invocationRef: reference(row.invocation_owner, row.invocation_slug) }),
        ...(row.use_dice === null ? {} : { useDice: row.use_dice }),
        terms: resourceTerms,
        maxByLevel: maxByLevel
          .filter((entry) => entry.resource_id === row.id)
          .map((entry) => ({ level: entry.level, max: entry.max })),
        minimum: row.max_minimum ?? 0,
        recovery: recovery
          .filter((entry) => entry.resource_id === row.id)
          .map((entry) => {
            const terms = recoveryTerms
              .filter(
                (term) => term.resource_id === row.id && term.event === entry.event,
              )
              .map((term) => ({
                kind: term.kind,
                amount: term.amount ?? undefined,
                multiplier: term.multiplier,
                ability: term.ability ?? undefined,
                class:
                  term.class_slug === null
                    ? undefined
                    : reference(term.class_owner, term.class_slug),
                note: term.note ?? undefined,
              }));
            const recovery: PackResourceRecovery = {
              event: entry.event,
              amount: terms.length > 0 ? undefined : entry.amount ?? undefined,
              terms: terms.length > 0 ? terms : undefined,
            };
            if (entry.from_level > 1) recovery.fromLevel = entry.from_level;
            if (entry.rest_dice !== null) recovery.restDice = entry.rest_dice;
            if (entry.up_to !== null) recovery.upTo = entry.up_to;
            return recovery;
          }),
      },
    };
  });
}

/** Every condition the installed content knows, with the text that explains
 *  it. The sheet is where a player asks "what does prone do?". */
async function readSheetConditions(port: DatabasePort): Promise<SheetConditionInfo[]> {
  const rows = await port.all<{
    slug: string;
    name: string;
    owner: string | null;
    description: string | null;
  }>(
    `SELECT c.slug, c.name, o.slug AS owner, c.description
       FROM condition c
       LEFT JOIN source o ON o.id = c.source_id
      ORDER BY o.slug, c.slug`,
  );
  return rows.map((row) => ({
    ref: reference(row.owner, row.slug),
    name: row.name,
    description: row.description,
  }));
}

async function readSheetSkills(port: DatabasePort): Promise<SheetSkillContent[]> {
  const rows = await port.all<{
    slug: string;
    name: string;
    owner: string | null;
    ability: AbilityCode;
  }>(
    `SELECT s.slug, s.name, o.slug AS owner, a.code AS ability
       FROM skill s
       JOIN ability a ON a.id = s.ability_id
       LEFT JOIN source o ON o.id = s.source_id
      ORDER BY o.slug, s.slug`,
  );
  return rows.map((row) => ({
    ref: reference(row.owner, row.slug),
    name: row.name,
    ability: row.ability,
  }));
}

/** Only the character's own classes are needed; the level and casting ability
 *  are what spell save DC and attack bonus read, and the hit die is what a
 *  short rest spends. */
async function readSheetClasses(
  port: DatabasePort,
  character: SheetData['character'],
): Promise<SheetClassContent[]> {
  const rows = await port.all<{
    slug: string;
    name: string;
    owner: string | null;
    hit_die: number;
    ability: AbilityCode | null;
    progression: CastingProgression;
    prepared_change: PreparedChange | null;
    cantrip_change: SheetClassContent['cantripChange'];
  }>(
    `SELECT c.slug, c.name, o.slug AS owner, c.hit_die, a.code AS ability,
            c.casting_progression AS progression, c.prepared_change, c.cantrip_change
       FROM class c
       LEFT JOIN source o ON o.id = c.source_id
       LEFT JOIN ability a ON a.id = c.spellcasting_ability_id
      ORDER BY o.slug, c.slug`,
  );
  const result: SheetClassContent[] = [];
  const grantChanges = await port.all<{
    slug: string;
    owner: string | null;
    change: PreparedChange;
  }>(
    `SELECT DISTINCT c.slug, o.slug AS owner, g.change_rule AS change
       FROM class_grant_change g
       JOIN class c ON c.id = g.class_id
       LEFT JOIN source o ON o.id = c.source_id`,
  );
  const martialDies = await port.all<{
    class_slug: string;
    class_owner: string | null;
    class_level: number;
    die_sides: number;
  }>(
    `SELECT c.slug AS class_slug, o.slug AS class_owner, m.class_level, m.die_sides
       FROM class_martial_die m
       JOIN class c ON c.id = m.class_id
       LEFT JOIN source o ON o.id = c.source_id
      ORDER BY c.slug, m.class_level`,
  );
  for (const entry of character.classes) {
    const row = rows.find((candidate) => reference(candidate.owner, candidate.slug) === entry.class);
    if (row === undefined) continue;
    const die = martialDies
      .filter(
        (candidate) =>
          reference(candidate.class_owner, candidate.class_slug) === entry.class &&
          candidate.class_level <= entry.level,
      )
      .sort((left, right) => right.class_level - left.class_level)[0];
    result.push({
      ref: entry.class,
      name: row.name,
      level: entry.level,
      hitDie: row.hit_die,
      martialDie: die?.die_sides ?? null,
      spellcastingAbility: row.ability,
      castingProgression: row.progression,
      preparedChange: row.prepared_change,
      cantripChange: row.cantrip_change,
      grantChanges: grantChanges
        .filter((candidate) => reference(candidate.owner, candidate.slug) === entry.class)
        .map((candidate) => candidate.change),
    });
  }
  return result;
}

/** Only the content facts are read here: price, attunement, the magic flag,
 *  whether an effect rides the item, plus armour and the weapon's own numbers.
 *  Quantity, equipped and attuned are the character's state, so the sheet
 *  edits one place. */
async function readSheetItems(
  port: DatabasePort,
  character: SheetData['character'],
): Promise<SheetItemContent[]> {
  const rows = await port.all<{
    slug: string;
    name: string;
    owner: string | null;
    weight: number;
    cost_cp: number;
    requires_attunement: number;
    is_magical_item: number;
    has_effects: number;
    description: string | null;
    armour_type: ArmourChoice['type'] | null;
    base_ac: number | null;
    max_dex_bonus: number | null;
    stealth_disadvantage: number | null;
    strength: number | null;
  }>(
    `SELECT i.slug, i.name, o.slug AS owner, i.weight, i.cost_cp,
            i.requires_attunement, i.is_magical_item, i.description,
            EXISTS (SELECT 1 FROM item_effect ie WHERE ie.item_id = i.id) AS has_effects,
            a.armour_type, a.base_ac, a.max_dex_bonus, a.stealth_disadvantage,
            a.strength
       FROM item i
       LEFT JOIN source o ON o.id = i.source_id
       LEFT JOIN armour a ON a.item_id = i.id
      ORDER BY o.slug, i.slug`,
  );
  const weapons = await port.all<WeaponRow>(
    `SELECT i.slug, i.name, o.slug AS owner, wc.code AS category,
            w.damage_dice, dt.slug AS damage_type, w.versatile_dice,
            mp.code AS mastery, w.attack_bonus, w.damage_bonus,
            w.thrown_range, w.thrown_range_long,
            w.range_normal, w.range_long,
            am.slug AS ammo_slug, amo.slug AS ammo_owner
       FROM weapon w
       JOIN item i ON i.id = w.item_id
       LEFT JOIN source o ON o.id = i.source_id
       JOIN weapon_category wc ON wc.id = w.category_id
       JOIN damage_type dt ON dt.id = w.damage_type_id
       LEFT JOIN mastery_property mp ON mp.id = w.mastery_property_id
       LEFT JOIN item am ON am.id = w.ammunition_id
       LEFT JOIN source amo ON amo.id = am.source_id
      ORDER BY o.slug, i.slug`,
  );
  const properties = await port.all<{ ref: string; code: WeaponProperty }>(
    `SELECT COALESCE(o.slug || '/', '') || i.slug AS ref, wp.code
       FROM weapon_property_map m
       JOIN weapon w ON w.item_id = m.item_id
       JOIN item i ON i.id = w.item_id
       LEFT JOIN source o ON o.id = i.source_id
       JOIN weapon_property wp ON wp.id = m.property_id
      ORDER BY i.slug, wp.code`,
  );

  const carried = new Set(character.items.map((entry) => entry.item));
  const items: SheetItemContent[] = [];
  for (const row of rows) {
    const ref = reference(row.owner, row.slug);
    if (!carried.has(ref)) continue;
    items.push({
      ref,
      name: row.name,
      weight: row.weight,
      costCp: row.cost_cp,
      requiresAttunement: row.requires_attunement === 1,
      isMagicalItem: row.is_magical_item === 1,
      hasEffects: row.has_effects === 1,
      description: row.description,
      armour: armourOf(row),
      weapon: weaponOf(ref, weapons, properties),
    });
  }
  return items;
}

interface WeaponRow {
  slug: string;
  name: string;
  owner: string | null;
  category: WeaponCategory;
  damage_dice: string;
  damage_type: string;
  versatile_dice: string | null;
  mastery: MasteryProperty | null;
  attack_bonus: number;
  damage_bonus: number;
  thrown_range: number | null;
  thrown_range_long: number | null;
  range_normal: number | null;
  range_long: number | null;
  ammo_slug: string | null;
  ammo_owner: string | null;
}

function weaponOf(
  ref: Ref,
  rows: readonly WeaponRow[],
  properties: readonly { ref: string; code: WeaponProperty }[],
): SheetWeaponContent | null {
  const row = rows.find((entry) => reference(entry.owner, entry.slug) === ref);
  if (row === undefined) return null;
  return {
    category: row.category,
    damageDice: row.damage_dice,
    damageType: row.damage_type,
    versatileDice: row.versatile_dice,
    masteryProperty: row.mastery,
    properties: properties.filter((entry) => entry.ref === ref).map((entry) => entry.code),
    attackBonus: row.attack_bonus,
    damageBonus: row.damage_bonus,
    ammunition:
      row.ammo_slug === null ? null : reference(row.ammo_owner, row.ammo_slug),
    thrownRange:
      row.thrown_range === null
        ? null
        : { normal: row.thrown_range, long: row.thrown_range_long },
    range:
      row.range_normal === null
        ? null
        : { normal: row.range_normal, long: row.range_long },
  };
}

function armourOf(row: {
  armour_type: ArmourChoice['type'] | null;
  base_ac: number | null;
  max_dex_bonus: number | null;
  stealth_disadvantage: number | null;
  strength: number | null;
}): ArmourChoice | null {
  if (row.armour_type === null || row.base_ac === null) return null;
  return {
    type: row.armour_type,
    baseAc: row.base_ac,
    maxDexBonus: row.max_dex_bonus,
    stealthDisadvantage: row.stealth_disadvantage === 1,
    ...(row.strength === null ? {} : { strength: row.strength }),
  };
}

interface SpellRow {
  id: number;
  slug: string;
  name: string;
  owner: string | null;
  spell_level: number;
  school: string;
  casting_time: string;
  spell_range: string;
  duration: string;
  duration_rounds: number | null;
  concentration: number;
  ritual: number;
  verbal: number;
  somatic: number;
  material: number;
  description: string | null;
}

interface SpellRolls {
  attack: SheetSpellContent['attack'];
  save: SheetSpellContent['save'];
  damage: SheetSpellContent['damage'];
  damageTypeChoices: string[];
  heal: string | null;
  scaling: SheetSpellContent['scaling'];
}

const NO_ROLLS: SpellRolls = {
  attack: null,
  save: null,
  damage: [],
  damageTypeChoices: [],
  heal: null,
  scaling: [],
};

/** The flag and the save are carried only where they are set. */
function spellDamageRow(
  dice: string,
  type: string,
  separate: number,
  save: AbilityCode | null = null,
): SheetSpellDamage {
  const damage: SheetSpellDamage = { dice, type };
  if (separate === 1) damage.separate = true;
  if (save !== null) damage.save = save;
  return damage;
}

/** The spell's own roll rows, including the scaling table. A spell with no row
 *  is still castable: the card logs the cast. */
async function readSpellRolls(port: DatabasePort): Promise<Map<number, SpellRolls>> {
  const attacks = await port.all<{
    spell_id: number;
    ability: AbilityCode | null;
    bonus: number;
  }>(
    `SELECT s.spell_id, a.code AS ability, s.bonus
       FROM spell_attack s LEFT JOIN ability a ON a.id = s.ability_id`,
  );
  const saves = await port.all<{ spell_id: number; ability: AbilityCode }>(
    `SELECT s.spell_id, a.code AS ability
       FROM spell_save s JOIN ability a ON a.id = s.ability_id`,
  );
  const damages = await port.all<{
    spell_id: number;
    damage_no: number;
    dice: string;
    type: string;
    separate: number;
    save: AbilityCode | null;
  }>(
    `SELECT d.spell_id, d.damage_no, d.dice, dt.slug AS type, d.separate, a.code AS save
       FROM spell_damage d JOIN damage_type dt ON dt.id = d.damage_type_id
       LEFT JOIN ability a ON a.id = d.save_ability_id
      ORDER BY d.spell_id, d.damage_no`,
  );
  const typeChoices = await port.all<{ spell_id: number; type: string }>(
    `SELECT sdt.spell_id, dt.slug AS type
       FROM spell_damage_type sdt JOIN damage_type dt ON dt.id = sdt.damage_type_id
      WHERE sdt.selection = 'choice'
      ORDER BY sdt.spell_id, dt.slug`,
  );
  const heals = await port.all<{ spell_id: number; dice: string }>(
    'SELECT spell_id, dice FROM spell_heal',
  );
  const scalings = await port.all<{
    spell_id: number;
    level: number;
    damage_no: number;
    dice: string | null;
    type: string | null;
    heal: string | null;
    note: string | null;
    separate: number;
  }>(
    `SELECT s.spell_id, s.level, s.damage_no, s.dice, dt.slug AS type, s.heal, s.note,
            s.separate
       FROM spell_scaling s LEFT JOIN damage_type dt ON dt.id = s.damage_type_id
      ORDER BY s.spell_id, s.level, s.damage_no`,
  );

  const rolls = new Map<number, SpellRolls>();
  const entryFor = (spellId: number): SpellRolls => {
    const existing = rolls.get(spellId);
    if (existing !== undefined) return existing;
    const created: SpellRolls = {
      ...NO_ROLLS,
      damage: [],
      damageTypeChoices: [],
      scaling: [],
    };
    rolls.set(spellId, created);
    return created;
  };

  for (const row of attacks) {
    entryFor(row.spell_id).attack = { ability: row.ability, bonus: row.bonus };
  }
  for (const row of saves) {
    entryFor(row.spell_id).save = { ability: row.ability };
  }
  for (const row of damages) {
    entryFor(row.spell_id).damage.push(
      spellDamageRow(row.dice, row.type, row.separate, row.save),
    );
  }
  for (const row of typeChoices) {
    const types = entryFor(row.spell_id).damageTypeChoices;
    if (!types.includes(row.type)) types.push(row.type);
  }
  for (const row of heals) {
    entryFor(row.spell_id).heal = row.dice;
  }
  for (const row of scalings) {
    const scaling = entryFor(row.spell_id).scaling;
    let level = scaling.find((entry) => entry.level === row.level);
    if (level === undefined) {
      level = { level: row.level, damage: [], heal: row.heal, note: row.note };
      scaling.push(level);
    }
    if (row.dice !== null && row.type !== null) {
      level.damage.push(spellDamageRow(row.dice, row.type, row.separate));
    }
  }
  return rolls;
}

/** A spell the character holds from either a class list or a feature grant.
 *  A spell prepared by two classes is two rows, because each class carries its
 *  own spell attack bonus and save DC. */
async function readSheetSpells(
  port: DatabasePort,
  character: SheetData['character'],
  owned: OwnedFeatures,
  invocations: { casts: readonly SheetSpellFreeCast[]; warlock: Ref | null },
): Promise<SheetSpellContent[]> {
  const rows = await port.all<SpellRow>(
    `SELECT s.id, s.slug, s.name, o.slug AS owner, s.spell_level, s.school,
            s.casting_time, s.spell_range, s.duration, s.duration_rounds, s.concentration,
            s.ritual, s.verbal, s.somatic, s.material, s.description
       FROM spell s
       LEFT JOIN source o ON o.id = s.source_id
      ORDER BY o.slug, s.slug`,
  );
  const rolls = await readSpellRolls(port);
  const byRef = new Map(rows.map((row) => [reference(row.owner, row.slug), row]));
  const grantedRows = await port.all<{
    feature_slug: string;
    feature_owner: string | null;
    spell_slug: string;
    spell_owner: string | null;
    grant_level: number | null;
    replaceable: number;
  }>(
    `SELECT f.slug AS feature_slug, fo.slug AS feature_owner,
            s.slug AS spell_slug, so.slug AS spell_owner, gs.grant_level, gs.replaceable
       FROM granted_spell gs
       JOIN feature f ON f.id = gs.feature_id
       LEFT JOIN source fo ON fo.id = f.source_id
       JOIN spell s ON s.id = gs.spell_id
       LEFT JOIN source so ON so.id = s.source_id
      ORDER BY fo.slug, f.slug, so.slug, s.slug`,
  );
  const spells: SheetSpellContent[] = [];
  for (const entry of character.spells) {
    const row = byRef.get(entry.spell);
    if (row === undefined) continue;
    spells.push(
      spellContent(
        row,
        entry.class,
        {
          prepared: entry.prepared,
          inSpellbook: entry.inSpellbook,
          granted: entry.granted === true,
        },
        rolls.get(row.id) ?? NO_ROLLS,
      ),
    );
  }
  for (const entry of character.cantrips) {
    const row = byRef.get(entry.spell);
    if (row === undefined) continue;
    spells.push(
      spellContent(
        row,
        entry.class,
        {
          prepared: false,
          inSpellbook: false,
          granted: entry.granted === true,
        },
        rolls.get(row.id) ?? NO_ROLLS,
      ),
    );
  }
  const seen = new Set<Ref>();
  for (const entry of character.grantedSpells) {
    if (seen.has(entry.spell)) continue;
    seen.add(entry.spell);
    const row = byRef.get(entry.spell);
    if (row === undefined) continue;
    spells.push(
      spellContent(
        row,
        null,
        {
          prepared: false,
          inSpellbook: false,
          granted: true,
        },
        rolls.get(row.id) ?? NO_ROLLS,
      ),
    );
  }
  // A granted spell is derived from the feature that owns it, not stored on
  // the character. A swap in character_granted_spell takes the place of the
  // feature's replaceable grant; its other grants still show.
  const swapped = new Set(character.grantedSpells.map((entry) => entry.feature));
  const shown = new Set(spells.map((spell) => spell.ref));
  const classByFeature = castingClasses(character, owned.contents);
  for (const grant of grantedRows) {
    const feature = reference(grant.feature_owner, grant.feature_slug);
    const ownerLevel = owned.levels.get(feature);
    if (ownerLevel === undefined) continue;
    if (grant.grant_level !== null && grant.grant_level > ownerLevel) continue;
    const spellRef = reference(grant.spell_owner, grant.spell_slug);
    if (swapped.has(feature) && grant.replaceable === 1) continue;
    if (shown.has(spellRef)) continue;
    const row = byRef.get(spellRef);
    if (row === undefined) continue;
    shown.add(spellRef);
    spells.push(
      spellContent(
        row,
        classByFeature.get(feature) ?? null,
        { prepared: false, inSpellbook: false, granted: true },
        rolls.get(row.id) ?? NO_ROLLS,
      ),
    );
  }
  const heldFeats = ownedFeatRefs(character);
  for (const { spell, feat } of [
    ...pickedFeatSpells(character, heldFeats),
    ...(await readFeatGrantedSpells(port, heldFeats)),
  ]) {
    if (shown.has(spell)) continue;
    const row = byRef.get(spell);
    if (row === undefined) continue;
    shown.add(spell);
    spells.push({
      ...spellContent(
        row,
        styleClass(character, feat),
        { prepared: false, inSpellbook: false, granted: true },
        rolls.get(row.id) ?? NO_ROLLS,
      ),
      grantedBy: feat,
    });
  }
  for (const { spell } of invocations.casts) {
    if (shown.has(spell)) continue;
    const row = byRef.get(spell);
    if (row === undefined) continue;
    shown.add(spell);
    spells.push(
      spellContent(
        row,
        invocations.warlock,
        { prepared: false, inSpellbook: false, granted: true },
        rolls.get(row.id) ?? NO_ROLLS,
      ),
    );
  }
  return spells;
}

/** The class each class or subclass feature belongs to: a spell the feature
 *  grants is cast as one of that class's. */
function castingClasses(
  character: SheetData['character'],
  features: readonly SheetFeatureContent[],
): Map<Ref, Ref> {
  const byFeature = new Map<Ref, Ref>();
  for (const feature of features) {
    const entry = character.classes.find((row) => {
      if (feature.ownerKind === 'class') return row.class === feature.owner;
      return feature.ownerKind === 'subclass' && row.subclass === feature.owner;
    });
    if (entry !== undefined) byFeature.set(feature.ref, entry.class);
  }
  return byFeature;
}

/** The spells of a Fighting Style count as those of the class it came from. */
function styleClass(character: SheetData['character'], feat: Ref): Ref | null {
  const slot = character.grantPicks.find(
    (pick) => pick.kind === 'fighting_style' && pick.feat === feat,
  );
  return slot?.class ?? null;
}

interface FeatSpell {
  feat: Ref;
  spell: Ref;
}

/** The spells the character chose for a feat (Magic Initiate). */
function pickedFeatSpells(
  character: SheetData['character'],
  heldFeats: ReadonlySet<Ref>,
): FeatSpell[] {
  const picked: FeatSpell[] = [];
  for (const pick of character.featureChoices) {
    if (!('spell' in pick.payload) || !heldFeats.has(pick.feature)) continue;
    picked.push({ feat: pick.feature, spell: pick.payload.spell });
  }
  return picked;
}

/** The spells the feats the character holds say are always prepared. */
async function readFeatGrantedSpells(
  port: DatabasePort,
  heldFeats: ReadonlySet<Ref>,
): Promise<FeatSpell[]> {
  const rows = await port.all<{
    feat_source: string | null;
    feat_slug: string;
    spell_source: string | null;
    spell_slug: string;
  }>(
    `SELECT fs.slug AS feat_source, f.slug AS feat_slug,
            ss.slug AS spell_source, s.slug AS spell_slug
       FROM feat_granted_spell fgs
       JOIN feat f ON f.id = fgs.feat_id
       LEFT JOIN source fs ON fs.id = f.source_id
       JOIN spell s ON s.id = fgs.spell_id
       LEFT JOIN source ss ON ss.id = s.source_id
      ORDER BY fs.slug, f.slug, ss.slug, s.slug`,
  );
  return rows
    .map((row) => ({
      feat: reference(row.feat_source, row.feat_slug),
      spell: reference(row.spell_source, row.spell_slug),
    }))
    .filter((row) => heldFeats.has(row.feat));
}

function spellContent(
  row: SpellRow,
  classRef: Ref | null,
  state: { prepared: boolean; inSpellbook: boolean; granted: boolean },
  rolls: SpellRolls,
): SheetSpellContent {
  return {
    ref: reference(row.owner, row.slug),
    name: row.name,
    level: row.spell_level,
    school: row.school,
    ritual: row.ritual === 1,
    concentration: row.concentration === 1,
    castingTime: row.casting_time,
    range: row.spell_range,
    duration: row.duration,
    durationRounds: row.duration_rounds,
    components: componentText(row),
    description: row.description,
    classRef,
    prepared: state.prepared,
    inSpellbook: state.inSpellbook,
    granted: state.granted,
    attack: rolls.attack,
    save: rolls.save,
    damage: rolls.damage,
    damageTypeChoices: rolls.damageTypeChoices,
    heal: rolls.heal,
    scaling: rolls.scaling,
  };
}

function componentText(row: SpellRow): string {
  const parts: string[] = [];
  if (row.verbal === 1) parts.push('V');
  if (row.somatic === 1) parts.push('S');
  if (row.material === 1) parts.push('M');
  return parts.join(', ');
}

interface TrainingRow<T> {
  ref: string;
  value: T;
}

/** The same grants the creation step writes into `ClassChoice`, read back from
 *  the tables: a class, its subclass and the owned features all contribute. */
async function readSheetTraining(
  port: DatabasePort,
  character: SheetData['character'],
  ownedFeatures: ReadonlyMap<Ref, number>,
): Promise<SheetTraining> {
  const classRefs = new Set(character.classes.map((entry) => entry.class));
  const subclassRefs = new Set(
    character.classes.flatMap((entry) => (entry.subclass === null ? [] : [entry.subclass])),
  );
  const ownsClass = (ref: string): boolean => classRefs.has(ref) || subclassRefs.has(ref);
  const ownsFeature = (ref: string): boolean => ownedFeatures.has(ref);

  const classArmour = await port.all<TrainingRow<ArmourType>>(
    `SELECT COALESCE(o.slug || '/', '') || c.slug AS ref, t.armour_type AS value
       FROM class_armour_type t
       JOIN class c ON c.id = t.class_id
       LEFT JOIN source o ON o.id = c.source_id
     UNION ALL
     SELECT COALESCE(o.slug || '/', '') || s.slug, t.armour_type
       FROM subclass_armour_type t
       JOIN subclass s ON s.id = t.subclass_id
       LEFT JOIN source o ON o.id = s.source_id`,
  );
  const featureArmour = await port.all<TrainingRow<ArmourType>>(
    `SELECT COALESCE(o.slug || '/', '') || f.slug AS ref, t.armour_type AS value
       FROM feature_armour_type t
       JOIN feature f ON f.id = t.feature_id
       LEFT JOIN source o ON o.id = f.source_id`,
  );
  const classWeapons = await port.all<TrainingRow<WeaponCategory>>(
    `SELECT COALESCE(o.slug || '/', '') || c.slug AS ref, wc.code AS value
       FROM class_weapon_category t
       JOIN class c ON c.id = t.class_id
       JOIN weapon_category wc ON wc.id = t.category_id
       LEFT JOIN source o ON o.id = c.source_id`,
  );
  const featureWeapons = await port.all<TrainingRow<WeaponCategory>>(
    `SELECT COALESCE(o.slug || '/', '') || f.slug AS ref, t.category AS value
       FROM feature_weapon_category t
       JOIN feature f ON f.id = t.feature_id
       LEFT JOIN source o ON o.id = f.source_id`,
  );
  const toolRows = await port.all<SheetTool>(
    `SELECT COALESCE(o.slug || '/', '') || t.slug AS ref, t.name, a.code AS ability
       FROM tool t
       LEFT JOIN source o ON o.id = t.source_id
       LEFT JOIN ability a ON a.id = t.ability_id`,
  );
  const languageRows = await port.all<{ ref: string; name: string }>(
    `SELECT COALESCE(o.slug || '/', '') || l.slug AS ref, l.name
       FROM language l
       LEFT JOIN source o ON o.id = l.source_id`,
  );

  const added = await readAddedClassTraining(port, character);
  const ownsInFull = (ref: string): boolean => ownsClass(ref) && !added.classes.has(ref);
  const classLimits = await readClassWeaponLimits(port);
  const ownedClassWeapons = classWeapons.filter((row) => ownsInFull(row.ref));
  const fullClassWeapons = ownedClassWeapons.filter(
    (row) => !classLimits.has(limitKey(row.ref, row.value)),
  );
  const weaponCategories = unique([
    ...collectTraining(fullClassWeapons, () => true),
    ...added.weaponCategories,
    ...collectTraining(featureWeapons, ownsFeature),
  ]);

  return {
    armourTypes: unique([
      ...collectTraining(classArmour, ownsInFull),
      ...added.armourTypes,
      ...collectTraining(featureArmour, ownsFeature),
    ]),
    weaponCategories,
    weaponLimits: limitedWeaponTraining(ownedClassWeapons, classLimits, weaponCategories),
    tools: collectTools(
      toolRows,
      character.tools.filter((entry) => entry.proficient).map((entry) => entry.tool),
    ),
    languages: collectChoices(
      languageRows,
      character.languages.map((entry) => entry.language),
    ),
  };
}

/** The classes after the first that state what multiclassing gives, and the
 *  training that gives. */
async function readAddedClassTraining(
  port: DatabasePort,
  character: SheetData['character'],
): Promise<{
  classes: ReadonlySet<string>;
  armourTypes: ArmourType[];
  weaponCategories: WeaponCategory[];
}> {
  const taken = new Set(character.classes.slice(1).map((entry) => entry.class));
  const declared = await port.all<{ ref: string }>(
    `SELECT COALESCE(o.slug || '/', '') || c.slug AS ref
       FROM class_multiclass_traits t
       JOIN class c ON c.id = t.class_id
       LEFT JOIN source o ON o.id = c.source_id`,
  );
  const classes = new Set(declared.map((row) => row.ref).filter((ref) => taken.has(ref)));
  const armour = await port.all<TrainingRow<ArmourType>>(
    `SELECT COALESCE(o.slug || '/', '') || c.slug AS ref, t.armour_type AS value
       FROM class_multiclass_armour_type t
       JOIN class c ON c.id = t.class_id
       LEFT JOIN source o ON o.id = c.source_id`,
  );
  const weapons = await port.all<TrainingRow<WeaponCategory>>(
    `SELECT COALESCE(o.slug || '/', '') || c.slug AS ref, wc.code AS value
       FROM class_multiclass_weapon_category t
       JOIN class c ON c.id = t.class_id
       JOIN weapon_category wc ON wc.id = t.category_id
       LEFT JOIN source o ON o.id = c.source_id`,
  );
  const owns = (ref: string): boolean => classes.has(ref);
  return {
    classes,
    armourTypes: collectTraining(armour, owns),
    weaponCategories: collectTraining(weapons, owns),
  };
}

function limitKey(classRef: string, category: WeaponCategory): string {
  return `${classRef}|${category}`;
}

/** A class that trains a category only for weapons with one of some properties
 *  (the Monk's Light, the Rogue's Finesse or Light), keyed by class and
 *  category. The properties are alternatives. */
async function readClassWeaponLimits(
  port: DatabasePort,
): Promise<Map<string, WeaponProperty[]>> {
  const rows = await port.all<{ ref: string; category: WeaponCategory; property: WeaponProperty }>(
    `SELECT COALESCE(o.slug || '/', '') || c.slug AS ref, wc.code AS category, wp.code AS property
       FROM class_mastery_property_requirement r
       JOIN class c ON c.id = r.class_id
       JOIN weapon_category wc ON wc.id = r.category_id
       JOIN weapon_property wp ON wp.id = r.property_id
       LEFT JOIN source o ON o.id = c.source_id
      ORDER BY ref, wc.code, wp.code`,
  );
  const limits = new Map<string, WeaponProperty[]>();
  for (const row of rows) {
    const key = limitKey(row.ref, row.category);
    limits.set(key, [...(limits.get(key) ?? []), row.property]);
  }
  return limits;
}

/** The limited categories the character holds, unless something else trains the
 *  category in full. Two limited classes pool their properties. */
function limitedWeaponTraining(
  ownedClassWeapons: readonly TrainingRow<WeaponCategory>[],
  classLimits: ReadonlyMap<string, WeaponProperty[]>,
  trainedInFull: readonly WeaponCategory[],
): SheetTraining['weaponLimits'] {
  const byCategory = new Map<WeaponCategory, WeaponProperty[]>();
  for (const row of ownedClassWeapons) {
    const properties = classLimits.get(limitKey(row.ref, row.value));
    if (properties === undefined || trainedInFull.includes(row.value)) continue;
    byCategory.set(row.value, unique([...(byCategory.get(row.value) ?? []), ...properties]));
  }
  return [...byCategory].map(([category, properties]) => ({ category, properties }));
}

function collectTraining<T>(
  rows: readonly TrainingRow<T>[],
  wanted: (ref: string) => boolean,
): T[] {
  const values: T[] = [];
  for (const row of rows) {
    if (!wanted(row.ref)) continue;
    values.push(row.value);
  }
  return unique(values);
}

function collectChoices(
  rows: readonly ContentChoice[],
  wanted: readonly Ref[],
): ContentChoice[] {
  const refs = new Set(wanted);
  const choices: ContentChoice[] = [];
  for (const row of rows) {
    if (refs.has(row.ref)) choices.push({ ref: row.ref, name: row.name });
  }
  return uniqueChoices(choices);
}

function collectTools(rows: readonly SheetTool[], wanted: readonly Ref[]): SheetTool[] {
  const refs = new Set(wanted);
  const tools = new Map<Ref, SheetTool>();
  for (const row of rows) {
    if (refs.has(row.ref)) tools.set(row.ref, { ref: row.ref, name: row.name, ability: row.ability });
  }
  return [...tools.values()];
}

function uniqueChoices(choices: readonly ContentChoice[]): ContentChoice[] {
  const seen = new Set<string>();
  const unique: ContentChoice[] = [];
  for (const choice of choices) {
    if (seen.has(choice.ref)) continue;
    seen.add(choice.ref);
    unique.push(choice);
  }
  return unique;
}

function unique<T>(values: readonly T[]): T[] {
  const result: T[] = [];
  for (const value of values) {
    if (!result.includes(value)) result.push(value);
  }
  return result;
}

async function readSpeciesSpeed(
  port: DatabasePort,
  speciesRef: string,
): Promise<number | null> {
  const rows = await port.all<{ slug: string; owner: string | null; speed: number }>(
    `SELECT s.slug, o.slug AS owner, s.speed
       FROM species s
       LEFT JOIN source o ON o.id = s.source_id
      ORDER BY o.slug, s.slug`,
  );
  const row = rows.find((candidate) => reference(candidate.owner, candidate.slug) === speciesRef);
  if (row === undefined) return null;
  return row.speed;
}

/** The character's numbers an action's dice and DC are built from. */
interface ActionNumbers {
  modifier: (ability: AbilityCode) => number;
  proficiencyBonus: number;
  /** The level of a pact slot, when the character has them. */
  pactLevel: number | null;
}

async function readActions(
  port: DatabasePort,
  character: SheetData['character'],
  ownedFeatures: ReadonlyMap<Ref, number>,
  numbers: ActionNumbers,
): Promise<ActionDetail[]> {
  const rows = await port.all<{
    id: number;
    slug: string;
    name: string;
    owner: string | null;
    activation: PackAbilityAction['activation'];
    trigger: ActionDetail['trigger'];
    once_per: ActionDetail['oncePer'];
    min_level: number | null;
    max_level: number | null;
    spend_on_success: number;
    when_down: number;
    note: string | null;
    invocation_slug: string | null;
    invocation_owner: string | null;
    while_slug: string | null;
    while_owner: string | null;
    save_ability: AbilityCode | null;
    save_dc: number | null;
    save_dc_per_use: number | null;
    feature_slug: string | null;
    feature_owner: string | null;
    spell_slug: string | null;
    spell_owner: string | null;
    item_slug: string | null;
    item_owner: string | null;
  }>(
    `SELECT a.id, a.slug, a.name, o.slug AS owner, a.activation, a.trigger,
            a.once_per, a.min_level, a.max_level, a.spend_on_success, a.when_down, a.note,
            iv.slug AS invocation_slug, ivo.slug AS invocation_owner,
            w.slug AS while_slug, wo.slug AS while_owner,
            sa.code AS save_ability, os.dc AS save_dc, os.dc_per_use AS save_dc_per_use,
            f.slug AS feature_slug, fo.slug AS feature_owner,
            s.slug AS spell_slug, so.slug AS spell_owner,
            i.slug AS item_slug, io.slug AS item_owner
       FROM ability_action a
       LEFT JOIN source o ON o.id = a.source_id
       LEFT JOIN feature f ON f.id = a.feature_id
       LEFT JOIN source fo ON fo.id = f.source_id
       LEFT JOIN spell s ON s.id = a.spell_id
       LEFT JOIN source so ON so.id = s.source_id
       LEFT JOIN item i ON i.id = a.item_id
       LEFT JOIN source io ON io.id = i.source_id
       LEFT JOIN invocation iv ON iv.id = a.invocation_id
       LEFT JOIN source ivo ON ivo.id = iv.source_id
       LEFT JOIN effect w ON w.id = a.while_effect_id
       LEFT JOIN source wo ON wo.id = w.source_id
       LEFT JOIN ability_action_own_save os ON os.action_id = a.id
       LEFT JOIN ability sa ON sa.id = os.ability_id
      ORDER BY a.slug`,
  );
  const costs = await port.all<{
    action_id: number;
    kind: ActionCost['kind'];
    resource_slug: string | null;
    resource_owner: string | null;
    slot_level: number | null;
    amount: number;
    pool: 'pact' | null;
    resource_name: string | null;
  }>(
    `SELECT c.action_id, c.kind, r.slug AS resource_slug, ro.slug AS resource_owner,
            c.slot_level, c.amount, c.pool, r.name AS resource_name
       FROM ability_action_cost c
       LEFT JOIN resource r ON r.id = c.resource_id
       LEFT JOIN source ro ON ro.id = r.source_id
      ORDER BY c.action_id, c.cost_no`,
  );
  const steps = await port.all<{
    id: number;
    action_id: number;
    step_no: number;
    kind: ActionStep['kind'];
    ability: AbilityCode | null;
    proficient: number;
    bonus: number;
    label: string | null;
    dc: number | null;
    dc_ability: AbilityCode | null;
    dice_ability: AbilityCode | null;
    target: PackHealTarget | null;
    duration_id: number | null;
    duration_kind: PackDuration['kind'] | null;
    duration_amount: number | null;
    duration_expires_on: 'turn_start' | 'turn_end' | null;
    duration_concentration: number | null;
    condition_slug: string | null;
    condition_owner: string | null;
    effect_slug: string | null;
    effect_owner: string | null;
    concentration: number;
    resource_slug: string | null;
    resource_owner: string | null;
    amount: number | null;
    amount_kind: PackStepAmountKind | null;
    amount_ability: AbilityCode | null;
    amount_class_slug: string | null;
    amount_class_owner: string | null;
    bonus_kind: PackStepAmountKind | null;
    bonus_amount: number | null;
    bonus_ability: AbilityCode | null;
    bonus_class_slug: string | null;
    bonus_class_owner: string | null;
    bonus_multiplier: number | null;
    bonus_plus_ability: AbilityCode | null;
    temporary: number;
    note: string | null;
    text: string | null;
    skill_slug: string | null;
    skill_owner: string | null;
  }>(
    `SELECT st.id, st.action_id, st.step_no, st.kind, ab.code AS ability,
            st.proficient, st.bonus, st.label, st.dc,
            dca.code AS dc_ability, dia.code AS dice_ability, st.target,
            st.duration_id,
            d.kind AS duration_kind, d.amount AS duration_amount,
            d.expires_on AS duration_expires_on,
            d.concentration AS duration_concentration,
            c.slug AS condition_slug, co.slug AS condition_owner,
            ef.slug AS effect_slug, efo.slug AS effect_owner,
            st.concentration, r.slug AS resource_slug, ro.slug AS resource_owner,
            st.amount, st.amount_kind, ama.code AS amount_ability,
            amc.slug AS amount_class_slug, amco.slug AS amount_class_owner,
            bo.kind AS bonus_kind, bo.amount AS bonus_amount,
            bao.code AS bonus_ability, bc.slug AS bonus_class_slug,
            bco.slug AS bonus_class_owner, bo.multiplier AS bonus_multiplier,
            bpa.code AS bonus_plus_ability,
            st.temporary, st.note, st.text, sk.slug AS skill_slug, sko.slug AS skill_owner
       FROM ability_action_step st
       LEFT JOIN skill sk ON sk.id = st.skill_id
       LEFT JOIN source sko ON sko.id = sk.source_id
       LEFT JOIN ability ab ON ab.id = st.ability_id
       LEFT JOIN ability ama ON ama.id = st.amount_ability_id
       LEFT JOIN class amc ON amc.id = st.amount_class_id
       LEFT JOIN source amco ON amco.id = amc.source_id
       LEFT JOIN ability_action_step_bonus bo ON bo.step_id = st.id
       LEFT JOIN ability bao ON bao.id = bo.ability_id
       LEFT JOIN ability bpa ON bpa.id = bo.plus_ability_id
       LEFT JOIN ability dca ON dca.id = st.dc_ability_id
       LEFT JOIN ability dia ON dia.id = st.dice_ability_id
       LEFT JOIN class bc ON bc.id = bo.class_id
       LEFT JOIN source bco ON bco.id = bc.source_id
       LEFT JOIN duration d ON d.id = st.duration_id
       LEFT JOIN condition c ON c.id = st.condition_id
       LEFT JOIN source co ON co.id = c.source_id
       LEFT JOIN effect ef ON ef.id = st.effect_id
       LEFT JOIN source efo ON efo.id = ef.source_id
       LEFT JOIN resource r ON r.id = st.resource_id
       LEFT JOIN source ro ON ro.id = r.source_id
      ORDER BY st.action_id, st.step_no`,
  );
  const durationAmounts = await port.all<{
    duration_id: number;
    owner_level: number;
    amount: number;
  }>(
    `SELECT duration_id, owner_level, amount
       FROM duration_amount_by_level
      ORDER BY owner_level`,
  );

  const stepDice = await port.all<{ step_id: number; owner_level: number; dice: string }>(
    `SELECT step_id, owner_level, dice
       FROM ability_action_step_dice
      ORDER BY step_id, owner_level`,
  );
  const damage = await port.all<{
    step_id: number;
    dice: string;
    damage_type: string;
  }>(
    `SELECT dd.step_id, dd.dice, dt.slug AS damage_type
       FROM ability_action_step_damage dd
       JOIN damage_type dt ON dt.id = dd.damage_type_id
      ORDER BY dd.step_id, dd.damage_no`,
  );
  const damageChoices = await port.all<{ step_id: number; damage_type: string }>(
    `SELECT c.step_id, dt.slug AS damage_type
       FROM ability_action_step_damage_choice c
       JOIN damage_type dt ON dt.id = c.damage_type_id
      ORDER BY c.step_id, c.choice_no`,
  );
  const slotRestores = await port.all<{
    action_id: number;
    pool: 'spellcasting' | 'pact';
    budget_kind: 'half_level' | 'half_max' | 'all';
    budget_rounding: 'down' | 'up';
    max_slot_level: number | null;
    class_slug: string | null;
    class_owner: string | null;
  }>(
    `SELECT s.action_id, s.pool, s.budget_kind, s.budget_rounding, s.max_slot_level,
            c.slug AS class_slug, co.slug AS class_owner
       FROM ability_action_slot_restore s
       LEFT JOIN class c ON c.id = s.budget_class_id
       LEFT JOIN source co ON co.id = c.source_id`,
  );
  const mitigations = await port.all<{
    action_id: number;
    trigger: SheetActionMitigation['trigger'];
    operation: SheetActionMitigation['operation'];
    dice: string | null;
    ability: AbilityCode | null;
    class_slug: string | null;
    class_owner: string | null;
    multiplier: number;
  }>(
    `SELECT m.action_id, m.trigger, m.operation, m.dice, a.code AS ability,
            c.slug AS class_slug, co.slug AS class_owner, m.multiplier
       FROM ability_action_mitigation m
       LEFT JOIN ability a ON a.id = m.ability_id
       LEFT JOIN class c ON c.id = m.class_id
       LEFT JOIN source co ON co.id = c.source_id`,
  );
  const rerolls = await port.all<{
    action_id: number;
    trigger: SheetActionReroll['trigger'];
    bonus_kind: SheetActionReroll['bonusKind'];
    amount: number | null;
    ability: AbilityCode | null;
    class_slug: string | null;
    class_owner: string | null;
  }>(
    `SELECT r.action_id, r.trigger, r.bonus_kind, r.amount, a.code AS ability,
            c.slug AS class_slug, co.slug AS class_owner
       FROM ability_action_reroll r
       LEFT JOIN ability a ON a.id = r.ability_id
       LEFT JOIN class c ON c.id = r.class_id
       LEFT JOIN source co ON co.id = c.source_id`,
  );

  return rows
    .filter((row) => {
      const ownerKind = actionOwner(row);
      if (ownerKind.kind === 'feature') {
        const level = ownedFeatures.get(ownerKind.owner);
        if (level === undefined || level < (row.min_level ?? 0)) return false;
        if (level > (row.max_level ?? level)) return false;
        if (row.invocation_slug === null) return true;
        return character.invocations.includes(
          reference(row.invocation_owner, row.invocation_slug),
        );
      }
      if (ownerKind.kind === 'spell') {
        return (
          character.spells.some((entry) => entry.spell === ownerKind.owner) ||
          character.cantrips.some((entry) => entry.spell === ownerKind.owner) ||
          character.grantedSpells.some((entry) => entry.spell === ownerKind.owner)
        );
      }
      return character.items.some((entry) => entry.item === ownerKind.owner);
    })
    .map((row) => {
      const ownerKind = actionOwner(row);
      const totalLevel = character.classes.reduce((total, entry) => total + entry.level, 0);
      const ownerLevel =
        ownerKind.kind === 'feature' ? ownedFeatures.get(ownerKind.owner) ?? totalLevel : totalLevel;
      const diceFor = (step: { id: number; text: string | null; dice_ability: AbilityCode | null }) => {
        const scaled = atLevel(
          stepDice.filter((entry) => entry.step_id === step.id),
          ownerLevel,
        );
        const dice = scaled?.dice ?? step.text;
        if (dice === null || step.dice_ability === null) return dice;
        return dice.replace(/^\d*/, `${Math.max(1, numbers.modifier(step.dice_ability))}`);
      };
      return {
        ref: reference(row.owner, row.slug),
        key: row.slug,
        name: text(row.name),
        source: 'content',
        group: OWNER_GROUPS[ownerKind.kind],
        activation: row.activation,
        trigger: row.trigger,
        oncePer: row.once_per,
        ...(row.while_slug === null
          ? {}
          : { whileActive: reference(row.while_owner, row.while_slug) }),
        ...(row.when_down === 1 ? { whenDown: true } : {}),
        ...(row.spend_on_success === 1 ? { spendOnSuccess: true } : {}),
        ...ownSaveOf(row),
        slotRestore: (() => {
          const restore = slotRestores.find((entry) => entry.action_id === row.id);
          if (restore === undefined) return null;
          return {
            pool: restore.pool,
            budgetKind: restore.budget_kind,
            classRef:
              restore.class_slug === null
                ? null
                : reference(restore.class_owner, restore.class_slug),
            rounding: restore.budget_rounding,
            maxSlotLevel: restore.max_slot_level,
          };
        })(),
        mitigation: (() => {
          const reduction = mitigations.find((entry) => entry.action_id === row.id);
          if (reduction === undefined) return null;
          return {
            trigger: reduction.trigger,
            operation: reduction.operation,
            dice: reduction.dice,
            ability: reduction.ability,
            classRef:
              reduction.class_slug === null
                ? null
                : reference(reduction.class_owner, reduction.class_slug),
            multiplier: reduction.multiplier,
          };
        })(),
        reroll: (() => {
          const reroll = rerolls.find((entry) => entry.action_id === row.id);
          if (reroll === undefined) return null;
          return {
            trigger: reroll.trigger,
            bonusKind: reroll.bonus_kind,
            amount: reroll.amount,
            ability: reroll.ability,
            classRef:
              reroll.class_slug === null
                ? null
                : reference(reroll.class_owner, reroll.class_slug),
          };
        })(),
        note: row.note === null ? null : text(row.note),
        ownerKind: ownerKind.kind,
        owner: ownerKind.owner,
        costs: costs
          .filter((cost) => cost.action_id === row.id)
          .map((cost) => ({
            kind: cost.kind,
            label: costLabel(cost, numbers.pactLevel),
            resource:
              cost.resource_slug === null
                ? null
                : reference(cost.resource_owner, cost.resource_slug),
            level: cost.pool === 'pact' ? numbers.pactLevel : cost.slot_level,
            amount: cost.amount,
            pool: cost.pool,
          })),
        steps: steps
          .filter((step) => step.action_id === row.id)
          .map((step) => ({
            kind: step.kind,
            label: stepLabel(step),
            ability: step.ability,
            proficiency: step.proficient === 1 ? 'weapon' : 'none',
            bonus: step.bonus,
            damageBonus: 0,
            dc: stepDc(step, numbers),
            damage: stepDamageRows(
              step.kind,
              diceFor(step),
              damage.filter((entry) => entry.step_id === step.id),
            ),
            dice: stepDiceText(step.kind, diceFor(step), step.text),
            note: step.note,
            duration:
              step.duration_kind === null
                ? null
                : {
                    kind: step.duration_kind,
                    amount: (() => {
                      const scaled = durationAmounts
                        .filter(
                          (entry) =>
                            entry.duration_id === step.duration_id && entry.owner_level <= ownerLevel,
                        )
                        .sort((left, right) => right.owner_level - left.owner_level)[0];
                      return scaled?.amount ?? step.duration_amount ?? undefined;
                    })(),
                    expiresOn: step.duration_expires_on ?? 'turn_end',
                    concentration: step.duration_concentration === 1,
                  },
            condition:
              step.condition_slug === null
                ? null
                : reference(step.condition_owner, step.condition_slug),
            effect:
              step.effect_slug === null
                ? null
                : reference(step.effect_owner, step.effect_slug),
            concentration: step.concentration === 1,
            resource:
              step.resource_slug === null
                ? null
                : reference(step.resource_owner, step.resource_slug),
            amount: step.amount,
            skill:
              step.skill_slug === null ? null : reference(step.skill_owner, step.skill_slug),
            amountKind: step.amount_kind,
            amountAbility: step.amount_ability,
            amountClass:
              step.amount_class_slug === null
                ? null
                : reference(step.amount_class_owner, step.amount_class_slug),
            valueBonus: stepValueBonus(step),
            ...(step.temporary === 1 ? { temporary: true } : {}),
            ...(step.kind === 'heal'
              ? { healsSelf: step.target !== 'other', askOnSelf: step.target === null }
              : {}),
            ...damageChoice(damageChoices.filter((entry) => entry.step_id === step.id)),
          })),
      };
    });
}

/** The DC as written, or 8 plus the ability's modifier and proficiency. */
function stepDc(
  step: { dc: number | null; dc_ability: AbilityCode | null },
  numbers: ActionNumbers,
): number | null {
  if (step.dc !== null || step.dc_ability === null) return step.dc;
  return 8 + numbers.modifier(step.dc_ability) + numbers.proficiencyBonus;
}

/** A damage step's one row takes the dice of the owner's level; without a type
 *  it deals the type of the weapon that hit. */
function stepDamageRows(
  kind: ActionStep['kind'],
  dice: string | null,
  rows: readonly { dice: string; damage_type: string }[],
): ActionStep['damage'] {
  if (kind !== 'damage') {
    return rows.map((entry) => ({ dice: entry.dice, type: entry.damage_type }));
  }
  return [{ dice: dice ?? '', type: rows[0]?.damage_type ?? WEAPON_DAMAGE }];
}

function damageChoice(rows: readonly { damage_type: string }[]): Pick<ActionStep, 'damageTypes'> {
  if (rows.length === 0) return {};
  return { damageTypes: rows.map((entry) => entry.damage_type) };
}

/** A step with no words of its own goes by its action's name. */
function stepLabel(step: { label: string | null; text: string | null }): DisplayText {
  const words = step.label ?? step.text;
  if (words === null) return [];
  return text(words);
}

/** A note's words are its text, so it has dice only when a row gives them. */
function stepDiceText(
  kind: ActionStep['kind'],
  dice: string | null,
  words: string | null,
): string | null {
  if (kind === 'damage' || kind === 'heal') return dice;
  if (kind === 'note' && dice !== words) return dice;
  return null;
}

function ownSaveOf(row: {
  save_ability: AbilityCode | null;
  save_dc: number | null;
  save_dc_per_use: number | null;
}): { ownSave?: PackOwnSave } {
  if (row.save_ability === null || row.save_dc === null) return {};
  return {
    ownSave: {
      ability: row.save_ability,
      dc: row.save_dc,
      dcPerUse: row.save_dc_per_use ?? 0,
    },
  };
}

function actionOwner(row: {
  feature_slug: string | null;
  feature_owner: string | null;
  spell_slug: string | null;
  spell_owner: string | null;
  item_slug: string | null;
  item_owner: string | null;
}): { kind: ActionDetail['ownerKind']; owner: Ref } {
  if (row.feature_slug !== null && row.feature_owner !== undefined) {
    return { kind: 'feature', owner: reference(row.feature_owner, row.feature_slug) };
  }
  if (row.spell_slug !== null) {
    return { kind: 'spell', owner: reference(row.spell_owner, row.spell_slug) };
  }
  return { kind: 'item', owner: reference(row.item_owner, row.item_slug ?? '') };
}

function costLabel(
  cost: {
    kind: ActionCost['kind'];
    resource_name: string | null;
    slot_level: number | null;
    amount: number;
    pool: 'pact' | null;
  },
  pactLevel: number | null,
): DisplayText {
  if (cost.kind === 'resource') {
    return message('action.cost.resource', {
      amount: cost.amount,
      name: cost.resource_name ?? 'resource',
    });
  }
  if (cost.pool === 'pact') {
    return message('action.spell.pactSlot', { level: pactLevel ?? '?' });
  }
  if (cost.kind === 'spell_slot') {
    return message('action.cost.slot', { level: cost.slot_level ?? '?' });
  }
  return message('action.cost.uses', { amount: cost.amount });
}

async function readActionUses(
  port: DatabasePort,
  characterId: number,
): Promise<CharacterActionUse[]> {
  const rows = await port.all<{
    action_slug: string;
    action_owner: string | null;
    short_rest_generation: number;
    long_rest_generation: number;
  }>(
    `SELECT a.slug AS action_slug, o.slug AS action_owner,
            u.short_rest_generation, u.long_rest_generation
       FROM character_action_use u
       JOIN ability_action a ON a.id = u.action_id
       LEFT JOIN source o ON o.id = a.source_id
      WHERE u.character_id = ?
      ORDER BY a.slug`,
    [characterId],
  );
  return rows.map((row) => ({
    action: reference(row.action_owner, row.action_slug),
    shortRestGeneration: row.short_rest_generation,
    longRestGeneration: row.long_rest_generation,
  }));
}

async function readActiveEffects(
  port: DatabasePort,
  characterId: number,
): Promise<ActiveEffect[]> {
  const rows = await port.all<ActiveEffectRow>(
    `SELECT e.id,
            sp.slug AS spell_slug, so.slug AS spell_owner, sp.name AS spell_name,
            f.slug AS feature_slug, fo.slug AS feature_owner, f.name AS feature_name,
            i.slug AS item_slug, io.slug AS item_owner, i.name AS item_name,
            ef.slug AS effect_slug, efo.slug AS effect_owner,
            e.name, e.duration_kind, e.duration_amount, e.remaining,
            e.expires_on, e.concentration, e.note, e.started_round
       FROM character_active_effect e
       LEFT JOIN spell sp ON sp.id = e.spell_id
       LEFT JOIN source so ON so.id = sp.source_id
       LEFT JOIN feature f ON f.id = e.feature_id
       LEFT JOIN source fo ON fo.id = f.source_id
       LEFT JOIN item i ON i.id = e.item_id
       LEFT JOIN source io ON io.id = i.source_id
       LEFT JOIN effect ef ON ef.id = e.effect_id
       LEFT JOIN source efo ON efo.id = ef.source_id
      WHERE e.character_id = ?
      ORDER BY e.id`,
    [characterId],
  );
  return rows.map(effectFromRow);
}

interface ActiveEffectRow {
  id: number;
  spell_slug: string | null;
  spell_owner: string | null;
  spell_name: string | null;
  feature_slug: string | null;
  feature_owner: string | null;
  feature_name: string | null;
  item_slug: string | null;
  item_owner: string | null;
  item_name: string | null;
  effect_slug: string | null;
  effect_owner: string | null;
  name: string;
  duration_kind: PackDuration['kind'];
  duration_amount: number | null;
  remaining: number | null;
  expires_on: 'turn_start' | 'turn_end';
  concentration: number;
  note: string | null;
  started_round: number;
}

/** The content row is the name: a pack rewritten in another language renames
 *  the spell, and the effect the player already started follows it. A manual
 *  effect points at nothing and keeps the text it was given. */
function effectName(row: ActiveEffectRow): string {
  return row.spell_name ?? row.feature_name ?? row.item_name ?? row.name;
}

function effectFromRow(row: ActiveEffectRow): ActiveEffect {
  return {
    id: row.id,
    spell:
      row.spell_slug === null ? null : reference(row.spell_owner, row.spell_slug),
    feature:
      row.feature_slug === null ? null : reference(row.feature_owner, row.feature_slug),
    item: row.item_slug === null ? null : reference(row.item_owner, row.item_slug),
    effect:
      row.effect_slug === null ? null : reference(row.effect_owner, row.effect_slug),
    name: effectName(row),
    durationKind: row.duration_kind,
    durationAmount: row.duration_amount,
    remaining: row.remaining,
    expiresOn: row.expires_on,
    concentration: row.concentration === 1,
    note: row.note,
    startedRound: row.started_round,
  };
}

async function readConcentration(
  port: DatabasePort,
  characterId: number,
): Promise<ConcentrationState | null> {
  const row = await port.get<{
    spell_slug: string | null;
    spell_owner: string | null;
    spell_name: string | null;
    feature_slug: string | null;
    feature_owner: string | null;
    feature_name: string | null;
    item_slug: string | null;
    item_owner: string | null;
    item_name: string | null;
    name: string;
    started_round: number;
    duration_kind: PackDuration['kind'];
    remaining: number | null;
    note: string | null;
  }>(
    `SELECT sp.slug AS spell_slug, so.slug AS spell_owner, sp.name AS spell_name,
            f.slug AS feature_slug, fo.slug AS feature_owner, f.name AS feature_name,
            i.slug AS item_slug, io.slug AS item_owner, i.name AS item_name,
            c.name, c.started_round, c.duration_kind, c.remaining, c.note
       FROM character_concentration c
       LEFT JOIN spell sp ON sp.id = c.spell_id
       LEFT JOIN source so ON so.id = sp.source_id
       LEFT JOIN feature f ON f.id = c.feature_id
       LEFT JOIN source fo ON fo.id = f.source_id
       LEFT JOIN item i ON i.id = c.item_id
       LEFT JOIN source io ON io.id = i.source_id
      WHERE c.character_id = ?`,
    [characterId],
  );
  if (row === undefined) return null;
  return {
    spell: row.spell_slug === null ? null : reference(row.spell_owner, row.spell_slug),
    feature:
      row.feature_slug === null ? null : reference(row.feature_owner, row.feature_slug),
    item: row.item_slug === null ? null : reference(row.item_owner, row.item_slug),
    name: row.spell_name ?? row.feature_name ?? row.item_name ?? row.name,
    startedRound: row.started_round,
    durationKind: row.duration_kind,
    remaining: row.remaining,
    note: row.note,
  };
}

async function readCombat(port: DatabasePort, characterId: number): Promise<CombatState> {
  const row = await port.get<{
    round: number;
    turn: number;
    active: number;
    death_save_successes: number;
    death_save_failures: number;
  }>(
    `SELECT round, turn, active, death_save_successes, death_save_failures
       FROM character_combat_state WHERE character_id = ?`,
    [characterId],
  );
  if (row === undefined) {
    return {
      round: 0,
      turn: 0,
      active: false,
      deathSaveSuccesses: 0,
      deathSaveFailures: 0,
    };
  }
  return {
    round: row.round,
    turn: row.turn,
    active: row.active === 1,
    deathSaveSuccesses: row.death_save_successes,
    deathSaveFailures: row.death_save_failures,
  };
}

async function readRollLog(
  port: DatabasePort,
  characterId: number,
): Promise<CharacterRollLogEntry[]> {
  // Expired rows are only hidden here, so opening a sheet writes nothing. The
  // next save removes them.
  const cutoff = new Date(Date.now() - ROLL_LOG_TTL_MS).toISOString();
  const rows = await port.all<{
    id: number;
    createdAt: string;
    label: string;
    message_key: string | null;
    values_json: string | null;
    kind: CharacterRollLogEntry['kind'];
    formula: string | null;
    total: number | null;
    detail: string | null;
    detail_key: string | null;
    seed: string | null;
    sourceName: string | null;
  }>(
    `SELECT id, created_at AS createdAt, label, message_key, values_json, kind,
            formula, total, detail, detail_key, seed,
            source_name AS sourceName
       FROM character_roll_log
      WHERE character_id = ? AND julianday(created_at) >= julianday(?)
      ORDER BY id`,
    [characterId, cutoff],
  );
  return rows.map((row) => ({
    id: row.id,
    createdAt: row.createdAt,
    label: row.label,
    messageKey: row.message_key,
    values: storedValues(row.values_json),
    kind: row.kind,
    formula: row.formula,
    total: row.total,
    detail: row.detail,
    detailKey: row.detail_key,
    seed: row.seed,
    sourceName: row.sourceName,
  }));
}

/** `values_json` is CHECK-guarded on write, but a hand-edited or older
 *  database must still open: anything that is not an object of scalars
 *  degrades to null and the row falls back to its label. */
function storedValues(json: string | null): Record<string, string | number> | null {
  if (json === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const values: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (typeof value === 'string' || typeof value === 'number') values[key] = value;
  }
  return values;
}

/** Writes the mutable sheet state in one transaction. The combat clock and log
 *  are session state: they are stored, not exported. */
export async function saveCombatState(
  port: DatabasePort,
  uuid: string,
  state: SheetCombatSave,
): Promise<void> {
  const characterId = await findCharacterId(port, uuid);
  if (characterId === undefined) throw new Error(`no character with uuid "${uuid}" is stored`);

  await port.exec('BEGIN');
  try {
    await port.run(
      `UPDATE player_character
          SET hp_max = ?, hp_current = ?, hp_temp = ?, hp_max_bonus = ?,
              hit_dice_spent_d6 = ?, hit_dice_spent_d8 = ?,
              hit_dice_spent_d10 = ?, hit_dice_spent_d12 = ?, inspiration = ?,
              short_rest_count = ?, long_rest_count = ?, gold_cp = ?,
              coin_pp = ?, coin_gp = ?, coin_ep = ?, coin_sp = ?, coin_cp = ?,
              experience_points = ?,
              updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
        WHERE id = ?`,
      [
        state.hp.max,
        state.hp.current,
        state.hp.temp,
        state.hp.maxBonus ?? 0,
        state.hp.hitDiceSpent?.[6] ?? 0,
        state.hp.hitDiceSpent?.[8] ?? 0,
        state.hp.hitDiceSpent?.[10] ?? 0,
        state.hp.hitDiceSpent?.[12] ?? 0,
        state.inspiration ? 1 : 0,
        state.rests.short,
        state.rests.long,
        state.goldCp,
        ...COIN_KINDS.map((kind) => state.coins?.[kind] ?? 0),
        state.experiencePoints,
        characterId,
      ],
    );

    await port.run('DELETE FROM character_item WHERE character_id = ?', [characterId]);
    for (const item of state.items) {
      const itemId = await resolveRef(port, 'item', item.item);
      if (itemId === undefined) continue;
      await port.run(
        `INSERT INTO character_item
           (character_id, item_id, quantity, is_equipped, is_attuned, is_pact)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          characterId,
          itemId,
          Math.max(0, item.quantity),
          item.equipped ? 1 : 0,
          item.attuned ? 1 : 0,
          item.pact ? 1 : 0,
        ],
      );
    }

    await port.run('DELETE FROM character_resource WHERE character_id = ?', [characterId]);
    for (const resource of state.resources) {
      const resourceId = await resolveRef(port, 'resource', resource.resource);
      if (resourceId === undefined) continue;
      await port.run(
        `INSERT INTO character_resource
           (character_id, resource_id, spent, max_override, short_rest_generation,
            long_rest_generation, rests_left)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          characterId,
          resourceId,
          resource.spent,
          resource.maxOverride,
          resource.shortRestGeneration,
          resource.longRestGeneration,
          resource.restsLeft ?? null,
        ],
      );
    }

    await port.run('DELETE FROM character_active_effect WHERE character_id = ?', [characterId]);
    for (const effect of state.activeEffects) {
      await port.run(
        `INSERT INTO character_active_effect
           (character_id, spell_id, feature_id, item_id, effect_id, name, duration_kind,
            duration_amount, remaining, expires_on, concentration, note, started_round)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          characterId,
          await optionalRef(port, 'spell', effect.spell),
          await optionalRef(port, 'feature', effect.feature),
          await optionalRef(port, 'item', effect.item),
          await optionalRef(port, 'effect', effect.effect),
          effect.name,
          effect.durationKind,
          effect.durationAmount,
          effect.remaining,
          effect.expiresOn,
          effect.concentration ? 1 : 0,
          effect.note,
          effect.startedRound,
        ],
      );
    }

    await port.run('DELETE FROM character_concentration WHERE character_id = ?', [characterId]);
    if (state.concentration !== null) {
      const c = state.concentration;
      await port.run(
        `INSERT INTO character_concentration
           (character_id, spell_id, feature_id, item_id, name, started_round,
            duration_kind, remaining, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          characterId,
          await optionalRef(port, 'spell', c.spell),
          await optionalRef(port, 'feature', c.feature),
          await optionalRef(port, 'item', c.item),
          c.name,
          c.startedRound,
          c.durationKind,
          c.remaining,
          c.note,
        ],
      );
    }

    await port.run(
      `INSERT INTO character_combat_state
         (character_id, round, turn, active, death_save_successes, death_save_failures, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
       ON CONFLICT (character_id) DO UPDATE SET
         round = excluded.round,
         turn = excluded.turn,
         active = excluded.active,
         death_save_successes = excluded.death_save_successes,
         death_save_failures = excluded.death_save_failures,
         updated_at = excluded.updated_at`,
      [
        characterId,
        state.combat.round,
        state.combat.turn,
        state.combat.active ? 1 : 0,
        state.combat.deathSaveSuccesses,
        state.combat.deathSaveFailures,
      ],
    );

    await writeConditions(port, characterId, state.conditions);
    await writeUses(port, characterId, state.uses);
    await writeActionUses(port, characterId, state.actionUses);
    await writeSpellSlots(port, characterId, state.spellSlots);
    await writeRollLog(port, characterId, state.rollLog);

    await port.run(
      `UPDATE character_rule_preference
          SET armour_class_override = ?, speed_override = ?,
              shortcut_first = ?, shortcut_second = ?
        WHERE character_id = ?`,
      [
        state.armourClassOverride,
        state.speedOverride,
        state.shortcuts?.[0] ?? null,
        state.shortcuts?.[1] ?? null,
        characterId,
      ],
    );
    await writeRollPreferences(port, characterId, state.rollPreferences);

    await port.exec('COMMIT');
  } catch (error) {
    await port.exec('ROLLBACK');
    throw error;
  }
}

async function resolveRef(port: DatabasePort, table: string, ref: Ref): Promise<number | undefined> {
  const slash = ref.indexOf('/');
  if (slash === -1) {
    const row = await port.get<{ id: number }>(
      `SELECT id FROM "${table}" WHERE source_id IS NULL AND slug = ?`,
      [ref],
    );
    return row?.id;
  }
  const source = ref.slice(0, slash);
  const key = ref.slice(slash + 1);
  const row = await port.get<{ id: number }>(
    `SELECT t.id FROM "${table}" t JOIN source s ON s.id = t.source_id
      WHERE s.slug = ? AND t.slug = ?`,
    [source, key],
  );
  return row?.id;
}

async function optionalRef(
  port: DatabasePort,
  table: string,
  ref: Ref | null,
): Promise<number | null> {
  if (ref === null) return null;
  return (await resolveRef(port, table, ref)) ?? null;
}

async function writeConditions(
  port: DatabasePort,
  characterId: number,
  conditions: readonly CharacterCondition[],
): Promise<void> {
  await port.run('DELETE FROM character_condition WHERE character_id = ?', [characterId]);
  for (const condition of conditions) {
    const conditionId = await resolveRef(port, 'condition', condition.condition);
    if (conditionId === undefined) continue;
    await port.run(
      `INSERT INTO character_condition (character_id, condition_id, remaining_rounds, severity)
       VALUES (?, ?, ?, ?)`,
      [characterId, conditionId, condition.remainingRounds, condition.severity],
    );
  }
}

async function writeUses(
  port: DatabasePort,
  characterId: number,
  uses: readonly CharacterEffectUses[],
): Promise<void> {
  await port.run('DELETE FROM character_effect_uses WHERE character_id = ?', [characterId]);
  for (const use of uses) {
    const effectId = await resolveRef(port, 'effect', use.effect);
    if (effectId === undefined) continue;
    await port.run(
      `INSERT INTO character_effect_uses
         (character_id, effect_id, uses_spent, short_rest_generation, long_rest_generation)
       VALUES (?, ?, ?, ?, ?)`,
      [
        characterId,
        effectId,
        use.usesSpent,
        use.shortRestGeneration,
        use.longRestGeneration,
      ],
    );
  }
}

async function writeActionUses(
  port: DatabasePort,
  characterId: number,
  uses: readonly CharacterActionUse[],
): Promise<void> {
  await port.run('DELETE FROM character_action_use WHERE character_id = ?', [characterId]);
  for (const use of uses) {
    const actionId = await resolveRef(port, 'ability_action', use.action);
    if (actionId === undefined) continue;
    await port.run(
      `INSERT INTO character_action_use
         (character_id, action_id, short_rest_generation, long_rest_generation)
       VALUES (?, ?, ?, ?)`,
      [characterId, actionId, use.shortRestGeneration, use.longRestGeneration],
    );
  }
}

async function writeSpellSlots(
  port: DatabasePort,
  characterId: number,
  slots: readonly CharacterSpellSlotSpend[],
): Promise<void> {
  await port.run('DELETE FROM character_spell_slot_spends WHERE character_id = ?', [characterId]);
  for (const slot of slots) {
    await port.run(
      `INSERT INTO character_spell_slot_spends
         (character_id, pool, slot_level, spent, short_rest_generation, long_rest_generation)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        characterId,
        slot.pool,
        slot.slotLevel,
        slot.spent,
        slot.shortRestGeneration,
        slot.longRestGeneration,
      ],
    );
  }
}

async function writeRollLog(
  port: DatabasePort,
  characterId: number,
  entries: readonly CharacterRollLogEntry[],
): Promise<void> {
  // The saved list is authoritative: a cleared log deletes its rows, and an
  // expired row is not written back. Keeping `created_at` on replace is what
  // lets the five-hour window close while the sheet is still saving.
  const fresh = entries.filter((entry) => rollLogIsFresh(entry));
  const ids = fresh.flatMap((entry) => (entry.id === 0 ? [] : [entry.id]));
  if (ids.length === 0) {
    await port.run('DELETE FROM character_roll_log WHERE character_id = ?', [characterId]);
  } else {
    const placeholders = ids.map(() => '?').join(', ');
    await port.run(
      `DELETE FROM character_roll_log
        WHERE character_id = ? AND id NOT IN (${placeholders})`,
      [characterId, ...ids],
    );
  }

  for (const entry of fresh) {
    await port.run(
      `INSERT OR REPLACE INTO character_roll_log
         (id, character_id, created_at, label, message_key, values_json, kind,
          formula, total, detail, detail_key, seed, source_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        entry.id === 0 ? null : entry.id,
        characterId,
        entry.createdAt === '' ? new Date().toISOString() : entry.createdAt,
        entry.label,
        entry.messageKey,
        entry.values === null ? null : JSON.stringify(entry.values),
        entry.kind,
        entry.formula,
        entry.total,
        entry.detail,
        entry.detailKey,
        entry.seed,
        entry.sourceName,
      ],
    );
  }
}
