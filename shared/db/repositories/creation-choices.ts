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
  FeatureDetail,
  GrantSlotChoice,
  GrantedSpellChoice,
  ItemDetail,
  MulticlassPrereq,
  OriginChoices,
  PreparedCount,
  ProficiencyChoice,
  ProficiencyPlan,
  SpeciesChoice,
  SpeciesDetail,
  SpeciesVariantChoice,
  SpeciesVariantDetail,
  SpellChoice,
  SpellSlotCount,
  SubclassChoice,
  WeaponChoice,
} from '../../models/Character';
import type {
  AbilityCode,
  ArmourType,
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
      ORDER BY o.slug, s.slug`,
  );
  const variantRows = await port.all<OwnedRow & { species_id: number }>(
    `SELECT v.id, v.slug, v.name, v.species_id, o.slug AS owner
       FROM species_variant v LEFT JOIN source o ON o.id = v.source_id
      ORDER BY o.slug, v.slug`,
  );
  const backgroundRows = await port.all<OwnedRow>(
    `SELECT b.id, b.slug, b.name, o.slug AS owner
       FROM background b LEFT JOIN source o ON o.id = b.source_id
      ORDER BY o.slug, b.slug`,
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
    }
  >(
    `SELECT c.id, c.slug, c.name, c.hit_die, a.code AS spellcasting_ability,
            c.casting_progression, o.slug AS owner
       FROM class c
       LEFT JOIN ability a ON a.id = c.spellcasting_ability_id
       LEFT JOIN source o ON o.id = c.source_id
      ORDER BY o.slug, c.slug`,
  );
  const subclassRows = await port.all<
    OwnedRow & { class_id: number; unlock_level: number }
  >(
    `SELECT s.id, s.slug, s.name, s.class_id, s.unlock_level, o.slug AS owner
       FROM subclass s LEFT JOIN source o ON o.id = s.source_id
      ORDER BY o.slug, s.slug`,
  );
  const savingThrowRows = await port.all<
    { class_id: number; code: ClassChoice['savingThrows'][number] }
  >(
    `SELECT cs.class_id, a.code
       FROM class_saving_throw cs JOIN ability a ON a.id = cs.ability_id
      ORDER BY a.id`,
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
  const progression = await readClassProgression(port);

  return classRows.map((row) => {
    const subclasses: SubclassChoice[] = [];
    for (const subclass of subclassRows) {
      if (subclass.class_id !== row.id) continue;
      subclasses.push({
        ref: reference(subclass.owner, subclass.slug),
        name: subclass.name,
        unlockLevel: subclass.unlock_level,
        skills: subclassSkills
          .filter((entry) => entry.owner_id === subclass.id)
          .map(contentChoice),
        tools: subclassTools
          .filter((entry) => entry.owner_id === subclass.id)
          .map(contentChoice),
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
      masteryCategories: progression.masteryCategories.get(row.id) ?? [],
      armourTypes: progression.armourTypes.get(row.id) ?? [],
      multiclassPrereqs: [
        ...(progression.multiclassPrereqs.get(row.id)?.values() ?? []),
      ],
      spellcastingAbility: row.spellcasting_ability,
      castingProgression: row.casting_progression,
    };
  });
}

/** Level progression is read per class, then keyed by class id so the mapper
 *  above can attach it without a query per row. */
interface ClassProgression {
  grantSlots: Map<number, GrantSlotChoice[]>;
  cantripCounts: Map<number, ClassLevelCount[]>;
  preparedCounts: Map<number, PreparedCount[]>;
  spellSlots: Map<number, SpellSlotCount[]>;
  slotRecovery: Map<number, 'short_rest' | 'long_rest'>;
  masteryCategories: Map<number, WeaponCategory[]>;
  armourTypes: Map<number, ArmourType[]>;
  multiclassPrereqs: Map<number, Map<number, MulticlassPrereq>>;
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
  const cantripRows = await port.all<{ class_id: number; level: number; count: number }>(
    `SELECT class_id, class_level AS level, cantrips AS count
       FROM class_cantrip_count
      ORDER BY class_level`,
  );
  const preparedRows = await port.all<
    { class_id: number; level: number; spellLevel: number; maxPrepared: number }
  >(
    `SELECT class_id, class_level AS level, spell_level AS spellLevel,
            max_prepared AS maxPrepared
       FROM class_prepared_count
      ORDER BY class_level, spell_level`,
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
      spellLevel: row.spellLevel,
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
      ORDER BY o.slug, t.slug`,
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
  grantedSpells: GrantedSpellChoice[];
}

interface FeatureRead {
  features: FeatureRow[];
  languages: Map<number, ContentChoice[]>;
}

function featureDetail(row: FeatureRow): FeatureDetail {
  return {
    ref: row.ref,
    name: row.name,
    description: row.description,
    level: row.level,
    grantedSpells: row.grantedSpells,
  };
}

/** Every language the given features' effects grant, without duplicates. */
function languagesOf(
  rows: readonly FeatureRow[],
  languages: ReadonlyMap<number, ContentChoice[]>,
): ContentChoice[] {
  return dedupeChoices(rows.flatMap((row) => languages.get(row.id) ?? []));
}

async function readFeatures(port: DatabasePort): Promise<FeatureRead> {
  const rows = await port.all<
    OwnedRow & {
      description: string;
      level: number | null;
      species_id: number | null;
      variant_id: number | null;
      background_id: number | null;
    }
  >(
    `SELECT f.id, f.slug, f.name, f.description, f.level, f.species_id,
            f.variant_id, f.background_id, o.slug AS owner
       FROM feature f LEFT JOIN source o ON o.id = f.source_id
      ORDER BY o.slug, f.slug`,
  );
  const [grantedSpells, languages] = await Promise.all([
    readGrantedSpells(port),
    readFeatureLanguages(port),
  ]);

  return {
    features: rows.map((row) => ({
      id: row.id,
      ref: reference(row.owner, row.slug),
      name: row.name,
      description: row.description,
      level: row.level,
      speciesId: row.species_id,
      variantId: row.variant_id,
      backgroundId: row.background_id,
      grantedSpells: grantedSpells.get(row.id) ?? [],
    })),
    languages,
  };
}

async function readGrantedSpells(
  port: DatabasePort,
): Promise<Map<number, GrantedSpellChoice[]>> {
  const rows = await port.all<
    OwnedRow & {
      feature_id: number;
      grantLevel: number | null;
      replaceable: number;
    }
  >(
    `SELECT gs.feature_id, s.slug, s.name, gs.grant_level AS grantLevel,
            gs.replaceable, o.slug AS owner
       FROM granted_spell gs
       JOIN spell s ON s.id = gs.spell_id
       LEFT JOIN source o ON o.id = s.source_id
      ORDER BY o.slug, s.slug`,
  );
  const grants = new Map<number, GrantedSpellChoice[]>();
  for (const row of rows) {
    appendGroup(grants, row.feature_id, {
      spell: reference(row.owner, row.slug),
      name: row.name,
      grantLevel: row.grantLevel,
      replaceable: row.replaceable === 1,
    });
  }
  return grants;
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
      ORDER BY o.slug, b.slug`,
  );
  const abilityRows = await port.all<{
    background_id: number;
    code: BackgroundDetail['abilities'][number];
  }>(
    `SELECT ba.background_id, a.code
       FROM background_ability ba JOIN ability a ON a.id = ba.ability_id
      ORDER BY a.id`,
  );
  const featRows = await port.all<OwnedRow & { background_id: number }>(
    `SELECT f.slug, f.name, bof.background_id, o.slug AS owner
       FROM background_origin_feat bof
       JOIN feat f ON f.id = bof.feat_id
       LEFT JOIN source o ON o.id = f.source_id
      ORDER BY o.slug, f.slug`,
  );
  const skillRows = await port.all<OwnedRow & { background_id: number }>(
    `SELECT s.slug, s.name, bs.background_id, o.slug AS owner
       FROM background_skill bs
       JOIN skill s ON s.id = bs.skill_id
       LEFT JOIN source o ON o.id = s.source_id
      ORDER BY o.slug, s.slug`,
  );
  const toolRows = await port.all<OwnedRow & { background_id: number }>(
    `SELECT t.slug, t.name, bt.background_id, o.slug AS owner
       FROM background_tool bt
       JOIN tool t ON t.id = bt.tool_id
       LEFT JOIN source o ON o.id = t.source_id
      ORDER BY o.slug, t.slug`,
  );

  return backgroundRows.map((row) => {
    const abilities: BackgroundDetail['abilities'] = [];
    for (const ability of abilityRows) {
      if (ability.background_id === row.id) abilities.push(ability.code);
    }
    const originFeats: ContentChoice[] = [];
    for (const feat of featRows) {
      if (feat.background_id !== row.id) continue;
      originFeats.push(contentChoice(feat));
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
  armourType: ArmourType | null;
  baseAc: number | null;
  maxDexBonus: number | null;
  stealthDisadvantage: number | null;
}

async function listItems(port: DatabasePort): Promise<ItemDetail[]> {
  const rows = await port.all<ItemRow>(
    `SELECT i.id, i.slug, i.name, i.weight, i.cost_cp AS costCp,
            i.requires_attunement AS requiresAttunement, o.slug AS owner,
            a.armour_type AS armourType, a.base_ac AS baseAc,
            a.max_dex_bonus AS maxDexBonus,
            a.stealth_disadvantage AS stealthDisadvantage
       FROM item i
       LEFT JOIN source o ON o.id = i.source_id
       LEFT JOIN armour a ON a.item_id = i.id
      ORDER BY o.slug, i.slug`,
  );
  const weapons = await readWeapons(port);

  return rows.map((row) => ({
    ref: reference(row.owner, row.slug),
    name: row.name,
    weight: row.weight,
    costCp: row.costCp,
    requiresAttunement: row.requiresAttunement === 1,
    weapon: weapons.get(row.id) ?? null,
    armour: armourChoice(row),
  }));
}

function armourChoice(row: ItemRow): ArmourChoice | null {
  if (row.armourType === null || row.baseAc === null) return null;
  return {
    type: row.armourType,
    baseAc: row.baseAc,
    maxDexBonus: row.maxDexBonus,
    stealthDisadvantage: row.stealthDisadvantage === 1,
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
  const categoryFilter =
    categories === undefined ? '' : `WHERE wc.code IN (${placeholders(categories.length)})`;
  const rows = await port.all<WeaponRow>(
    `SELECT w.item_id, i.slug, i.name, o.slug AS owner, wc.code AS category,
            w.damage_dice AS damageDice, dt.slug AS damageType, mp.code AS mastery
       FROM weapon w
       JOIN item i ON i.id = w.item_id
       JOIN weapon_category wc ON wc.id = w.category_id
       JOIN damage_type dt ON dt.id = w.damage_type_id
       LEFT JOIN mastery_property mp ON mp.id = w.mastery_property_id
       LEFT JOIN source o ON o.id = i.source_id
       ${categoryFilter}
      ORDER BY o.slug, i.slug`,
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
  const rows = await port.all<OwnedRow & { category: FeatCategory }>(
    `SELECT f.id, f.slug, f.name, fc.code AS category, o.slug AS owner
       FROM feat f
       JOIN feat_category fc ON fc.id = f.category_id
       LEFT JOIN source o ON o.id = f.source_id
      ORDER BY o.slug, f.slug`,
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

  return rows.map((row) => ({
    ref: reference(row.owner, row.slug),
    name: row.name,
    category: row.category,
    prerequisites: prereqRows
      .filter((entry) => entry.feat_id === row.id)
      .map((entry) => ({ ability: entry.ability, minScore: entry.minScore })),
  }));
}

// ---- One class's own options ----

export async function listClassOptions(
  port: DatabasePort,
  classRef: Ref,
): Promise<ClassOptions> {
  const resolution = await resolveReference(port, 'class', classRef, null);
  if (!resolution.found) return { feats: [], spells: [], weapons: [] };

  const [feats, spells, categoryRows, requirements] = await Promise.all([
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
  ]);
  const weapons = [...(await readWeapons(
    port,
    categoryRows.map((row) => row.code),
  )).values()].filter((weapon) => masteryEligible(weapon, requirements));
  return { feats, spells, weapons };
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

async function readClassSpells(port: DatabasePort, classId: number): Promise<SpellChoice[]> {
  const rows = await port.all<
    OwnedRow & {
      level: number;
      school: SpellSchool;
      ritual: number;
      concentration: number;
      castingTime: string;
      range: string;
      duration: string;
    }
  >(
    `SELECT s.slug, s.name, s.spell_level AS level, s.school, s.ritual,
            s.concentration, s.casting_time AS castingTime,
            s.spell_range AS range, s.duration, o.slug AS owner
       FROM class_spell cs
       JOIN spell s ON s.id = cs.spell_id
       LEFT JOIN source o ON o.id = s.source_id
      WHERE cs.class_id = ?
      ORDER BY s.spell_level, o.slug, s.slug`,
    [classId],
  );
  return rows.map((row) => ({
    ref: reference(row.owner, row.slug),
    name: row.name,
    level: row.level,
    school: row.school,
    ritual: row.ritual === 1,
    concentration: row.concentration === 1,
    castingTime: row.castingTime,
    range: row.range,
    duration: row.duration,
  }));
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
      ORDER BY o.slug, v.slug`,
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

// ---- Everything else one page load needs ----

export async function listCreationContent(port: DatabasePort): Promise<CreationContent> {
  const [skills, tools, items, conditions, languages, read, feats] = await Promise.all([
    choices(port, 'skill'),
    choices(port, 'tool'),
    listItems(port),
    choices(port, 'condition'),
    choices(port, 'language'),
    readFeatures(port),
    listFeats(port),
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
      .map((feat) => ({ ref: feat.ref, name: feat.name })),
  };
}

/** The same plan the creation page draws, scoped to this character's chosen
 *  content. Used by the importer before BEGIN. */
export async function proficiencyPlanFor(
  port: DatabasePort,
  backgroundId: number,
  classes: readonly { classId: number; subclassId: number | null }[],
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
    toolChoice: combineChoice(classToolChoices),
  };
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
