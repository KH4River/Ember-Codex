import { message, text, type DisplayText } from '../../i18n/messages';
import type { DatabasePort } from '../DatabasePort';
import type {
  ActionCost,
  ActionDetail,
  ActionStep,
  ActiveEffect,
  CharacterResource,
  CombatState,
  ConcentrationState,
  ResourceDetail,
  SheetClassContent,
  SheetCombatSave,
  SheetConditionInfo,
  SheetData,
  SheetEffect,
  SheetFeatureContent,
  SheetItemContent,
  SheetResource,
  SheetSkillContent,
  SheetSlotMax,
  SheetSpellContent,
  SheetTraining,
  SheetUseDetail,
  SheetWeaponContent,
} from '../../models/Sheet';
import type { PackAbilityAction, PackResourceRecovery, PackResourceTerm } from '../../models/Sheet';
import type { ArmourChoice, CharacterRollLogEntry, CharacterCondition, CharacterEffectUses, CharacterSpellSlotSpend, ContentChoice } from '../../models/Character';
import type { AbilityCode, ArmourType, CastingProgression, MasteryProperty, PackDuration, Ref, WeaponCategory, WeaponProperty } from '../../models/ContentPack';
import { loadCharacter, findCharacterId } from './characters';
import { deriveActions } from '../../characters/actions';
import type { ClassAttackCount } from '../../characters/actions';
import { proficiencyBonusFor } from '../../characters/derive';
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
  const items = await readSheetItems(port, character);
  const spells = await readSheetSpells(port, character);
  const classes = await readSheetClasses(port, character);
  const training = await readSheetTraining(port, character, owned.levels);
  const effects = await readSheetEffects(port, id, character, owned.levels);
  const level = character.classes.reduce((sum, entry) => sum + entry.level, 0);
  const resources = await readResources(port, id, character, owned.levels);
  const derived = deriveActions({
    character,
    items,
    spells,
    classes,
    training,
    attackCounts: await readClassAttackCounts(port, character),
    proficiencyBonus: proficiencyBonusFor(level),
    effects,
    resources,
    features: owned.contents,
  });

  return {
    character,
    resources,
    actions: [...(await readActions(port, character, owned.levels)), ...derived],
    activeEffects: await readActiveEffects(port, id),
    concentration: await readConcentration(port, id),
    combat: await readCombat(port, id),
    conditions: character.conditions,
    conditionContent: await readSheetConditions(port),
    uses: character.effects,
    spellSlots: character.spellSlotSpends,
    rollLog: await readRollLog(port, id),
    skills: await readSheetSkills(port),
    classes,
    items,
    spells,
    features: owned.contents,
    effects,
    training,
    speed: await readSpeciesSpeed(port, character.species),
    useDetails: await readUseDetails(port, character),
    spellSlotMax: await readSpellSlotMax(port, character),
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
    `SELECT f.slug, f.name, f.description, fo.slug AS owner, f.level,
            c.slug AS class_slug, co.slug AS class_owner, c.name AS class_name,
            sc.slug AS subclass_slug, sco.slug AS subclass_owner, sc.name AS subclass_name,
            sp.slug AS species_slug, spo.slug AS species_owner, sp.name AS species_name,
            v.slug AS variant_slug, vo.slug AS variant_owner, v.name AS variant_name,
            b.slug AS background_slug, bo.slug AS background_owner, b.name AS background_name,
            EXISTS (
              SELECT 1 FROM feature_choice_option o
               WHERE o.option_feature_id = f.id
            ) AS option_child
       FROM feature f
       LEFT JOIN source fo ON fo.id = f.source_id
       LEFT JOIN class c ON c.id = f.class_id
       LEFT JOIN source co ON co.id = c.source_id
       LEFT JOIN subclass sc ON sc.id = f.subclass_id
       LEFT JOIN source sco ON sco.id = sc.source_id
       LEFT JOIN species sp ON sp.id = f.species_id
       LEFT JOIN source spo ON spo.id = sp.source_id
       LEFT JOIN species_variant v ON v.id = f.variant_id
       LEFT JOIN source vo ON vo.id = v.source_id
       LEFT JOIN background b ON b.id = f.background_id
       LEFT JOIN source bo ON bo.id = b.source_id`,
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
  for (const row of rows) {
    const ref = reference(row.owner, row.slug);
    if (row.option_child === 1 && !picked.has(ref)) continue;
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
    });
  }
  return owned;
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

/** Every path a character can own an effect through. An unequipped item and an
 *  invocation the character did not pick never reach this list. */
async function readSheetEffects(
  port: DatabasePort,
  characterId: number,
  character: SheetData['character'],
  ownedFeatures: ReadonlyMap<Ref, number>,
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
  if (chosen.size === 0) return [];

  const rows = await port.all<{
    id: number;
    slug: string;
    name: string;
    owner: string | null;
  }>(
    `SELECT e.id, e.slug, e.name, o.slug AS owner
       FROM effect e
       LEFT JOIN source o ON o.id = e.source_id
      ORDER BY o.slug, e.slug`,
  );
  const speeds = await port.all<{ effect_id: number; speed_delta: number }>(
    'SELECT effect_id, speed_delta FROM effect_speed',
  );
  const darkvision = await port.all<{ effect_id: number; range_feet: number }>(
    'SELECT effect_id, range_feet FROM effect_darkvision',
  );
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
    effect_id: number;
    scope: SheetEffect['rollModifiers'][number]['scope'];
    ability: AbilityCode | null;
    kind: SheetEffect['rollModifiers'][number]['kind'];
    amount: number;
    dice: string | null;
    damage_type: string | null;
    trigger_text: string | null;
  }>(
    `SELECT m.effect_id, s.code AS scope, a.code AS ability, m.kind, m.amount,
            m.dice, dt.slug AS damage_type, m.trigger_text
       FROM effect_roll_modifier m
       JOIN roll_scope s ON s.id = m.scope_id
       LEFT JOIN ability a ON a.id = s.ability_id
       LEFT JOIN damage_type dt ON dt.id = m.damage_type_id`,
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
  const recharges = await port.all<{
    effect_id: number;
    interval: 'short_rest' | 'long_rest' | 'permanent';
    uses_max: number;
    short_rest_returns: number | null;
  }>(
    `SELECT effect_id, interval, uses_max, short_rest_returns FROM effect_recharge`,
  );

  const effects: SheetEffect[] = [];
  for (const row of rows) {
    const source = chosen.get(row.id);
    if (source === undefined) continue;
    const speed = speeds.find((entry) => entry.effect_id === row.id);
    const sight = darkvision.find((entry) => entry.effect_id === row.id);
    const crit = crits.find((entry) => entry.effect_id === row.id);
    const recharge = recharges.find((entry) => entry.effect_id === row.id);
    effects.push({
      ref: reference(row.owner, row.slug),
      source,
      name: row.name,
      speedDelta: speed?.speed_delta ?? 0,
      darkvision: sight?.range_feet ?? null,
      abilityModifiers: modifiers
        .filter((entry) => entry.effect_id === row.id)
        .map((entry) => ({
          ability: entry.ability,
          amount: entry.amount,
          maxScore: entry.max_score,
          maxDelta: entry.max_delta,
          setsToPersonalMax: entry.sets_to_personal_max === 1,
        })),
      rollModifiers: rolls
        .filter((entry) => entry.effect_id === row.id)
        .map((entry) => ({
          scope: entry.scope,
          ability: entry.ability,
          kind: entry.kind,
          amount: entry.amount,
          dice: entry.dice,
          damageType: entry.damage_type,
          trigger: entry.trigger_text,
        })),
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

/** Every feat the character carries, whichever path put it there. */
function ownedFeatRefs(character: SheetData['character']): Set<Ref> {
  const feats = new Set<Ref>();
  for (const entry of character.originFeats) feats.add(entry.feat);
  for (const entry of character.epicBoons) feats.add(entry.feat);
  for (const entry of character.grantPicks) {
    if (entry.feat !== null) feats.add(entry.feat);
  }
  for (const entry of character.featureChoices) {
    if ('feat' in entry.payload) feats.add(entry.payload.feat);
  }
  return feats;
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

/** A class's or subclass's contribution to the shared caster level. Pact Magic
 *  has its own pool and adds nothing here. */
function progressionLevel(progression: string, level: number): number {
  if (progression === 'full') return level;
  if (progression === 'half') return Math.floor(level / 2);
  if (progression === 'third') return Math.floor(level / 3);
  return 0;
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
    casting_progression: string;
  }>(
    `SELECT c.id, c.slug, o.slug AS owner, c.casting_progression
       FROM class c LEFT JOIN source o ON o.id = c.source_id`,
  );
  const subclassRows = await port.all<{
    slug: string;
    owner: string | null;
    casting_progression: string;
  }>(
    `SELECT s.slug, o.slug AS owner, s.casting_progression
       FROM subclass s LEFT JOIN source o ON o.id = s.source_id`,
  );
  let casterLevel = 0;
  let pactClassId: number | null = null;
  let pactLevel = 0;
  for (const entry of character.classes) {
    const row = classRows.find(
      (candidate) => reference(candidate.owner, candidate.slug) === entry.class,
    );
    if (row === undefined) continue;
    casterLevel += progressionLevel(row.casting_progression, entry.level);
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
      casterLevel += progressionLevel(subclass.casting_progression, entry.level);
    }
  }

  const combined = await port.all<{
    caster_level: number;
    slot_level: number;
    slot_count: number;
  }>('SELECT caster_level, slot_level, slot_count FROM multiclass_spell_slot');
  const rows: SheetSlotMax[] = combined
    .filter((row) => row.caster_level === casterLevel && row.slot_count > 0)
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
  }>(
    `SELECT resource_id, spent, max_override, short_rest_generation, long_rest_generation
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
      const level =
        detail.resource.classRef !== null
          ? classLevels.get(detail.resource.classRef) ?? 0
          : ownedFeatures.get(detail.resource.featureRef ?? '') ?? 0;
      return {
        ...detail.resource,
        level,
        spent: row?.spent ?? 0,
        maxOverride: row?.max_override ?? null,
        shortRestGeneration: row?.short_rest_generation ?? 0,
        longRestGeneration: row?.long_rest_generation ?? 0,
      };
    });
}

/** A resource belongs to a character through its class or through the feature
 *  that grants it. A pack-level row with neither is nobody's. */
function ownsResource(
  character: SheetData['character'],
  resource: ResourceDetail,
  ownedFeatures: ReadonlyMap<Ref, number>,
): boolean {
  if (resource.classRef !== null) {
    return character.classes.some((entry) => entry.class === resource.classRef);
  }
  if (resource.featureRef !== null) return ownedFeatures.has(resource.featureRef);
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
  max_minimum: number | null;
}

async function readResourceDetails(
  port: DatabasePort,
): Promise<{ id: number; resource: ResourceDetail }[]> {
  const rows = await port.all<ResourceDetailRow>(
    `SELECT r.id, r.slug, r.name, o.slug AS owner, r.max_minimum,
            c.slug AS class_slug, co.slug AS class_owner,
            f.slug AS feature_slug, fo.slug AS feature_owner
       FROM resource r
       LEFT JOIN source o ON o.id = r.source_id
       LEFT JOIN class c ON c.id = r.class_id
       LEFT JOIN source co ON co.id = c.source_id
       LEFT JOIN feature f ON f.id = r.feature_id
       LEFT JOIN source fo ON fo.id = f.source_id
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
  }>('SELECT resource_id, event, amount FROM resource_recovery ORDER BY resource_id, event');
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
        terms: resourceTerms,
        maxByLevel: maxByLevel
          .filter((entry) => entry.resource_id === row.id)
          .map((entry) => ({ level: entry.level, max: entry.max })),
        minimum: row.max_minimum ?? 0,
        recovery: recovery
          .filter((entry) => entry.resource_id === row.id)
          .map((entry) => ({
            event: entry.event,
            amount: entry.amount ?? undefined,
          })),
        manual: resourceTerms.some((term) => term.kind === 'manual'),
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
  }>(
    `SELECT c.slug, c.name, o.slug AS owner, c.hit_die, a.code AS ability,
            c.casting_progression AS progression
       FROM class c
       LEFT JOIN source o ON o.id = c.source_id
       LEFT JOIN ability a ON a.id = c.spellcasting_ability_id
      ORDER BY o.slug, c.slug`,
  );
  const result: SheetClassContent[] = [];
  for (const entry of character.classes) {
    const row = rows.find((candidate) => reference(candidate.owner, candidate.slug) === entry.class);
    if (row === undefined) continue;
    result.push({
      ref: entry.class,
      name: row.name,
      level: entry.level,
      hitDie: row.hit_die,
      spellcastingAbility: row.ability,
      castingProgression: row.progression,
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
    armour_type: ArmourChoice['type'] | null;
    base_ac: number | null;
    max_dex_bonus: number | null;
    stealth_disadvantage: number | null;
  }>(
    `SELECT i.slug, i.name, o.slug AS owner, i.weight, i.cost_cp,
            i.requires_attunement, i.is_magical_item,
            EXISTS (SELECT 1 FROM item_effect ie WHERE ie.item_id = i.id) AS has_effects,
            a.armour_type, a.base_ac, a.max_dex_bonus, a.stealth_disadvantage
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
}): ArmourChoice | null {
  if (row.armour_type === null || row.base_ac === null) return null;
  return {
    type: row.armour_type,
    baseAc: row.base_ac,
    maxDexBonus: row.max_dex_bonus,
    stealthDisadvantage: row.stealth_disadvantage === 1,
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
  heal: string | null;
  scaling: SheetSpellContent['scaling'];
}

const NO_ROLLS: SpellRolls = {
  attack: null,
  save: null,
  damage: [],
  heal: null,
  scaling: [],
};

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
  }>(
    `SELECT d.spell_id, d.damage_no, d.dice, dt.slug AS type
       FROM spell_damage d JOIN damage_type dt ON dt.id = d.damage_type_id
      ORDER BY d.spell_id, d.damage_no`,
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
  }>(
    `SELECT s.spell_id, s.level, s.damage_no, s.dice, dt.slug AS type, s.heal, s.note
       FROM spell_scaling s LEFT JOIN damage_type dt ON dt.id = s.damage_type_id
      ORDER BY s.spell_id, s.level, s.damage_no`,
  );

  const rolls = new Map<number, SpellRolls>();
  const entryFor = (spellId: number): SpellRolls => {
    const existing = rolls.get(spellId);
    if (existing !== undefined) return existing;
    const created: SpellRolls = { ...NO_ROLLS, damage: [], scaling: [] };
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
    entryFor(row.spell_id).damage.push({ dice: row.dice, type: row.type });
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
      level.damage.push({ dice: row.dice, type: row.type });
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
): Promise<SheetSpellContent[]> {
  const rows = await port.all<SpellRow>(
    `SELECT s.id, s.slug, s.name, o.slug AS owner, s.spell_level, s.school,
            s.casting_time, s.spell_range, s.duration, s.concentration,
            s.ritual, s.verbal, s.somatic, s.material, s.description
       FROM spell s
       LEFT JOIN source o ON o.id = s.source_id
      ORDER BY o.slug, s.slug`,
  );
  const rolls = await readSpellRolls(port);
  const byRef = new Map(rows.map((row) => [reference(row.owner, row.slug), row]));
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
          granted: false,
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
  return spells;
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
    components: componentText(row),
    description: row.description,
    classRef,
    prepared: state.prepared,
    inSpellbook: state.inSpellbook,
    granted: state.granted,
    attack: rolls.attack,
    save: rolls.save,
    damage: rolls.damage,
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
  const toolRows = await port.all<{ ref: string; name: string }>(
    `SELECT COALESCE(o.slug || '/', '') || t.slug AS ref, t.name
       FROM tool t
       LEFT JOIN source o ON o.id = t.source_id`,
  );
  const languageRows = await port.all<{ ref: string; name: string }>(
    `SELECT COALESCE(o.slug || '/', '') || l.slug AS ref, l.name
       FROM language l
       LEFT JOIN source o ON o.id = l.source_id`,
  );

  return {
    armourTypes: unique([
      ...collectTraining(classArmour, ownsClass),
      ...collectTraining(featureArmour, ownsFeature),
    ]),
    weaponCategories: unique([
      ...collectTraining(classWeapons, ownsClass),
      ...collectTraining(featureWeapons, ownsFeature),
    ]),
    tools: collectChoices(
      toolRows,
      character.tools.filter((entry) => entry.proficient).map((entry) => entry.tool),
    ),
    languages: collectChoices(
      languageRows,
      character.languages.map((entry) => entry.language),
    ),
  };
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

async function readActions(
  port: DatabasePort,
  character: SheetData['character'],
  ownedFeatures: ReadonlyMap<Ref, number>,
): Promise<ActionDetail[]> {
  const rows = await port.all<{
    id: number;
    slug: string;
    name: string;
    owner: string | null;
    activation: PackAbilityAction['activation'];
    note: string | null;
    feature_slug: string | null;
    feature_owner: string | null;
    spell_slug: string | null;
    spell_owner: string | null;
    item_slug: string | null;
    item_owner: string | null;
  }>(
    `SELECT a.id, a.slug, a.name, o.slug AS owner, a.activation, a.note,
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
      ORDER BY a.slug`,
  );
  const costs = await port.all<{
    action_id: number;
    kind: ActionCost['kind'];
    resource_slug: string | null;
    resource_owner: string | null;
    slot_level: number | null;
    amount: number;
    resource_name: string | null;
  }>(
    `SELECT c.action_id, c.kind, r.slug AS resource_slug, ro.slug AS resource_owner,
            c.slot_level, c.amount, r.name AS resource_name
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
    duration_kind: PackDuration['kind'] | null;
    duration_amount: number | null;
    duration_expires_on: 'turn_start' | 'turn_end' | null;
    duration_concentration: number | null;
    condition_slug: string | null;
    condition_owner: string | null;
    concentration: number;
    resource_slug: string | null;
    resource_owner: string | null;
    amount: number | null;
    note: string | null;
    text: string | null;
  }>(
    `SELECT st.id, st.action_id, st.step_no, st.kind, ab.code AS ability,
            st.proficient, st.bonus, st.label, st.dc,
            d.kind AS duration_kind, d.amount AS duration_amount,
            d.expires_on AS duration_expires_on,
            d.concentration AS duration_concentration,
            c.slug AS condition_slug, co.slug AS condition_owner,
            st.concentration, r.slug AS resource_slug, ro.slug AS resource_owner,
            st.amount, st.note, st.text
       FROM ability_action_step st
       LEFT JOIN ability ab ON ab.id = st.ability_id
       LEFT JOIN duration d ON d.id = st.duration_id
       LEFT JOIN condition c ON c.id = st.condition_id
       LEFT JOIN source co ON co.id = c.source_id
       LEFT JOIN resource r ON r.id = st.resource_id
       LEFT JOIN source ro ON ro.id = r.source_id
      ORDER BY st.action_id, st.step_no`,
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

  return rows
    .filter((row) => {
      const ownerKind = actionOwner(row);
      if (ownerKind.kind === 'feature') return ownedFeatures.has(ownerKind.owner);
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
      return {
        ref: reference(row.owner, row.slug),
        key: row.slug,
        name: text(row.name),
        source: 'content',
        group: OWNER_GROUPS[ownerKind.kind],
        activation: row.activation,
        note: row.note === null ? null : text(row.note),
        ownerKind: ownerKind.kind,
        owner: ownerKind.owner,
        costs: costs
          .filter((cost) => cost.action_id === row.id)
          .map((cost) => ({
            kind: cost.kind,
            label: costLabel(cost.kind, cost.resource_name, cost.slot_level, cost.amount),
            resource:
              cost.resource_slug === null
                ? null
                : reference(cost.resource_owner, cost.resource_slug),
            level: cost.slot_level,
            amount: cost.amount,
            pool: null,
          })),
        steps: steps
          .filter((step) => step.action_id === row.id)
          .map((step) => ({
            kind: step.kind,
            label: text(step.label ?? step.text ?? ''),
            ability: step.ability,
            proficiency: step.proficient === 1 ? 'weapon' : 'none',
            bonus: step.bonus,
            damageBonus: 0,
            dc: step.dc,
            damage: damage
              .filter((entry) => entry.step_id === step.id)
              .map((entry) => ({ dice: entry.dice, type: entry.damage_type })),
            dice: step.kind === 'damage' || step.kind === 'heal' ? step.text : null,
            note: step.note,
            duration:
              step.duration_kind === null
                ? null
                : {
                    kind: step.duration_kind,
                    amount: step.duration_amount ?? undefined,
                    expiresOn: step.duration_expires_on ?? 'turn_end',
                    concentration: step.duration_concentration === 1,
                  },
            condition:
              step.condition_slug === null
                ? null
                : reference(step.condition_owner, step.condition_slug),
            concentration: step.concentration === 1,
            resource:
              step.resource_slug === null
                ? null
                : reference(step.resource_owner, step.resource_slug),
            amount: step.amount,
          })),
      };
    });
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
  kind: ActionCost['kind'],
  resourceName: string | null,
  slotLevel: number | null,
  amount: number,
): DisplayText {
  if (kind === 'resource') {
    return message('action.cost.resource', {
      amount,
      name: resourceName ?? 'resource',
    });
  }
  if (kind === 'spell_slot') {
    return message('action.cost.slot', { level: slotLevel ?? '?' });
  }
  return message('action.cost.uses', { amount });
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
            e.name, e.duration_kind, e.duration_amount, e.remaining,
            e.expires_on, e.concentration, e.note, e.started_round
       FROM character_active_effect e
       LEFT JOIN spell sp ON sp.id = e.spell_id
       LEFT JOIN source so ON so.id = sp.source_id
       LEFT JOIN feature f ON f.id = e.feature_id
       LEFT JOIN source fo ON fo.id = f.source_id
       LEFT JOIN item i ON i.id = e.item_id
       LEFT JOIN source io ON io.id = i.source_id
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
  // Expired rows are session history with no owner left; drop them when the
  // sheet opens so a long-lived database does not accumulate them.
  const cutoff = new Date(Date.now() - ROLL_LOG_TTL_MS).toISOString();
  await port.run(
    `DELETE FROM character_roll_log
      WHERE character_id = ? AND julianday(created_at) < julianday(?)`,
    [characterId, cutoff],
  );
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
          SET hp_max = ?, hp_current = ?, hp_temp = ?, inspiration = ?,
              short_rest_count = ?, long_rest_count = ?,
              updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
        WHERE id = ?`,
      [
        state.hp.max,
        state.hp.current,
        state.hp.temp,
        state.inspiration ? 1 : 0,
        state.rests.short,
        state.rests.long,
        characterId,
      ],
    );

    await port.run('DELETE FROM character_item WHERE character_id = ?', [characterId]);
    for (const item of state.items) {
      const itemId = await resolveRef(port, 'item', item.item);
      if (itemId === undefined) continue;
      await port.run(
        `INSERT INTO character_item
           (character_id, item_id, quantity, is_equipped, is_attuned)
         VALUES (?, ?, ?, ?, ?)`,
        [
          characterId,
          itemId,
          Math.max(0, item.quantity),
          item.equipped ? 1 : 0,
          item.attuned ? 1 : 0,
        ],
      );
    }

    await port.run('DELETE FROM character_resource WHERE character_id = ?', [characterId]);
    for (const resource of state.resources) {
      const resourceId = await resolveRef(port, 'resource', resource.resource);
      if (resourceId === undefined) continue;
      await port.run(
        `INSERT INTO character_resource
           (character_id, resource_id, spent, max_override, short_rest_generation, long_rest_generation)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          characterId,
          resourceId,
          resource.spent,
          resource.maxOverride,
          resource.shortRestGeneration,
          resource.longRestGeneration,
        ],
      );
    }

    await port.run('DELETE FROM character_active_effect WHERE character_id = ?', [characterId]);
    for (const effect of state.activeEffects) {
      await port.run(
        `INSERT INTO character_active_effect
           (character_id, spell_id, feature_id, item_id, name, duration_kind,
            duration_amount, remaining, expires_on, concentration, note, started_round)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          characterId,
          await optionalRef(port, 'spell', effect.spell),
          await optionalRef(port, 'feature', effect.feature),
          await optionalRef(port, 'item', effect.item),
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
    await writeSpellSlots(port, characterId, state.spellSlots);
    await writeRollLog(port, characterId, state.rollLog);

    await port.run(
      `UPDATE character_rule_preference
          SET armour_class_override = ?, speed_override = ?
        WHERE character_id = ?`,
      [state.armourClassOverride, state.speedOverride, characterId],
    );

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
