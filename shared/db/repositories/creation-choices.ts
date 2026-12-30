import type {
  ArmourChoice,
  BackgroundChoice,
  BackgroundDetail,
  ClassChoice,
  ClassLevelCount,
  ClassOptions,
  ContentChoice,
  CreationContent,
  FeatChoice,
  FeatureChoiceDetail,
  FeatureChoiceOption,
  FeatureDetail,
  GrantSlotChoice,
  GrantedSpellChoice,
  InvocationChoice,
  ItemDetail,
  MulticlassPrereq,
  OriginChoices,
  PreparedCount,
  PremadeChoice,
  ProficiencyChoice,
  MulticlassTraits,
  ProficiencyPlan,
  SpeciesChoice,
  SpeciesDetail,
  SpeciesVariantChoice,
  SpeciesVariantDetail,
  SpellChoice,
  SpellSlotCount,
  StartingEquipmentDetail,
  StartingEquipmentEntry,
  SubclassChoice,
  WeaponChoice,
} from '../../models/Character';
import type {
  AbilityCode,
  ArmourType,
  CastingProgression,
  CantripNeed,
  ChoiceChange,
  PreparedChange,
  FeatCategory,
  MasteryProperty,
  Ref,
  SpeciesSize,
  SpellSchool,
  VariantKind,
  WeaponCategory,
  WeaponProperty,
} from '../../models/ContentPack';
import { resolveReference } from '../../packs/references';
import type { DatabasePort } from '../DatabasePort';

/** The choices a creation step offers. They are read from imported content, so
 *  the selector never hardcodes a class list and never invents a reference. */

interface OwnedRow {
  id: number;
  slug: string;
  name: string;
  owner: string | null;
}

function reference(owner: string | null, slug: string): string {
  if (owner === null) return slug;
  return `${owner}/${slug}`;
}

function contentChoice(row: OwnedRow): ContentChoice {
  return { ref: reference(row.owner, row.slug), name: row.name };
}

export async function listOrigins(port: DatabasePort): Promise<OriginChoices> {
  const speciesRows = await port.all<OwnedRow>(
    `SELECT s.id, s.slug, s.name, o.slug AS owner
       FROM species s LEFT JOIN source o ON o.id = s.source_id
      ORDER BY s.name COLLATE NOCASE, o.slug, s.slug`,
  );
  const variantRows = await port.all<OwnedRow & { species_id: number }>(
    `SELECT v.id, v.slug, v.name, v.species_id, o.slug AS owner
       FROM species_variant v LEFT JOIN source o ON o.id = v.source_id
      ORDER BY v.name COLLATE NOCASE, o.slug, v.slug`,
  );
  const backgroundRows = await port.all<OwnedRow>(
    `SELECT b.id, b.slug, b.name, o.slug AS owner
       FROM background b LEFT JOIN source o ON o.id = b.source_id
      ORDER BY b.name COLLATE NOCASE, o.slug, b.slug`,
  );

  const species: SpeciesChoice[] = speciesRows.map((row) => {
    const variants: SpeciesVariantChoice[] = [];
    for (const variant of variantRows) {
      if (variant.species_id !== row.id) continue;
      variants.push({
        ref: reference(variant.owner, variant.slug),
        name: variant.name,
      });
    }
    return { ref: reference(row.owner, row.slug), name: row.name, variants };
  });

  const backgrounds: BackgroundChoice[] = backgroundRows.map((row) => ({
    ref: reference(row.owner, row.slug),
    name: row.name,
  }));

  return { species, backgrounds };
}

/** A premade recipe reads its four targets in one query. The names travel with
 *  the refs so a picker does not need every class and species row. */
export async function listPremades(port: DatabasePort): Promise<PremadeChoice[]> {
  const rows = await port.all<{
    slug: string;
    name: string;
    description: string | null;
    owner: string | null;
    class_slug: string;
    class_name: string;
    class_owner: string | null;
    species_slug: string;
    species_name: string;
    species_owner: string | null;
    variant_slug: string | null;
    variant_name: string | null;
    variant_owner: string | null;
    background_slug: string;
    background_name: string;
    background_owner: string | null;
  }>(
    `SELECT p.slug, p.name, p.description, o.slug AS owner,
            c.slug AS class_slug, c.name AS class_name, co.slug AS class_owner,
            s.slug AS species_slug, s.name AS species_name, so.slug AS species_owner,
            v.slug AS variant_slug, v.name AS variant_name, vo.slug AS variant_owner,
            b.slug AS background_slug, b.name AS background_name, bo.slug AS background_owner
       FROM premade p
       JOIN class c ON c.id = p.class_id
       LEFT JOIN source co ON co.id = c.source_id
       JOIN species s ON s.id = p.species_id
       LEFT JOIN source so ON so.id = s.source_id
       LEFT JOIN species_variant v ON v.id = p.variant_id
       LEFT JOIN source vo ON vo.id = v.source_id
       JOIN background b ON b.id = p.background_id
       LEFT JOIN source bo ON bo.id = b.source_id
       LEFT JOIN source o ON o.id = p.source_id
      ORDER BY p.name COLLATE NOCASE, o.slug, p.slug`,
  );
  return rows.map((row) => ({
    ref: reference(row.owner, row.slug),
    name: row.name,
    description: row.description,
    class: reference(row.class_owner, row.class_slug),
    className: row.class_name,
    species: reference(row.species_owner, row.species_slug),
    speciesName: row.species_name,
    variant:
      row.variant_slug === null
        ? null
        : reference(row.variant_owner, row.variant_slug),
    variantName: row.variant_name,
    background: reference(row.background_owner, row.background_slug),
    backgroundName: row.background_name,
  }));
}

interface GrantRow extends OwnedRow {
  owner_id: number;
}

interface ChoiceRow extends GrantRow {
  choose: number;
}

function choiceOf(rows: readonly ChoiceRow[], classId: number): ProficiencyChoice | null {
  const matching = rows.filter((row) => row.owner_id === classId);
  const first = matching[0];
  if (first === undefined) return null;
  return {
    choose: first.choose,
    from: matching.map(contentChoice),
  };
}

export async function listClasses(port: DatabasePort): Promise<ClassChoice[]> {
  const classRows = await port.all<
    OwnedRow & {
      hit_die: number;
      spellcasting_ability: AbilityCode | null;
      casting_progression: ClassChoice['castingProgression'];
      prepared_change: PreparedChange | null;
      cantrip_change: ClassChoice['cantripChange'];
    }
  >(
    `SELECT c.id, c.slug, c.name, c.hit_die, a.code AS spellcasting_ability,
            c.casting_progression, c.prepared_change, c.cantrip_change, o.slug AS owner
       FROM class c
       LEFT JOIN ability a ON a.id = c.spellcasting_ability_id
       LEFT JOIN source o ON o.id = c.source_id
      ORDER BY c.name COLLATE NOCASE, o.slug, c.slug`,
  );
  const subclassRows = await port.all<
    OwnedRow & {
      class_id: number;
      unlock_level: number;
      recommended_level: number | null;
      spellcasting_ability: AbilityCode | null;
      casting_progression: CastingProgression;
    }
  >(
    `SELECT s.id, s.slug, s.name, s.class_id, s.unlock_level, s.recommended_level,
            a.code AS spellcasting_ability, s.casting_progression, o.slug AS owner
       FROM subclass s
       LEFT JOIN ability a ON a.id = s.spellcasting_ability_id
       LEFT JOIN source o ON o.id = s.source_id
      ORDER BY s.name COLLATE NOCASE, o.slug, s.slug`,
  );
  const savingThrowRows = await port.all<
    { class_id: number; code: ClassChoice['savingThrows'][number] }
  >(
    `SELECT cs.class_id, a.code
       FROM class_saving_throw cs JOIN ability a ON a.id = cs.ability_id
      ORDER BY a.id`,
  );
  const subclassArmourRows = await port.all<{ subclass_id: number; armour_type: ArmourType }>(
    'SELECT subclass_id, armour_type FROM subclass_armour_type ORDER BY armour_type',
  );
  const classSkills = await port.all<GrantRow>(
    `SELECT cs.class_id AS owner_id, s.slug, s.name, o.slug AS owner
       FROM class_skill cs
       JOIN skill s ON s.id = cs.skill_id
       LEFT JOIN source o ON o.id = s.source_id
      ORDER BY o.slug, s.slug`,
  );
  const classTools = await port.all<GrantRow>(
    `SELECT ct.class_id AS owner_id, t.slug, t.name, o.slug AS owner
       FROM class_tool ct
       JOIN tool t ON t.id = ct.tool_id
       LEFT JOIN source o ON o.id = t.source_id
      ORDER BY o.slug, t.slug`,
  );
  const skillChoices = await port.all<ChoiceRow>(
    `SELECT csc.class_id AS owner_id, r.choose, s.slug, s.name, o.slug AS owner
       FROM class_skill_choice csc
       JOIN class_skill_choice_rule r ON r.class_id = csc.class_id
       JOIN skill s ON s.id = csc.skill_id
       LEFT JOIN source o ON o.id = s.source_id
      ORDER BY o.slug, s.slug`,
  );
  const toolChoices = await port.all<ChoiceRow>(
    `SELECT ctc.class_id AS owner_id, r.choose, t.slug, t.name, o.slug AS owner
       FROM class_tool_choice ctc
       JOIN class_tool_choice_rule r ON r.class_id = ctc.class_id
       JOIN tool t ON t.id = ctc.tool_id
       LEFT JOIN source o ON o.id = t.source_id
      ORDER BY o.slug, t.slug`,
  );
  const subclassSkills = await port.all<GrantRow>(
    `SELECT ss.subclass_id AS owner_id, s.slug, s.name, o.slug AS owner
       FROM subclass_skill ss
       JOIN skill s ON s.id = ss.skill_id
       LEFT JOIN source o ON o.id = s.source_id
      ORDER BY o.slug, s.slug`,
  );
  const subclassTools = await port.all<GrantRow>(
    `SELECT st.subclass_id AS owner_id, t.slug, t.name, o.slug AS owner
       FROM subclass_tool st
       JOIN tool t ON t.id = st.tool_id
       LEFT JOIN source o ON o.id = t.source_id
      ORDER BY o.slug, t.slug`,
  );
  const subclassSpells = await port.all<
    GrantRow & {
      grant_level: number | null;
      replaceable: number;
      option_slug: string | null;
      option_owner: string | null;
    }
  >(
    `SELECT f.subclass_id AS owner_id, sp.slug, sp.name,
            COALESCE(gs.grant_level, f.level) AS grant_level, gs.replaceable,
            o.slug AS owner,
            CASE WHEN f.parent_feature_id IS NOT NULL THEN f.slug END AS option_slug,
            fo.slug AS option_owner
       FROM feature f
       JOIN granted_spell gs ON gs.feature_id = f.id
       JOIN spell sp ON sp.id = gs.spell_id
       LEFT JOIN source o ON o.id = sp.source_id
       LEFT JOIN source fo ON fo.id = f.source_id
      WHERE f.subclass_id IS NOT NULL
      ORDER BY o.slug, sp.slug`,
  );
  const progression = await readClassProgression(port);
  const subclassProgression = await readSubclassProgression(port);
  const featureRead = await readFeatures(port);
  const multiclassTraits = await readMulticlassTraits(port);

  return classRows.map((row) => {
    const subclasses: SubclassChoice[] = [];
    for (const subclass of subclassRows) {
      if (subclass.class_id !== row.id) continue;
      subclasses.push({
        ref: reference(subclass.owner, subclass.slug),
        name: subclass.name,
        unlockLevel: subclass.unlock_level,
        recommendedLevel: subclass.recommended_level ?? undefined,
        skills: subclassSkills
          .filter((entry) => entry.owner_id === subclass.id)
          .map(contentChoice),
        tools: subclassTools
          .filter((entry) => entry.owner_id === subclass.id)
          .map(contentChoice),
        grantedSpells: subclassSpells
          .filter((entry) => entry.owner_id === subclass.id)
          .map((entry) => ({
            spell: reference(entry.owner, entry.slug),
            name: entry.name,
            grantLevel: entry.grant_level,
            replaceable: entry.replaceable === 1,
            ...(entry.option_slug === null
              ? {}
              : { option: reference(entry.option_owner, entry.option_slug) }),
          })),
        spellcastingAbility: subclass.spellcasting_ability,
        cantripCounts: subclassProgression.cantripCounts.get(subclass.id) ?? [],
        preparedCounts: subclassProgression.preparedCounts.get(subclass.id) ?? [],
        spellSlots: subclassProgression.spellSlots.get(subclass.id) ?? [],
        spells: subclassProgression.spells.get(subclass.id) ?? [],
        features: featuresFor(featureRead.features, 'subclass', subclass.id),
        armourTypes: subclassArmourRows
          .filter((row) => row.subclass_id === subclass.id)
          .map((row) => row.armour_type),
        castingProgression: subclass.casting_progression,
      });
    }
    const savingThrows: ClassChoice['savingThrows'] = [];
    for (const savingThrow of savingThrowRows) {
      if (savingThrow.class_id === row.id) savingThrows.push(savingThrow.code);
    }
    return {
      ref: reference(row.owner, row.slug),
      name: row.name,
      hitDie: row.hit_die,
      savingThrows,
      skills: classSkills.filter((entry) => entry.owner_id === row.id).map(contentChoice),
      tools: classTools.filter((entry) => entry.owner_id === row.id).map(contentChoice),
      skillChoice: choiceOf(skillChoices, row.id),
      toolChoice: choiceOf(toolChoices, row.id),
      subclasses,
      grantSlots: progression.grantSlots.get(row.id) ?? [],
      cantripCounts: progression.cantripCounts.get(row.id) ?? [],
      preparedCounts: progression.preparedCounts.get(row.id) ?? [],
      spellSlots: progression.spellSlots.get(row.id) ?? [],
      slotRecovery: progression.slotRecovery.get(row.id) ?? null,
      preparedChange: row.prepared_change,
      cantripChange: row.cantrip_change,
      grantChanges: progression.grantChanges.get(row.id) ?? [],
      masteryCategories: progression.masteryCategories.get(row.id) ?? [],
      weaponCategories: progression.masteryCategories.get(row.id) ?? [],
      armourTypes: progression.armourTypes.get(row.id) ?? [],
      multiclassPrereqs: [
        ...(progression.multiclassPrereqs.get(row.id)?.values() ?? []),
      ],
      multiclass: multiclassTraits.get(row.id) ?? null,
      spellcastingAbility: row.spellcasting_ability,
      castingProgression: row.casting_progression,
      features: featuresFor(featureRead.features, 'class', row.id),
    };
  });
}

/** Features owned by one class or subclass, excluding named child options. */
function featuresFor(
  features: readonly FeatureRow[],
  owner: 'class' | 'subclass',
  ownerId: number,
): FeatureDetail[] {
  const field = owner === 'class' ? 'classId' : 'subclassId';
  return features
    .filter((feature) => feature[field] === ownerId && (feature.level ?? 0) <= 20)
    .map(featureDetail);
}

/** Level progression is read per class, then keyed by class id so the mapper
 *  above can attach it without a query per row. */
interface ClassProgression {
  grantSlots: Map<number, GrantSlotChoice[]>;
  grantChanges: Map<number, NonNullable<ClassChoice['grantChanges']>>;
  cantripCounts: Map<number, ClassLevelCount[]>;
  preparedCounts: Map<number, PreparedCount[]>;
  spellSlots: Map<number, SpellSlotCount[]>;
  slotRecovery: Map<number, 'short_rest' | 'long_rest'>;
  masteryCategories: Map<number, WeaponCategory[]>;
  armourTypes: Map<number, ArmourType[]>;
  multiclassPrereqs: Map<number, Map<number, MulticlassPrereq>>;
}

/** The same shape for a subclass that casts on its own. It has no grant slots
 *  or proficiencies here: those already arrived with the subclass row. */
interface SubclassProgression {
  cantripCounts: Map<number, ClassLevelCount[]>;
  preparedCounts: Map<number, PreparedCount[]>;
  spellSlots: Map<number, SpellSlotCount[]>;
  spells: Map<number, SpellChoice[]>;
}

function appendGroup<K, V>(groups: Map<K, V[]>, key: K, value: V): void {
  const group = groups.get(key);
  if (group === undefined) {
    groups.set(key, [value]);
    return;
  }
  group.push(value);
}

async function readClassProgression(port: DatabasePort): Promise<ClassProgression> {
  const grantRows = await port.all<{
    class_id: number;
    level: number;
    kind: GrantSlotChoice['kind'];
    opens: number;
  }>(
    `SELECT class_id, class_level AS level, grant_kind AS kind, opens
       FROM class_grant_slot
      ORDER BY class_level, grant_kind`,
  );
  const changeRows = await port.all<{
    class_id: number;
    kind: GrantSlotChoice['kind'];
    change: PreparedChange;
  }>(
    `SELECT class_id, grant_kind AS kind, change_rule AS change
       FROM class_grant_change
      ORDER BY grant_kind`,
  );
  const cantripRows = await port.all<{ class_id: number; level: number; count: number }>(
    `SELECT class_id, class_level AS level, cantrips AS count
       FROM class_cantrip_count
      ORDER BY class_level`,
  );
  const preparedRows = await port.all<
    { class_id: number; level: number; maxPrepared: number }
  >(
    `SELECT class_id, class_level AS level, max_prepared AS maxPrepared
       FROM class_prepared_count
      ORDER BY class_level`,
  );
  const slotRows = await port.all<
    { class_id: number; level: number; slotLevel: number; count: number }
  >(
    `SELECT class_id, class_level AS level, slot_level AS slotLevel, slot_count AS count
       FROM class_spell_slot
      ORDER BY class_level, slot_level`,
  );
  const recoveryRows = await port.all<{
    class_id: number;
    interval: 'short_rest' | 'long_rest';
  }>('SELECT class_id, interval FROM class_slot_recovery');
  const masteryRows = await port.all<{ class_id: number; category: WeaponCategory }>(
    `SELECT cwc.class_id, wc.code AS category
       FROM class_weapon_category cwc
       JOIN weapon_category wc ON wc.id = cwc.category_id
      ORDER BY wc.code`,
  );
  const armourRows = await port.all<{ class_id: number; type: ArmourType }>(
    'SELECT class_id, armour_type AS type FROM class_armour_type ORDER BY armour_type',
  );
  const multiclassRows = await port.all<{
    class_id: number;
    groupNo: number;
    choose: number;
    ability: AbilityCode;
    minScore: number;
  }>(
    `SELECT r.class_id, r.group_no AS groupNo, r.choose, a.code AS ability,
            p.min_score AS minScore
       FROM class_multiclass_prereq_rule r
       JOIN class_multiclass_prereq p
         ON p.class_id = r.class_id AND p.group_no = r.group_no
       JOIN ability a ON a.id = p.ability_id
      ORDER BY r.class_id, r.group_no, a.id`,
  );

  const progression: ClassProgression = {
    grantSlots: new Map(),
    grantChanges: new Map(),
    cantripCounts: new Map(),
    preparedCounts: new Map(),
    spellSlots: new Map(),
    slotRecovery: new Map(),
    masteryCategories: new Map(),
    armourTypes: new Map(),
    multiclassPrereqs: new Map(),
  };
  for (const row of grantRows) {
    appendGroup(progression.grantSlots, row.class_id, {
      level: row.level,
      kind: row.kind,
      opens: row.opens,
    });
  }
  for (const row of cantripRows) {
    appendGroup(progression.cantripCounts, row.class_id, {
      level: row.level,
      count: row.count,
    });
  }
  for (const row of preparedRows) {
    appendGroup(progression.preparedCounts, row.class_id, {
      level: row.level,
      maxPrepared: row.maxPrepared,
    });
  }
  for (const row of slotRows) {
    appendGroup(progression.spellSlots, row.class_id, {
      level: row.level,
      slotLevel: row.slotLevel,
      count: row.count,
    });
  }
  for (const row of changeRows) {
    appendGroup(progression.grantChanges, row.class_id, { kind: row.kind, change: row.change });
  }
  for (const row of recoveryRows) {
    progression.slotRecovery.set(row.class_id, row.interval);
  }
  for (const row of masteryRows) {
    appendGroup(progression.masteryCategories, row.class_id, row.category);
  }
  for (const row of armourRows) {
    appendGroup(progression.armourTypes, row.class_id, row.type);
  }
  for (const row of multiclassRows) {
    appendMulticlassRow(progression.multiclassPrereqs, row);
  }
  return progression;
}

async function readMulticlassTraits(
  port: DatabasePort,
): Promise<Map<number, MulticlassTraits>> {
  const declared = await port.all<{ class_id: number }>(
    'SELECT class_id FROM class_multiclass_traits',
  );
  const traits = new Map<number, MulticlassTraits>();
  for (const row of declared) {
    traits.set(row.class_id, {
      tools: [],
      skillChoice: null,
      toolChoice: null,
      armourTypes: [],
      weaponCategories: [],
    });
  }
  await readMulticlassTools(port, traits);
  await readMulticlassChoices(port, traits);
  await readMulticlassTraining(port, traits);
  return traits;
}

async function readMulticlassTools(
  port: DatabasePort,
  traits: ReadonlyMap<number, MulticlassTraits>,
): Promise<void> {
  const rows = await port.all<{
    class_id: number;
    slug: string;
    name: string;
    owner: string | null;
  }>(
    `SELECT c.class_id, t.slug, t.name, o.slug AS owner
       FROM class_multiclass_tool c
       JOIN tool t ON t.id = c.tool_id
       LEFT JOIN source o ON o.id = t.source_id
      ORDER BY o.slug, t.slug`,
  );
  for (const row of rows) {
    traits.get(row.class_id)?.tools.push({ ref: reference(row.owner, row.slug), name: row.name });
  }
}

async function readMulticlassChoices(
  port: DatabasePort,
  traits: ReadonlyMap<number, MulticlassTraits>,
): Promise<void> {
  const skills = await port.all<ClassChoiceRows & { slug: string; owner: string | null }>(
    `SELECT c.class_id AS classId, r.choose, t.slug, t.name, o.slug AS owner
       FROM class_multiclass_skill_choice c
       JOIN class_multiclass_skill_choice_rule r ON r.class_id = c.class_id
       JOIN skill t ON t.id = c.skill_id
       LEFT JOIN source o ON o.id = t.source_id
      ORDER BY o.slug, t.slug`,
  );
  const tools = await port.all<ClassChoiceRows & { slug: string; owner: string | null }>(
    `SELECT c.class_id AS classId, r.choose, t.slug, t.name, o.slug AS owner
       FROM class_multiclass_tool_choice c
       JOIN class_multiclass_tool_choice_rule r ON r.class_id = c.class_id
       JOIN tool t ON t.id = c.tool_id
       LEFT JOIN source o ON o.id = t.source_id
      ORDER BY o.slug, t.slug`,
  );
  for (const [classId, entry] of traits) {
    entry.skillChoice = multiclassChoice(skills, classId);
    entry.toolChoice = multiclassChoice(tools, classId);
  }
}

function multiclassChoice(
  rows: readonly (ClassChoiceRows & { slug: string; owner: string | null })[],
  classId: number,
): ProficiencyChoice | null {
  const own = rows.filter((row) => row.classId === classId);
  const first = own[0];
  if (first === undefined) return null;
  return {
    choose: first.choose,
    from: own.map((row) => ({ ref: reference(row.owner, row.slug), name: row.name })),
  };
}

async function readMulticlassTraining(
  port: DatabasePort,
  traits: ReadonlyMap<number, MulticlassTraits>,
): Promise<void> {
  const armour = await port.all<{ class_id: number; armour_type: ArmourType }>(
    'SELECT class_id, armour_type FROM class_multiclass_armour_type ORDER BY armour_type',
  );
  for (const row of armour) {
    traits.get(row.class_id)?.armourTypes.push(row.armour_type);
  }
  const weapons = await port.all<{ class_id: number; code: WeaponCategory }>(
    `SELECT c.class_id, wc.code
       FROM class_multiclass_weapon_category c
       JOIN weapon_category wc ON wc.id = c.category_id
      ORDER BY wc.code`,
  );
  for (const row of weapons) {
    traits.get(row.class_id)?.weaponCategories.push(row.code);
  }
}

async function readSubclassProgression(
  port: DatabasePort,
): Promise<SubclassProgression> {
  const cantripRows = await port.all<{
    subclass_id: number;
    level: number;
    count: number;
  }>(
    `SELECT subclass_id, class_level AS level, cantrips AS count
       FROM subclass_cantrip_count
      ORDER BY class_level`,
  );
  const preparedRows = await port.all<
    { subclass_id: number; level: number; maxPrepared: number }
  >(
    `SELECT subclass_id, class_level AS level, max_prepared AS maxPrepared
       FROM subclass_prepared_count
      ORDER BY class_level`,
  );
  const slotRows = await port.all<
    { subclass_id: number; level: number; slotLevel: number; count: number }
  >(
    `SELECT subclass_id, class_level AS level, slot_level AS slotLevel,
            slot_count AS count
       FROM subclass_spell_slot
      ORDER BY class_level, slot_level`,
  );
  const spellRows = await port.all<SpellRow & { subclass_id: number }>(
    `SELECT s.slug, s.name, s.spell_level AS level, s.school, s.ritual,
            s.concentration, s.casting_time AS castingTime,
            s.spell_range AS range, s.duration, s.verbal, s.somatic,
            s.material, s.description, o.slug AS owner,
            ss.subclass_id
       FROM subclass_spell ss
       JOIN spell s ON s.id = ss.spell_id
       LEFT JOIN source o ON o.id = s.source_id
      ORDER BY s.spell_level, o.slug, s.slug`,
  );

  const progression: SubclassProgression = {
    cantripCounts: new Map(),
    preparedCounts: new Map(),
    spellSlots: new Map(),
    spells: new Map(),
  };
  for (const row of cantripRows) {
    appendGroup(progression.cantripCounts, row.subclass_id, {
      level: row.level,
      count: row.count,
    });
  }
  for (const row of preparedRows) {
    appendGroup(progression.preparedCounts, row.subclass_id, {
      level: row.level,
      maxPrepared: row.maxPrepared,
    });
  }
  for (const row of slotRows) {
    appendGroup(progression.spellSlots, row.subclass_id, {
      level: row.level,
      slotLevel: row.slotLevel,
      count: row.count,
    });
  }
  for (const row of spellRows) {
    appendGroup(progression.spells, row.subclass_id, spellChoice(row));
  }
  return progression;
}

/** The query returns one row per ability, so rows that share a group are
 *  folded into the same requirement. The nested map keeps the group number
 *  rather than trusting the rows to be contiguous. */
function appendMulticlassRow(
  groups: Map<number, Map<number, MulticlassPrereq>>,
  row: {
    class_id: number;
    groupNo: number;
    choose: number;
    ability: AbilityCode;
    minScore: number;
  },
): void {
  const forClass = groups.get(row.class_id) ?? new Map<number, MulticlassPrereq>();
  groups.set(row.class_id, forClass);
  const existing = forClass.get(row.groupNo);
  if (existing === undefined) {
    forClass.set(row.groupNo, {
      choose: row.choose,
      minScore: row.minScore,
      from: [row.ability],
    });
    return;
  }
  existing.from.push(row.ability);
}

async function choices(
  port: DatabasePort,
  table: 'skill' | 'tool' | 'condition' | 'language',
): Promise<ContentChoice[]> {
  const rows = await port.all<OwnedRow>(
    `SELECT t.slug, t.name, o.slug AS owner
       FROM "${table}" t LEFT JOIN source o ON o.id = t.source_id
      ORDER BY t.name COLLATE NOCASE, o.slug, t.slug`,
  );
  return rows.map(contentChoice);
}

// ---- Features, traits and granted spells ----

/** A feature row keeps its owner ids until the caller maps it into a step, so
 *  one read can serve species, variants and backgrounds. */
interface FeatureRow {
  id: number;
  ref: Ref;
  name: string;
  description: string;
  level: number | null;
  speciesId: number | null;
  variantId: number | null;
  backgroundId: number | null;
  classId: number | null;
  subclassId: number | null;
  parentId: number | null;
  replaces: Ref | null;
  grantedSpells: GrantedSpellChoice[];
  choices: FeatureChoiceDetail[];
  armourTypes: ArmourType[];
  weaponCategories: WeaponCategory[];
  hpPerLevel: number;
  attunementMax: number | undefined;
  preparedChange: 'short_rest_one' | null;
  options: FeatureRow[];
}

interface FeatureRead {
  features: FeatureRow[];
  languages: Map<number, ContentChoice[]>;
}

function featureDetail(row: FeatureRow): FeatureDetail {
  let replaces: Ref | undefined;
  if (row.replaces !== null) replaces = row.replaces;
  return {
    ref: row.ref,
    replaces,
    name: row.name,
    description: row.description,
    level: row.level,
    grantedSpells: row.grantedSpells,
    choices: row.choices,
    armourTypes: row.armourTypes,
    weaponCategories: row.weaponCategories,
    ...(row.hpPerLevel > 0 ? { hpPerLevel: row.hpPerLevel } : {}),
    ...(row.attunementMax !== undefined ? { attunementMax: row.attunementMax } : {}),
    ...(row.preparedChange === null ? {} : { preparedChange: row.preparedChange }),
    options: row.options.map(featureDetail),
  };
}

/** Every language the given features' effects grant, without duplicates. */
function languagesOf(
  rows: readonly FeatureRow[],
  languages: ReadonlyMap<number, ContentChoice[]>,
): ContentChoice[] {
  return dedupeChoices(rows.flatMap((row) => languages.get(row.id) ?? []));
}

function replacedRef(owner: string | null, slug: string | null): Ref | null {
  if (slug === null) return null;
  return reference(owner, slug);
}

async function readFeatures(port: DatabasePort): Promise<FeatureRead> {
  const rows = await port.all<
    OwnedRow & {
      description: string;
      level: number | null;
      species_id: number | null;
      variant_id: number | null;
      background_id: number | null;
      class_id: number | null;
      subclass_id: number | null;
      parent_feature_id: number | null;
      prepared_change: 'short_rest_one' | null;
      replaces_slug: string | null;
      replaces_owner: string | null;
    }
  >(
    `SELECT f.id, f.slug, f.name, f.description, f.level, f.species_id,
            f.variant_id, f.background_id, f.class_id, f.subclass_id,
            f.parent_feature_id, f.prepared_change, o.slug AS owner,
            rf.slug AS replaces_slug, rfo.slug AS replaces_owner
       FROM feature f LEFT JOIN source o ON o.id = f.source_id
       LEFT JOIN feature rf ON rf.id = f.replaces_feature_id
       LEFT JOIN source rfo ON rfo.id = rf.source_id
      ORDER BY o.slug, f.slug`,
  );
  const [grantedSpells, languages, choices, armourTypes, weaponCategories, hpPerLevel, attunement] =
    await Promise.all([
      readGrantedSpells(port),
      readFeatureLanguages(port),
      readFeatureChoices(port),
      readFeatureArmourTypes(port),
      readFeatureWeaponCategories(port),
      readFeatureHpPerLevel(port),
      readFeatureAttunement(port),
    ]);

  const all: FeatureRow[] = rows.map((row) => ({
    id: row.id,
    ref: reference(row.owner, row.slug),
    name: row.name,
    description: row.description,
    level: row.level,
    speciesId: row.species_id,
    variantId: row.variant_id,
    backgroundId: row.background_id,
    classId: row.class_id,
    subclassId: row.subclass_id,
    parentId: row.parent_feature_id,
    replaces: replacedRef(row.replaces_owner, row.replaces_slug),
    grantedSpells: grantedSpells.get(row.id) ?? [],
    choices: choices.get(row.id) ?? [],
    armourTypes: armourTypes.get(row.id) ?? [],
    weaponCategories: weaponCategories.get(row.id) ?? [],
    hpPerLevel: hpPerLevel.get(row.id) ?? 0,
    attunementMax: attunement.get(row.id),
    preparedChange: row.prepared_change,
    options: [],
  }));

  const byId = new Map<number, FeatureRow>();
  for (const row of all) byId.set(row.id, row);
  for (const row of all) {
    if (row.parentId === null) continue;
    byId.get(row.parentId)?.options.push(row);
  }

  return {
    features: all.filter((row) => row.parentId === null),
    languages,
  };
}

interface ChoiceReadTables {
  choice: string;
  count: string;
  option: string;
  owner: string;
}

const FEATURE_CHOICE_TABLES: ChoiceReadTables = {
  choice: 'feature_choice',
  count: 'feature_choice_count',
  option: 'feature_choice_option',
  owner: 'feature_id',
};

const FEAT_CHOICE_TABLES: ChoiceReadTables = {
  choice: 'feat_choice',
  count: 'feat_choice_count',
  option: 'feat_choice_option',
  owner: 'feat_id',
};

async function readFeatureChoices(
  port: DatabasePort,
): Promise<Map<number, FeatureChoiceDetail[]>> {
  return readChoices(port, FEATURE_CHOICE_TABLES);
}

/** The class lists each choice names, for the ones that name several. */
async function readChoiceSpellClasses(
  port: DatabasePort,
  tables: ChoiceReadTables,
): Promise<Map<number, Ref[]>> {
  const rows = await port.all<{ choice_id: number; slug: string; owner: string | null }>(
    `SELECT l.choice_id, c.slug, o.slug AS owner
       FROM ${tables.choice}_spell_class l
       JOIN class c ON c.id = l.class_id
       LEFT JOIN source o ON o.id = c.source_id
      ORDER BY o.slug, c.slug`,
  );
  const lists = new Map<number, Ref[]>();
  for (const row of rows) appendGroup(lists, row.choice_id, reference(row.owner, row.slug));
  return lists;
}

type InvocationOpener = Pick<
  FeatureChoiceDetail,
  'invocation' | 'cantripNeeds' | 'unpreparedOnly' | 'change'
>;

/** What an invocation adds to the choice it opens. A feat's choice has none. */
async function readInvocationOpeners(
  port: DatabasePort,
  tables: ChoiceReadTables,
): Promise<Map<number, InvocationOpener>> {
  const openers = new Map<number, InvocationOpener>();
  if (tables !== FEATURE_CHOICE_TABLES) return openers;
  const rows = await port.all<{
    choice_id: number;
    slug: string;
    owner: string | null;
    cantrip_needs: CantripNeed | null;
    unprepared_only: number;
    every_rest: number;
  }>(
    `SELECT l.choice_id, i.slug, o.slug AS owner, l.cantrip_needs, l.unprepared_only,
            l.every_rest
       FROM feature_choice_invocation l
       JOIN invocation i ON i.id = l.invocation_id
       LEFT JOIN source o ON o.id = i.source_id`,
  );
  for (const row of rows) {
    const opener: InvocationOpener = { invocation: reference(row.owner, row.slug) };
    if (row.cantrip_needs !== null) opener.cantripNeeds = row.cantrip_needs;
    if (row.unprepared_only === 1) opener.unpreparedOnly = true;
    if (row.every_rest === 1) opener.change = 'short_rest_any';
    openers.set(row.choice_id, opener);
  }
  return openers;
}

function spellFilterOf(
  school: SpellSchool | null,
  lists: Ref[] | undefined,
): Pick<FeatureChoiceDetail, 'spellClasses' | 'spellSchool'> {
  return {
    ...(school === null ? {} : { spellSchool: school }),
    ...(lists === undefined ? {} : { spellClasses: lists }),
  };
}

function spellClassOf(choice: {
  class_slug: string | null;
  class_owner: string | null;
}): Pick<FeatureChoiceDetail, 'spellClass'> {
  if (choice.class_slug === null) return {};
  return { spellClass: reference(choice.class_owner, choice.class_slug) };
}

async function readFeatChoices(
  port: DatabasePort,
): Promise<Map<number, FeatureChoiceDetail[]>> {
  return readChoices(port, FEAT_CHOICE_TABLES);
}

async function readChoices(
  port: DatabasePort,
  tables: ChoiceReadTables,
): Promise<Map<number, FeatureChoiceDetail[]>> {
  const choices = await port.all<{
    id: number;
    owner_id: number;
    key: string;
    kind: string;
    choose: number;
    pool: 'class_spell' | 'spellbook' | null;
    pool_any_class: number;
    min_spell_level: number | null;
    max_spell_level: number | null;
    ability_bonus: number | null;
    ability_max: number | null;
    count_basis: 'level' | 'proficiency';
    ritual_only: number;
    change_rule: ChoiceChange | null;
    spell_school: SpellSchool | null;
    class_slug: string | null;
    class_owner: string | null;
  }>(
    `SELECT ch.id, ch.${tables.owner} AS owner_id, ch.choice_key AS key, ch.kind, ch.choose,
            ch.pool_kind AS pool, ch.pool_any_class, ch.min_spell_level, ch.max_spell_level,
            ch.ability_bonus, ch.ability_max, ch.count_basis, ch.ritual_only, ch.spell_school,
            ch.change_rule,
            c.slug AS class_slug, co.slug AS class_owner
       FROM ${tables.choice} ch
       LEFT JOIN class c ON c.id = ch.spell_class_id
       LEFT JOIN source co ON co.id = c.source_id
      ORDER BY ch.choice_key`,
  );
  const counts = await port.all<{ choice_id: number; level: number; count: number }>(
    `SELECT choice_id, level, count FROM ${tables.count} ORDER BY level`,
  );
  const options = await readChoiceOptions(port, tables);
  const spellClasses = await readChoiceSpellClasses(port, tables);
  const openers = await readInvocationOpeners(port, tables);

  const byOwner = new Map<number, FeatureChoiceDetail[]>();
  for (const choice of choices) {
    appendGroup(byOwner, choice.owner_id, {
      key: choice.key,
      kind: choice.kind,
      choose: choice.choose,
      counts: counts
        .filter((entry) => entry.choice_id === choice.id)
        .map((entry) => ({ level: entry.level, count: entry.count })),
      options: options.get(choice.id) ?? [],
      pool: choice.pool_any_class === 1 ? 'any_class' : choice.pool,
      ...spellClassOf(choice),
      ...spellFilterOf(choice.spell_school, spellClasses.get(choice.id)),
      minSpellLevel: choice.min_spell_level,
      maxSpellLevel: choice.max_spell_level,
      abilityBonus: choice.ability_bonus,
      abilityMax: choice.ability_max,
      countBasis: choice.count_basis,
      ritualOnly: choice.ritual_only === 1,
      change: choice.change_rule,
      ...openers.get(choice.id),
    });
  }
  return byOwner;
}

async function readChoiceOptions(
  port: DatabasePort,
  tables: ChoiceReadTables,
): Promise<Map<number, FeatureChoiceOption[]>> {
  const rows = await port.all<{
    choice_id: number;
    skill_slug: string | null;
    skill_name: string | null;
    skill_owner: string | null;
    tool_slug: string | null;
    tool_name: string | null;
    tool_owner: string | null;
    language_slug: string | null;
    language_name: string | null;
    language_owner: string | null;
    feat_slug: string | null;
    feat_name: string | null;
    feat_owner: string | null;
    spell_slug: string | null;
    spell_name: string | null;
    spell_owner: string | null;
    ability_code: AbilityCode | null;
    option_feature_slug: string | null;
    option_feature_name: string | null;
    option_feature_owner: string | null;
    option_feature_description: string | null;
    invocation_slug: string | null;
    invocation_name: string | null;
    invocation_owner: string | null;
    invocation_repeatable: number | null;
    metamagic_slug: string | null;
    metamagic_name: string | null;
    metamagic_owner: string | null;
    metamagic_description: string | null;
    metamagic_cost: number | null;
    option_text: string | null;
  }>(
    `SELECT o.choice_id,
            s.slug AS skill_slug, s.name AS skill_name, so.slug AS skill_owner,
            t.slug AS tool_slug, t.name AS tool_name, too.slug AS tool_owner,
            l.slug AS language_slug, l.name AS language_name, lo.slug AS language_owner,
            ft.slug AS feat_slug, ft.name AS feat_name, fto.slug AS feat_owner,
            sp.slug AS spell_slug, sp.name AS spell_name, spo.slug AS spell_owner,
            ab.code AS ability_code,
            of.slug AS option_feature_slug, of.name AS option_feature_name,
            ofo.slug AS option_feature_owner, of.description AS option_feature_description,
            inv.slug AS invocation_slug, inv.name AS invocation_name,
            inv.repeatable AS invocation_repeatable,
            invo.slug AS invocation_owner,
            mm.slug AS metamagic_slug, mm.name AS metamagic_name,
            mmo.slug AS metamagic_owner, mm.description AS metamagic_description,
            mm.cost AS metamagic_cost,
            o.option_text
       FROM ${tables.option} o
       LEFT JOIN skill s ON s.id = o.skill_id
       LEFT JOIN source so ON so.id = s.source_id
       LEFT JOIN tool t ON t.id = o.tool_id
       LEFT JOIN source too ON too.id = t.source_id
       LEFT JOIN language l ON l.id = o.language_id
       LEFT JOIN source lo ON lo.id = l.source_id
       LEFT JOIN feat ft ON ft.id = o.feat_id
       LEFT JOIN source fto ON fto.id = ft.source_id
       LEFT JOIN spell sp ON sp.id = o.spell_id
       LEFT JOIN source spo ON spo.id = sp.source_id
       LEFT JOIN ability ab ON ab.id = o.ability_id
       LEFT JOIN feature of ON of.id = o.option_feature_id
       LEFT JOIN source ofo ON ofo.id = of.source_id
       LEFT JOIN invocation inv ON inv.id = o.invocation_id
       LEFT JOIN source invo ON invo.id = inv.source_id
       LEFT JOIN metamagic mm ON mm.id = o.metamagic_id
       LEFT JOIN source mmo ON mmo.id = mm.source_id
      ORDER BY o.choice_id, o.option_no`,
  );
  const byChoice = new Map<number, FeatureChoiceOption[]>();
  for (const row of rows) {
    appendGroup(byChoice, row.choice_id, choiceOption(row));
  }
  for (const row of await ownOptions(port, tables)) {
    appendGroup(byChoice, row.choice_id, {
      kind: row.kind,
      ref: reference(row.owner, row.slug),
      name: row.name,
      description: row.description,
      text: null,
      ...extra(row),
    });
  }
  return byChoice;
}

function extra({ kind, repeatable, cost }: OwnOption) {
  if (kind === 'invocation') return { repeatable: repeatable === 1 };
  if (kind === 'metamagic') return { cost };
  return {};
}

interface OwnOption {
  choice_id: number;
  kind: 'invocation' | 'metamagic' | 'origin_feat';
  slug: string;
  name: string;
  owner: string;
  description: string | null;
  repeatable: number | null;
  cost: number | null;
}

/** A choice that lists every invocation its packs have means any invocation,
 *  so the ones the player wrote are offered after them. The same goes for
 *  metamagics and for the feats of a category. A choice that leaves one out
 *  offers only what it lists. A feat a single feature leads to belongs to that
 *  class alone, so it is neither missed nor offered. */
async function ownOptions(port: DatabasePort, tables: ChoiceReadTables) {
  return port.all<OwnOption>(
    `WITH pool AS (
       SELECT 'invocation' AS kind, id, source_id, slug, name, NULL AS description,
              repeatable, NULL AS cost
         FROM invocation
       UNION ALL
       SELECT 'metamagic', id, source_id, slug, name, description, NULL, cost FROM metamagic
       UNION ALL
       SELECT CASE k.code WHEN 'origin' THEN 'origin_feat' ELSE 'fighting_style' END,
              f.id, f.source_id, f.slug, f.name, NULL, NULL, NULL
         FROM feat f
         JOIN feat_category k ON k.id = f.category_id
        WHERE k.code IN ('origin', 'fighting_style')
          AND (SELECT COUNT(*) FROM feat_prereq_feature_option q WHERE q.feat_id = f.id) <> 1
     ),
     listed AS (
       SELECT o.choice_id, c.kind, p.id, p.source_id
         FROM ${tables.option} o
         JOIN ${tables.choice} c ON c.id = o.choice_id
         JOIN pool p ON p.kind = c.kind
          AND p.id = COALESCE(o.invocation_id, o.metamagic_id, o.feat_id)
     )
     SELECT c.id AS choice_id,
            CASE c.kind WHEN 'fighting_style' THEN 'origin_feat' ELSE c.kind END AS kind,
            p.slug, p.name, s.slug AS owner, p.description, p.repeatable, p.cost
       FROM ${tables.choice} c
       JOIN pool p ON p.kind = c.kind
       JOIN source s ON s.id = p.source_id
      WHERE s.is_own = 1
        AND EXISTS (SELECT 1 FROM listed l WHERE l.choice_id = c.id)
        AND NOT EXISTS (SELECT 1 FROM listed l WHERE l.choice_id = c.id AND l.id = p.id)
        AND NOT EXISTS (
          SELECT 1 FROM pool missing
           WHERE missing.kind = c.kind
             AND missing.source_id IN (SELECT l.source_id FROM listed l WHERE l.choice_id = c.id)
             AND missing.id NOT IN (SELECT l.id FROM listed l WHERE l.choice_id = c.id))
      ORDER BY c.id, p.name`,
  );
}

function choiceOption(row: {
  skill_slug: string | null;
  skill_name: string | null;
  skill_owner: string | null;
  tool_slug: string | null;
  tool_name: string | null;
  tool_owner: string | null;
  language_slug: string | null;
  language_name: string | null;
  language_owner: string | null;
  feat_slug: string | null;
  feat_name: string | null;
  feat_owner: string | null;
  spell_slug: string | null;
  spell_name: string | null;
  spell_owner: string | null;
  ability_code: AbilityCode | null;
  option_feature_slug: string | null;
  option_feature_name: string | null;
  option_feature_owner: string | null;
  option_feature_description: string | null;
  invocation_slug: string | null;
  invocation_name: string | null;
  invocation_owner: string | null;
  invocation_repeatable: number | null;
  metamagic_slug: string | null;
  metamagic_name: string | null;
  metamagic_owner: string | null;
  metamagic_description: string | null;
  metamagic_cost: number | null;
  option_text: string | null;
}): FeatureChoiceOption {
  if (row.skill_slug !== null) {
    return {
      kind: 'skill',
      ref: reference(row.skill_owner, row.skill_slug),
      name: row.skill_name ?? row.skill_slug,
      description: null,
      text: null,
    };
  }
  if (row.tool_slug !== null) {
    return {
      kind: 'tool',
      ref: reference(row.tool_owner, row.tool_slug),
      name: row.tool_name ?? row.tool_slug,
      description: null,
      text: null,
    };
  }
  if (row.language_slug !== null) {
    return {
      kind: 'language',
      ref: reference(row.language_owner, row.language_slug),
      name: row.language_name ?? row.language_slug,
      description: null,
      text: null,
    };
  }
  if (row.feat_slug !== null) {
    return {
      kind: 'origin_feat',
      ref: reference(row.feat_owner, row.feat_slug),
      name: row.feat_name ?? row.feat_slug,
      description: null,
      text: null,
    };
  }
  if (row.spell_slug !== null) {
    return {
      kind: 'spell',
      ref: reference(row.spell_owner, row.spell_slug),
      name: row.spell_name ?? row.spell_slug,
      description: null,
      text: null,
    };
  }
  if (row.ability_code !== null) {
    return {
      kind: 'ability',
      ref: row.ability_code,
      name: row.ability_code,
      description: null,
      text: null,
    };
  }
  if (row.option_feature_slug !== null && row.option_feature_name !== null) {
    return {
      kind: 'feature_option',
      ref: reference(row.option_feature_owner, row.option_feature_slug),
      name: row.option_feature_name,
      description: row.option_feature_description,
      text: null,
    };
  }
  if (row.invocation_slug !== null && row.invocation_name !== null) {
    return {
      kind: 'invocation',
      ref: reference(row.invocation_owner, row.invocation_slug),
      name: row.invocation_name,
      description: null,
      text: null,
      repeatable: row.invocation_repeatable === 1,
    };
  }
  if (row.metamagic_slug !== null && row.metamagic_name !== null) {
    return {
      kind: 'metamagic',
      ref: reference(row.metamagic_owner, row.metamagic_slug),
      name: row.metamagic_name,
      description: row.metamagic_description,
      text: null,
      cost: row.metamagic_cost,
    };
  }
  return {
    kind: 'text',
    ref: null,
    name: row.option_text ?? '',
    description: null,
    text: row.option_text,
  };
}

async function readFeatureArmourTypes(
  port: DatabasePort,
): Promise<Map<number, ArmourType[]>> {
  const rows = await port.all<{ feature_id: number; armour_type: ArmourType }>(
    'SELECT feature_id, armour_type FROM feature_armour_type ORDER BY armour_type',
  );
  const types = new Map<number, ArmourType[]>();
  for (const row of rows) appendGroup(types, row.feature_id, row.armour_type);
  return types;
}

async function readFeatureWeaponCategories(
  port: DatabasePort,
): Promise<Map<number, WeaponCategory[]>> {
  const rows = await port.all<{ feature_id: number; category: WeaponCategory }>(
    'SELECT feature_id, category FROM feature_weapon_category ORDER BY category',
  );
  const categories = new Map<number, WeaponCategory[]>();
  for (const row of rows) appendGroup(categories, row.feature_id, row.category);
  return categories;
}

async function readGrantedSpells(
  port: DatabasePort,
): Promise<Map<number, GrantedSpellChoice[]>> {
  const rows = await port.all<
    OwnedRow & {
      feature_id: number;
      grantLevel: number | null;
      replaceable: number;
      swap_slug: string | null;
      swap_owner: string | null;
    }
  >(
    `SELECT gs.feature_id, s.slug, s.name, gs.grant_level AS grantLevel,
            gs.replaceable, o.slug AS owner, c.slug AS swap_slug, co.slug AS swap_owner
       FROM granted_spell gs
       JOIN spell s ON s.id = gs.spell_id
       LEFT JOIN source o ON o.id = s.source_id
       LEFT JOIN class c ON c.id = gs.swap_class_id
       LEFT JOIN source co ON co.id = c.source_id
      ORDER BY o.slug, s.slug`,
  );
  const grants = new Map<number, GrantedSpellChoice[]>();
  for (const row of rows) {
    appendGroup(grants, row.feature_id, {
      spell: reference(row.owner, row.slug),
      name: row.name,
      grantLevel: row.grantLevel,
      replaceable: row.replaceable === 1,
      ...(row.swap_slug === null
        ? {}
        : { swapClass: reference(row.swap_owner, row.swap_slug) }),
    });
  }
  return grants;
}

/** The hit points per level a feat or an item's effects add, by owner id. The
 *  statement names the owner table, so each reader says which one it means. */
async function readHpPerLevel(port: DatabasePort, sql: string): Promise<Map<number, number>> {
  const rows = await port.all<{ owner_id: number; per_level: number }>(sql);
  return new Map(rows.map((row) => [row.owner_id, row.per_level]));
}

function hpPerLevelOf(amounts: ReadonlyMap<number, number>, id: number): { hpPerLevel?: number } {
  const amount = amounts.get(id) ?? 0;
  if (amount === 0) return {};
  return { hpPerLevel: amount };
}

async function readFeatureHpPerLevel(port: DatabasePort): Promise<Map<number, number>> {
  const rows = await port.all<{ feature_id: number; per_level: number }>(
    `SELECT fe.feature_id, SUM(h.per_level) AS per_level
       FROM feature_effect fe
       JOIN effect_hp_max h ON h.effect_id = fe.effect_id
      GROUP BY fe.feature_id`,
  );
  return new Map(rows.map((row) => [row.feature_id, row.per_level]));
}

/** The magic items a feature lets its owner attune to, by feature id. */
async function readFeatureAttunement(port: DatabasePort): Promise<Map<number, number>> {
  const rows = await port.all<{ feature_id: number; max_items: number }>(
    `SELECT fe.feature_id, MAX(a.max_items) AS max_items
       FROM feature_effect fe
       JOIN effect_attunement a ON a.effect_id = fe.effect_id
      GROUP BY fe.feature_id`,
  );
  return new Map(rows.map((row) => [row.feature_id, row.max_items]));
}

async function readFeatureLanguages(
  port: DatabasePort,
): Promise<Map<number, ContentChoice[]>> {
  const rows = await port.all<OwnedRow & { feature_id: number }>(
    `SELECT fe.feature_id, l.slug, l.name, o.slug AS owner
       FROM feature_effect fe
       JOIN effect_language el ON el.effect_id = fe.effect_id
       JOIN language l ON l.id = el.language_id
       LEFT JOIN source o ON o.id = l.source_id
      ORDER BY o.slug, l.slug`,
  );
  const languages = new Map<number, ContentChoice[]>();
  for (const row of rows) {
    appendGroup(languages, row.feature_id, contentChoice(row));
  }
  return languages;
}

// ---- Backgrounds ----

async function backgroundDetails(
  port: DatabasePort,
  features: readonly FeatureRow[],
  languages: ReadonlyMap<number, ContentChoice[]>,
): Promise<BackgroundDetail[]> {
  const backgroundRows = await port.all<OwnedRow>(
    `SELECT b.id, b.slug, b.name, o.slug AS owner
       FROM background b LEFT JOIN source o ON o.id = b.source_id
      ORDER BY b.name COLLATE NOCASE, o.slug, b.slug`,
  );
  const abilityRows = await port.all<{
    background_id: number;
    code: BackgroundDetail['abilities'][number];
  }>(
    `SELECT ba.background_id, a.code
       FROM background_ability ba JOIN ability a ON a.id = ba.ability_id
      ORDER BY a.id`,
  );
  const featRows = await port.all<OwnedRow & { background_id: number; description: string }>(
    `SELECT f.slug, f.name, f.description, bof.background_id, o.slug AS owner
       FROM background_origin_feat bof
       JOIN feat f ON f.id = bof.feat_id
       LEFT JOIN source o ON o.id = f.source_id
      ORDER BY f.name COLLATE NOCASE, o.slug, f.slug`,
  );
  const skillRows = await port.all<OwnedRow & { background_id: number }>(
    `SELECT s.slug, s.name, bs.background_id, o.slug AS owner
       FROM background_skill bs
       JOIN skill s ON s.id = bs.skill_id
       LEFT JOIN source o ON o.id = s.source_id
      ORDER BY s.name COLLATE NOCASE, o.slug, s.slug`,
  );
  const toolRows = await port.all<OwnedRow & { background_id: number }>(
    `SELECT t.slug, t.name, bt.background_id, o.slug AS owner
       FROM background_tool bt
       JOIN tool t ON t.id = bt.tool_id
       LEFT JOIN source o ON o.id = t.source_id
      ORDER BY t.name COLLATE NOCASE, o.slug, t.slug`,
  );
  const toolChoiceRows = await port.all<ChoiceRow>(
    `SELECT c.background_id AS owner_id, r.choose, t.slug, t.name, o.slug AS owner
       FROM background_tool_choice c
       JOIN background_tool_choice_rule r ON r.background_id = c.background_id
       JOIN tool t ON t.id = c.tool_id
       LEFT JOIN source o ON o.id = t.source_id
      ORDER BY t.name COLLATE NOCASE, o.slug, t.slug`,
  );

  return backgroundRows.map((row) => {
    const abilities: BackgroundDetail['abilities'] = [];
    for (const ability of abilityRows) {
      if (ability.background_id === row.id) abilities.push(ability.code);
    }
    const originFeats: ContentChoice[] = [];
    for (const feat of featRows) {
      if (feat.background_id !== row.id) continue;
      originFeats.push({ ...contentChoice(feat), description: feat.description });
    }
    const owned = features.filter((entry) => entry.backgroundId === row.id);
    return {
      ref: reference(row.owner, row.slug),
      name: row.name,
      abilities,
      originFeats,
      skills: skillRows
        .filter((entry) => entry.background_id === row.id)
        .map(contentChoice),
      tools: toolRows.filter((entry) => entry.background_id === row.id).map(contentChoice),
      toolChoice: choiceOf(toolChoiceRows, row.id),
      features: owned.map(featureDetail),
      languages: languagesOf(owned, languages),
    };
  });
}

// ---- Items ----

interface ItemRow extends OwnedRow {
  weight: number;
  costCp: number;
  requiresAttunement: number;
  description: string | null;
  armourType: ArmourType | null;
  baseAc: number | null;
  maxDexBonus: number | null;
  stealthDisadvantage: number | null;
  strength: number | null;
  ammunition: number;
}

async function listItems(port: DatabasePort): Promise<ItemDetail[]> {
  const rows = await port.all<ItemRow>(
    `SELECT i.id, i.slug, i.name, i.weight, i.cost_cp AS costCp,
            i.requires_attunement AS requiresAttunement, i.description,
            o.slug AS owner,
            a.armour_type AS armourType, a.base_ac AS baseAc,
            a.max_dex_bonus AS maxDexBonus,
            a.stealth_disadvantage AS stealthDisadvantage, a.strength,
            am.item_id IS NOT NULL AS ammunition
       FROM item i
       LEFT JOIN source o ON o.id = i.source_id
       LEFT JOIN armour a ON a.item_id = i.id
       LEFT JOIN ammunition am ON am.item_id = i.id
      ORDER BY i.name COLLATE NOCASE, o.slug, i.slug`,
  );
  const weapons = await readWeapons(port);
  const hpPerLevel = await readHpPerLevel(
    port,
    'SELECT ie.item_id AS owner_id, SUM(h.per_level) AS per_level FROM item_effect ie JOIN effect_hp_max h ON h.effect_id = ie.effect_id GROUP BY ie.item_id',
  );

  return rows.map((row) => ({
    ref: reference(row.owner, row.slug),
    name: row.name,
    weight: row.weight,
    costCp: row.costCp,
    requiresAttunement: row.requiresAttunement === 1,
    ammunition: row.ammunition === 1,
    description: row.description,
    weapon: weapons.get(row.id) ?? null,
    armour: armourChoice(row),
    ...hpPerLevelOf(hpPerLevel, row.id),
  }));
}

function armourChoice(row: ItemRow): ArmourChoice | null {
  if (row.armourType === null || row.baseAc === null) return null;
  return {
    type: row.armourType,
    baseAc: row.baseAc,
    maxDexBonus: row.maxDexBonus,
    stealthDisadvantage: row.stealthDisadvantage === 1,
    ...(row.strength === null ? {} : { strength: row.strength }),
  };
}

// ---- Weapons ----

interface WeaponRow extends OwnedRow {
  item_id: number;
  category: WeaponCategory;
  damageDice: string;
  damageType: string;
  mastery: MasteryProperty | null;
}

async function readWeaponProperties(port: DatabasePort): Promise<Map<number, WeaponProperty[]>> {
  const rows = await port.all<{ item_id: number; code: WeaponProperty }>(
    `SELECT m.item_id, p.code
       FROM weapon_property_map m
       JOIN weapon_property p ON p.id = m.property_id
      ORDER BY p.code`,
  );
  const properties = new Map<number, WeaponProperty[]>();
  for (const row of rows) appendGroup(properties, row.item_id, row.code);
  return properties;
}

async function readWeapons(
  port: DatabasePort,
  categories?: readonly WeaponCategory[],
): Promise<Map<number, WeaponChoice>> {
  if (categories !== undefined && categories.length === 0) return new Map();
  // Categories are only given for Weapon Mastery, which picks a kind of weapon:
  // a magic weapon is one item, not a kind.
  const masteryFilter =
    categories === undefined
      ? ''
      : `WHERE wc.code IN (${placeholders(categories.length)}) AND i.is_magical_item = 0`;
  const rows = await port.all<WeaponRow>(
    `SELECT w.item_id, i.slug, i.name, o.slug AS owner, wc.code AS category,
            w.damage_dice AS damageDice, dt.slug AS damageType, mp.code AS mastery
       FROM weapon w
       JOIN item i ON i.id = w.item_id
       JOIN weapon_category wc ON wc.id = w.category_id
       JOIN damage_type dt ON dt.id = w.damage_type_id
       LEFT JOIN mastery_property mp ON mp.id = w.mastery_property_id
       LEFT JOIN source o ON o.id = i.source_id
       ${masteryFilter}
      ORDER BY i.name COLLATE NOCASE, o.slug, i.slug`,
    categories ?? [],
  );
  const properties = await readWeaponProperties(port);
  const weapons = new Map<number, WeaponChoice>();
  for (const row of rows) {
    weapons.set(row.item_id, {
      ref: reference(row.owner, row.slug),
      name: row.name,
      category: row.category,
      damageDice: row.damageDice,
      damageType: row.damageType,
      properties: properties.get(row.item_id) ?? [],
      mastery: row.mastery,
    });
  }
  return weapons;
}

// ---- Feats ----

async function listFeats(port: DatabasePort): Promise<FeatChoice[]> {
  const rows = await port.all<OwnedRow & {
    category: FeatCategory;
    description: string;
    min_level: number | null;
    repeatable: number;
    ability_prereq_mode: 'all' | 'any';
    prereq_text: string | null;
  }>(
    `SELECT f.id, f.slug, f.name, f.description, fc.code AS category,
            f.min_level, f.repeatable, f.ability_prereq_mode, f.prereq_text, o.slug AS owner
       FROM feat f
       JOIN feat_category fc ON fc.id = f.category_id
       LEFT JOIN source o ON o.id = f.source_id
      ORDER BY f.name COLLATE NOCASE, o.slug, f.slug`,
  );
  const prereqRows = await port.all<{
    feat_id: number;
    ability: AbilityCode;
    minScore: number;
  }>(
    `SELECT fp.feat_id, a.code AS ability, fp.min_score AS minScore
       FROM feat_ability_prereq fp
       JOIN ability a ON a.id = fp.ability_id
      ORDER BY a.id`,
  );
  const featurePrereqRows = await port.all<{
    feat_id: number;
    group_no: number;
    choose: number;
    slug: string;
    name: string;
    owner: string | null;
  }>(
    `SELECT g.feat_id, g.group_no, g.choose, f.slug, f.name, o.slug AS owner
       FROM feat_prereq_feature_group g
       JOIN feat_prereq_feature_option r ON r.feat_id = g.feat_id AND r.group_no = g.group_no
       JOIN feature f ON f.id = r.feature_id
       LEFT JOIN source o ON o.id = f.source_id
      ORDER BY g.feat_id, g.group_no, o.slug, f.slug`,
  );

  const featChoices = await readFeatChoices(port);
  const hpPerLevel = await readHpPerLevel(
    port,
    'SELECT fe.feat_id AS owner_id, SUM(h.per_level) AS per_level FROM feat_effect fe JOIN effect_hp_max h ON h.effect_id = fe.effect_id GROUP BY fe.feat_id',
  );

  return rows.map((row) => {
    const choices = featChoices.get(row.id) ?? [];
    return {
      ref: reference(row.owner, row.slug),
      name: row.name,
      description: row.description,
      category: row.category,
      prerequisites: prereqRows
        .filter((entry) => entry.feat_id === row.id)
        .map((entry) => ({ ability: entry.ability, minScore: entry.minScore })),
      ...(row.ability_prereq_mode === 'any' ? { prerequisiteMode: 'any' as const } : {}),
      minLevel: row.min_level,
      repeatable: row.repeatable === 1,
      featurePrereqs: featurePrereqsFor(featurePrereqRows, row.id),
      prereqText: row.prereq_text,
      ...(choices.length > 0 ? { choices } : {}),
      ...hpPerLevelOf(hpPerLevel, row.id),
    };
  });
}

function featurePrereqsFor(
  rows: readonly {
    feat_id: number;
    group_no: number;
    choose: number;
    slug: string;
    name: string;
    owner: string | null;
  }[],
  featId: number,
): { choose: number; from: ContentChoice[] }[] {
  const groups = new Map<number, { choose: number; from: ContentChoice[] }>();
  for (const row of rows) {
    if (row.feat_id !== featId) continue;
    const group = groups.get(row.group_no);
    const choice = { ref: reference(row.owner, row.slug), name: row.name };
    if (group === undefined) {
      groups.set(row.group_no, { choose: row.choose, from: [choice] });
      continue;
    }
    group.from.push(choice);
  }
  return [...groups.values()];
}

// ---- One class's own options ----

export async function listClassOptions(
  port: DatabasePort,
  classRef: Ref,
): Promise<ClassOptions> {
  const resolution = await resolveReference(port, 'class', classRef, null);
  if (!resolution.found) return { feats: [], spells: [], weapons: [], invocations: [] };

  const [feats, spells, categoryRows, requirements, invocations, poolRows] = await Promise.all([
    listFeats(port),
    readClassSpells(port, resolution.id),
    port.all<{ code: WeaponCategory }>(
      `SELECT wc.code
         FROM class_weapon_category cwc
         JOIN weapon_category wc ON wc.id = cwc.category_id
        WHERE cwc.class_id = ?
        ORDER BY wc.code`,
      [resolution.id],
    ),
    readMasteryRequirements(port, resolution.id),
    listInvocations(port),
    port.all<{ level: number; slug: string; owner: string | null }>(
      `SELECT p.class_level AS level, c.slug, o.slug AS owner
         FROM class_prepared_pool p
         JOIN class c ON c.id = p.pool_class_id
         LEFT JOIN source o ON o.id = c.source_id
        WHERE p.class_id = ?
        ORDER BY p.class_level, o.slug, c.slug`,
      [resolution.id],
    ),
  ]);
  const weapons = [...(await readWeapons(
    port,
    categoryRows.map((row) => row.code),
  )).values()].filter((weapon) => masteryEligible(weapon, requirements));
  return {
    feats,
    spells,
    weapons,
    invocations,
    preparedPool: poolRows.map((row) => ({
      level: row.level,
      classRef: reference(row.owner, row.slug),
    })),
  };
}

async function listInvocations(port: DatabasePort): Promise<InvocationChoice[]> {
  const rows = await port.all<{
    id: number;
    slug: string;
    name: string;
    description: string;
    min_level: number;
    repeatable: number;
    owner: string | null;
  }>(
    `SELECT i.id, i.slug, i.name, i.description, i.min_level, i.repeatable,
            o.slug AS owner
       FROM invocation i LEFT JOIN source o ON o.id = i.source_id
      ORDER BY i.name COLLATE NOCASE, o.slug, i.slug`,
  );
  const choices: InvocationChoice[] = [];
  for (const row of rows) {
    choices.push({
      ref: reference(row.owner, row.slug),
      name: row.name,
      description: row.description,
      minLevel: row.min_level,
      repeatable: row.repeatable === 1,
      featurePrereqs: await invocationRefs(port, row.id, 'invocation_prereq_feature', 'feature', 'feature_id'),
      invocationPrereqs: await invocationRefs(
        port,
        row.id,
        'invocation_prereq_invocation',
        'invocation',
        'required_invocation_id',
      ),
      subclassPrereqs: await invocationRefs(
        port,
        row.id,
        'invocation_prereq_subclass',
        'subclass',
        'subclass_id',
      ),
      effects: await invocationRefs(port, row.id, 'invocation_effect', 'effect', 'effect_id'),
    });
  }
  return choices;
}

async function invocationRefs(
  port: DatabasePort,
  invocationId: number,
  junction: string,
  table: 'feature' | 'invocation' | 'subclass' | 'effect',
  column: string,
): Promise<ContentChoice[]> {
  const rows = await port.all<OwnedRow>(
    `SELECT t.slug, t.name, o.slug AS owner
       FROM "${junction}" j
       JOIN "${table}" t ON t.id = j."${column}"
       LEFT JOIN source o ON o.id = t.source_id
      WHERE j.invocation_id = ?
      ORDER BY o.slug, t.slug`,
    [invocationId],
  );
  return rows.map(contentChoice);
}

/** A property requirement is a list of alternatives: Finesse OR Light. */
async function readMasteryRequirements(
  port: DatabasePort,
  classId: number,
): Promise<Map<WeaponCategory, Set<WeaponProperty>>> {
  const rows = await port.all<{ category: WeaponCategory; property: WeaponProperty }>(
    `SELECT wc.code AS category, wp.code AS property
       FROM class_mastery_property_requirement r
       JOIN weapon_category wc ON wc.id = r.category_id
       JOIN weapon_property wp ON wp.id = r.property_id
      WHERE r.class_id = ?
      ORDER BY wc.code, wp.code`,
    [classId],
  );
  const requirements = new Map<WeaponCategory, Set<WeaponProperty>>();
  for (const row of rows) {
    const properties = requirements.get(row.category);
    if (properties === undefined) {
      requirements.set(row.category, new Set([row.property]));
      continue;
    }
    properties.add(row.property);
  }
  return requirements;
}

function masteryEligible(
  weapon: WeaponChoice,
  requirements: ReadonlyMap<WeaponCategory, ReadonlySet<WeaponProperty>>,
): boolean {
  const required = requirements.get(weapon.category);
  if (required === undefined) return true;
  return weapon.properties.some((property) => required.has(property));
}

interface SpellRow extends OwnedRow {
  level: number;
  school: SpellSchool;
  ritual: number;
  concentration: number;
  castingTime: string;
  range: string;
  duration: string;
  verbal: number;
  somatic: number;
  material: number;
  description: string | null;
  dealsDamage: number;
  attackRoll: number;
}

function spellChoice(row: SpellRow): SpellChoice {
  return {
    ref: reference(row.owner, row.slug),
    name: row.name,
    level: row.level,
    school: row.school,
    ritual: row.ritual === 1,
    concentration: row.concentration === 1,
    castingTime: row.castingTime,
    range: row.range,
    duration: row.duration,
    components: componentText(row),
    description: row.description,
    dealsDamage: row.dealsDamage === 1,
    attackRoll: row.attackRoll === 1,
  };
}

function componentText(row: SpellRow): string {
  const parts: string[] = [];
  if (row.verbal === 1) parts.push('V');
  if (row.somatic === 1) parts.push('S');
  if (row.material === 1) parts.push('M');
  return parts.join(', ');
}

async function readClassSpells(port: DatabasePort, classId: number): Promise<SpellChoice[]> {
  const rows = await port.all<SpellRow>(
    `SELECT s.slug, s.name, s.spell_level AS level, s.school, s.ritual,
            s.concentration, s.casting_time AS castingTime,
            s.spell_range AS range, s.duration, s.verbal, s.somatic,
            s.material, s.description, o.slug AS owner,
            EXISTS (SELECT 1 FROM spell_damage d WHERE d.spell_id = s.id) AS dealsDamage,
            EXISTS (SELECT 1 FROM spell_attack a WHERE a.spell_id = s.id) AS attackRoll
       FROM class_spell cs
       JOIN spell s ON s.id = cs.spell_id
       LEFT JOIN source o ON o.id = s.source_id
      WHERE cs.class_id = ?
      ORDER BY s.spell_level, o.slug, s.slug`,
    [classId],
  );
  return rows.map(spellChoice);
}

// ---- One species' traits ----

export async function getSpeciesDetail(
  port: DatabasePort,
  speciesRef: Ref,
): Promise<SpeciesDetail | null> {
  const resolution = await resolveReference(port, 'species', speciesRef, null);
  if (!resolution.found) return null;

  const species = await port.get<OwnedRow & { size: SpeciesSize; speed: number }>(
    `SELECT s.id, s.slug, s.name, s.size, s.speed, o.slug AS owner
       FROM species s LEFT JOIN source o ON o.id = s.source_id
      WHERE s.id = ?`,
    [resolution.id],
  );
  if (species === undefined) return null;

  const variantRows = await port.all<OwnedRow & { variant_kind: VariantKind }>(
    `SELECT v.id, v.slug, v.name, v.variant_kind, o.slug AS owner
       FROM species_variant v LEFT JOIN source o ON o.id = v.source_id
      WHERE v.species_id = ?
      ORDER BY v.name COLLATE NOCASE, o.slug, v.slug`,
    [species.id],
  );
  const { features, languages } = await readFeatures(port);
  const own = features.filter((row) => row.speciesId === species.id);
  const variantIds = new Set(variantRows.map((row) => row.id));
  const variantFeatures = features.filter(
    (row) => row.variantId !== null && variantIds.has(row.variantId),
  );

  const variants: SpeciesVariantDetail[] = variantRows.map((variant) => ({
    ref: reference(variant.owner, variant.slug),
    name: variant.name,
    kind: variant.variant_kind,
    features: features
      .filter((row) => row.variantId === variant.id)
      .map(featureDetail),
  }));

  return {
    ref: reference(species.owner, species.slug),
    name: species.name,
    size: species.size,
    speed: species.speed,
    features: own.map(featureDetail),
    languages: languagesOf([...own, ...variantFeatures], languages),
    variants,
  };
}

// ---- Starting equipment ----

interface StartingOptionRow {
  id: number;
  slug: string;
  name: string;
  owner: string;
  class_slug: string | null;
  class_owner: string | null;
  background_slug: string | null;
  background_owner: string | null;
}

interface StartingEntryRow {
  option_id: number;
  entry_no: number;
  quantity: number | null;
  money_cp: number | null;
  choose: number | null;
  item_slug: string | null;
  item_owner: string | null;
  item_name: string | null;
}

interface StartingPoolRow {
  option_id: number;
  entry_no: number;
  slug: string;
  name: string;
  owner: string | null;
}

/** Packages are content, so a homebrew class gets one through the pack file
 *  alone. The character keeps the option refs and the resolved items. */
async function listStartingEquipment(
  port: DatabasePort,
): Promise<StartingEquipmentDetail[]> {
  const options = await port.all<StartingOptionRow>(
    `SELECT o.id, o.slug, o.name, os.slug AS owner,
            c.slug AS class_slug, co.slug AS class_owner,
            b.slug AS background_slug, bo.slug AS background_owner
       FROM starting_equipment_option o
       JOIN source os ON os.id = o.source_id
       LEFT JOIN class c ON c.id = o.class_id
       LEFT JOIN source co ON co.id = c.source_id
       LEFT JOIN background b ON b.id = o.background_id
       LEFT JOIN source bo ON bo.id = b.source_id
      ORDER BY os.slug, o.option_no, o.slug`,
  );
  const entries = await port.all<StartingEntryRow>(
    `SELECT e.option_id, e.entry_no, e.quantity, e.money_cp, e.choose,
            i.slug AS item_slug, io.slug AS item_owner, i.name AS item_name
       FROM starting_equipment_entry e
       LEFT JOIN item i ON i.id = e.item_id
       LEFT JOIN source io ON io.id = i.source_id
      ORDER BY e.option_id, e.entry_no`,
  );
  const pool = await port.all<StartingPoolRow>(
    `SELECT c.option_id, c.entry_no, i.slug, i.name, io.slug AS owner
       FROM starting_equipment_choice_option c
       JOIN item i ON i.id = c.item_id
       LEFT JOIN source io ON io.id = i.source_id
      ORDER BY c.option_id, c.entry_no, io.slug, i.slug`,
  );

  return options.map((row) => ({
    ref: reference(row.owner, row.slug),
    name: row.name,
    ownerKind: row.class_slug === null ? 'background' : 'class',
    owner: ownerRef(row),
    entries: entries
      .filter((entry) => entry.option_id === row.id)
      .map((entry) => startingEntry(entry, pool))
      .filter((entry): entry is StartingEquipmentEntry => entry !== null),
  }));
}

function ownerRef(row: StartingOptionRow): Ref {
  if (row.class_slug === null) {
    return reference(row.background_owner, row.background_slug ?? '');
  }
  return reference(row.class_owner, row.class_slug);
}

function startingEntry(
  row: StartingEntryRow,
  pool: readonly StartingPoolRow[],
): StartingEquipmentEntry | null {
  if (row.choose !== null) {
    return {
      entryNo: row.entry_no,
      kind: 'choice',
      item: null,
      name: null,
      quantity: row.choose,
      moneyCp: null,
      from: pool
        .filter((entry) => entry.option_id === row.option_id && entry.entry_no === row.entry_no)
        .map((entry) => ({ ref: reference(entry.owner, entry.slug), name: entry.name })),
    };
  }
  if (row.money_cp !== null) {
    return {
      entryNo: row.entry_no,
      kind: 'money',
      item: null,
      name: null,
      quantity: null,
      moneyCp: row.money_cp,
      from: [],
    };
  }
  if (row.item_slug === null || row.item_name === null) return null;
  return {
    entryNo: row.entry_no,
    kind: 'item',
    item: reference(row.item_owner, row.item_slug),
    name: row.item_name,
    quantity: row.quantity ?? 1,
    moneyCp: null,
    from: [],
  };
}

// ---- Everything else one page load needs ----

export async function listCreationContent(port: DatabasePort): Promise<CreationContent> {
  const [skills, tools, items, conditions, languages, read, feats, startingEquipment] =
    await Promise.all([
      choices(port, 'skill'),
      choices(port, 'tool'),
      listItems(port),
      choices(port, 'condition'),
      choices(port, 'language'),
      readFeatures(port),
      listFeats(port),
      listStartingEquipment(port),
    ]);
  return {
    skills,
    tools,
    items,
    conditions,
    languages,
    backgrounds: await backgroundDetails(port, read.features, read.languages),
    originFeats: feats
      .filter((feat) => feat.category === 'origin')
      .map((feat) => ({
        ref: feat.ref,
        name: feat.name,
        description: feat.description ?? null,
      })),
    feats,
    startingEquipment,
  };
}

/** The same plan the creation page draws, scoped to this character's chosen
 *  content. Used by the importer before BEGIN. */
export async function proficiencyPlanFor(
  port: DatabasePort,
  backgroundId: number,
  classes: readonly { classId: number; subclassId: number | null }[],
  optionFeatureIds: readonly number[] = [],
): Promise<ProficiencyPlan> {
  const backgroundSkills = await port.all<OwnedRow>(
    `SELECT s.slug, s.name, o.slug AS owner
       FROM background_skill bs
       JOIN skill s ON s.id = bs.skill_id
       LEFT JOIN source o ON o.id = s.source_id
      WHERE bs.background_id = ?
      ORDER BY o.slug, s.slug`,
    [backgroundId],
  );
  const backgroundTools = await port.all<OwnedRow>(
    `SELECT t.slug, t.name, o.slug AS owner
       FROM background_tool bt
       JOIN tool t ON t.id = bt.tool_id
       LEFT JOIN source o ON o.id = t.source_id
      WHERE bt.background_id = ?
      ORDER BY o.slug, t.slug`,
    [backgroundId],
  );
  const backgroundToolChoice = await port.all<{
    choose: number;
    slug: string;
    name: string;
    owner: string | null;
  }>(
    `SELECT r.choose, t.slug, t.name, o.slug AS owner
       FROM background_tool_choice c
       JOIN background_tool_choice_rule r ON r.background_id = c.background_id
       JOIN tool t ON t.id = c.tool_id
       LEFT JOIN source o ON o.id = t.source_id
      WHERE c.background_id = ?
      ORDER BY o.slug, t.slug`,
    [backgroundId],
  );

  const classIds = classes.map((entry) => entry.classId);
  const subclassIds = classes
    .map((entry) => entry.subclassId)
    .filter((id): id is number => id !== null);

  const classSkills = await byIds(port, classIds, 'class_skill', 'class_id', 'skill', 'skill_id');
  const classTools = await byIds(port, classIds, 'class_tool', 'class_id', 'tool', 'tool_id');
  const subclassSkills = await byIds(
    port,
    subclassIds,
    'subclass_skill',
    'subclass_id',
    'skill',
    'skill_id',
  );
  const subclassTools = await byIds(
    port,
    subclassIds,
    'subclass_tool',
    'subclass_id',
    'tool',
    'tool_id',
  );
  const classSkillChoices = await choicesByIds(port, classIds, 'skill');
  const classToolChoices = await choicesByIds(port, classIds, 'tool');
  const backgroundToolRows: ClassChoiceRows[] = backgroundToolChoice.map((row) => ({
    classId: -1,
    choose: row.choose,
    ref: reference(row.owner, row.slug),
    name: row.name,
  }));
  const training = await trainingFor(port, classIds, subclassIds, optionFeatureIds);

  return {
    grantedSkills: dedupeChoices([
      ...backgroundSkills.map(contentChoice),
      ...classSkills.map(contentChoice),
      ...subclassSkills.map(contentChoice),
    ]),
    skillChoice: combineChoice(classSkillChoices),
    grantedTools: dedupeChoices([
      ...backgroundTools.map(contentChoice),
      ...classTools.map(contentChoice),
      ...subclassTools.map(contentChoice),
    ]),
    toolChoice: combineChoice([...classToolChoices, ...backgroundToolRows]),
    armourTypes: training.armourTypes,
    weaponCategories: training.weaponCategories,
  };
}

interface Training {
  armourTypes: ArmourType[];
  weaponCategories: WeaponCategory[];
}

/** Class, subclass and selected option features all contribute training. */
async function trainingFor(
  port: DatabasePort,
  classIds: readonly number[],
  subclassIds: readonly number[],
  optionFeatureIds: readonly number[],
): Promise<Training> {
  const armour = new Set<ArmourType>();
  const weapons = new Set<WeaponCategory>();

  for (const id of classIds) {
    const rows = await port.all<{ armour_type: ArmourType }>(
      'SELECT armour_type FROM class_armour_type WHERE class_id = ?',
      [id],
    );
    for (const row of rows) armour.add(row.armour_type);
    const weaponRows = await port.all<{ code: WeaponCategory }>(
      `SELECT wc.code FROM class_weapon_category cwc
         JOIN weapon_category wc ON wc.id = cwc.category_id
        WHERE cwc.class_id = ?`,
      [id],
    );
    for (const row of weaponRows) weapons.add(row.code);
  }

  for (const id of subclassIds) {
    const rows = await port.all<{ armour_type: ArmourType }>(
      'SELECT armour_type FROM subclass_armour_type WHERE subclass_id = ?',
      [id],
    );
    for (const row of rows) armour.add(row.armour_type);
  }

  const featureIds = await featureIdsFor(port, classIds, subclassIds, optionFeatureIds);
  for (const id of featureIds) {
    const rows = await port.all<{ armour_type: ArmourType }>(
      'SELECT armour_type FROM feature_armour_type WHERE feature_id = ?',
      [id],
    );
    for (const row of rows) armour.add(row.armour_type);
    const weaponRows = await port.all<{ category: WeaponCategory }>(
      'SELECT category FROM feature_weapon_category WHERE feature_id = ?',
      [id],
    );
    for (const row of weaponRows) weapons.add(row.category);
  }

  return { armourTypes: [...armour], weaponCategories: [...weapons] };
}

async function featureIdsFor(
  port: DatabasePort,
  classIds: readonly number[],
  subclassIds: readonly number[],
  optionFeatureIds: readonly number[],
): Promise<number[]> {
  const ids = new Set<number>(optionFeatureIds);
  if (classIds.length > 0) {
    const rows = await port.all<{ id: number }>(
      `SELECT id FROM feature WHERE class_id IN (${placeholders(classIds.length)})`,
      classIds,
    );
    for (const row of rows) ids.add(row.id);
  }
  if (subclassIds.length > 0) {
    const rows = await port.all<{ id: number }>(
      `SELECT id FROM feature WHERE subclass_id IN (${placeholders(subclassIds.length)})`,
      subclassIds,
    );
    for (const row of rows) ids.add(row.id);
  }
  return [...ids];
}

function dedupeChoices(choices: readonly ContentChoice[]): ContentChoice[] {
  const seen = new Set<string>();
  return choices.filter((choice) => {
    if (seen.has(choice.ref)) return false;
    seen.add(choice.ref);
    return true;
  });
}

function placeholders(count: number): string {
  return new Array(count).fill('?').join(', ');
}

async function byIds(
  port: DatabasePort,
  ids: readonly number[],
  table: string,
  ownerColumn: string,
  refTable: 'skill' | 'tool',
  refColumn: string,
): Promise<OwnedRow[]> {
  if (ids.length === 0) return [];
  return port.all<OwnedRow>(
    `SELECT t.slug, t.name, o.slug AS owner
       FROM "${table}" j
       JOIN "${refTable}" t ON t.id = j.${refColumn}
       LEFT JOIN source o ON o.id = t.source_id
      WHERE j.${ownerColumn} IN (${placeholders(ids.length)})
      ORDER BY o.slug, t.slug`,
    ids,
  );
}

interface ClassChoiceRows {
  classId: number;
  choose: number;
  ref: string;
  name: string;
}

async function choicesByIds(
  port: DatabasePort,
  ids: readonly number[],
  kind: 'skill' | 'tool',
): Promise<ClassChoiceRows[]> {
  if (ids.length === 0) return [];
  const pool = kind === 'skill' ? 'class_skill_choice' : 'class_tool_choice';
  const rule = kind === 'skill' ? 'class_skill_choice_rule' : 'class_tool_choice_rule';
  const column = kind === 'skill' ? 'skill_id' : 'tool_id';
  const rows = await port.all<{
    class_id: number;
    choose: number;
    slug: string;
    name: string;
    owner: string | null;
  }>(
    `SELECT c.class_id, r.choose, t.slug, t.name, o.slug AS owner
       FROM "${pool}" c
       JOIN "${rule}" r ON r.class_id = c.class_id
       JOIN "${kind}" t ON t.id = c.${column}
       LEFT JOIN source o ON o.id = t.source_id
      WHERE c.class_id IN (${placeholders(ids.length)})
      ORDER BY o.slug, t.slug`,
    ids,
  );
  return rows.map((row) => ({
    classId: row.class_id,
    choose: row.choose,
    ref: reference(row.owner, row.slug),
    name: row.name,
  }));
}

function combineChoice(rows: readonly ClassChoiceRows[]): ProficiencyChoice | null {
  if (rows.length === 0) return null;
  const chooseByClass = new Map<number, number>();
  for (const row of rows) {
    if (!chooseByClass.has(row.classId)) chooseByClass.set(row.classId, row.choose);
  }
  return {
    choose: [...chooseByClass.values()].reduce((sum, choose) => sum + choose, 0),
    from: rows.map((row) => ({ ref: row.ref, name: row.name })),
  };
}
