import type { DatabasePort } from '../db/DatabasePort';
import type { PackSourceRow } from '../db/repositories/sources';
import type { ContentEntries, ContentKind } from '../models/Authoring';
import type {
  AbilityCode,
  ArmourType,
  DamageRelation,
  FeatCategory,
  MasteryProperty,
  PackAbilityModifier,
  PackAbilityPrereq,
  PackActionOverride,
  PackArmour,
  PackBackground,
  PackClass,
  PackCondition,
  PackConditionModifier,
  PackDamageModifierRef,
  PackDuration,
  CantripNeed,
  ChoiceChange,
  PackEffect,
  PackEffectArmourClass,
  PackEffectCrit,
  PackEffectSpeed,
  PackEffectTrait,
  PackFeat,
  PackFeature,
  PackFreeSpell,
  PackFeatureChoice,
  PackFeatureChoiceOption,
  PackFeaturePrereqGroup,
  PackFile,
  PackGrantedSpell,
  PackInvocation,
  PackInvocationSpell,
  PackMetamagic,
  PackItem,
  PackLanguage,
  PackPremade,
  PackMulticlassTraits,
  PackProficiencyChoice,
  PackRecharge,
  PackRollCondition,
  PackRollModifier,
  PackSense,
  PackSkill,
  PackSkillRef,
  PackSpecies,
  PackSpeciesVariant,
  PackSpell,
  PackSpellDamageType,
  PackSpellFilter,
  PackAbilityDamage,
  PackStartingEquipment,
  PackSubclass,
  PackSubclassEntry,
  PackSubclassFeatures,
  SubclassCasting,
  PackTool,
  PackToolRef,
  PackWeapon,
  PackWeaponStyle,
  Ref,
  SenseKind,
  SpeciesSize,
  SpeedKind,
  SpellSchool,
  VariantKind,
  WeaponCategory,
  WeaponProperty,
} from '../models/ContentPack';
import type {
  PackAbilityAction,
  PackAbilityStep,
  PackHealTarget,
  PackOwnSave,
  PackResource,
  PackStepAmountKind,
  PackStepBonus,
  PackStepDice,
} from '../models/Sheet';
import { defaultTranslate, type Translate } from './diagnostics';

/** Reads one pack's rows back out as the file that would write them. Every
 *  list is sorted so the same database exports to the same bytes twice. */

/** What every helper reads through: the connection, and whose pack this is. */
interface Pack {
  port: DatabasePort;
  sourceId: number;
  sourceSlug: string;
}

/** The junction that reaches an effect through the content carrying it. The
 *  format nests an effect under its parent: a feat, a feature, a spell or an
 *  item. */
const EFFECT_JUNCTIONS = {
  feat_effect: 'feat_id',
  feature_effect: 'feature_id',
  spell_effect: 'spell_id',
  item_effect: 'item_id',
} as const;

type EffectJunction = keyof typeof EFFECT_JUNCTIONS;

/** The junction that reaches a damage modifier through the content carrying
 *  it. The modifier itself is a `(damage type, relation)` pair. */
const DAMAGE_MODIFIER_JUNCTIONS = {
  feature_damage_modifier: 'feature_id',
  item_damage_modifier: 'item_id',
  spell_damage_modifier: 'spell_id',
} as const;

type DamageModifierJunction = keyof typeof DAMAGE_MODIFIER_JUNCTIONS;

/** Which of the five owner columns a feature hangs off. */
type FeatureOwner = 'class_id' | 'subclass_id' | 'species_id' | 'variant_id' | 'background_id';

export async function exportPack(
  port: DatabasePort,
  sourceSlug: string,
  t: Translate = defaultTranslate,
): Promise<string> {
  const source = await port.get<{
    id: number;
    slug: string;
    name: string;
    version: string;
    locale: string;
    license: string | null;
    attribution: string | null;
  }>(
    'SELECT id, slug, name, version, locale, license, attribution FROM source WHERE slug = ?',
    [sourceSlug],
  );

  if (source === undefined) {
    throw new Error(t({ key: 'pack.remove.unknown', values: { slug: sourceSlug } }));
  }

  const pack: Pack = { port, sourceId: source.id, sourceSlug: source.slug };

  const premadeRows = await premades(pack);

  const file: PackFile = {
    format: 'ember-codex.pack',
    formatVersion: 1,
    source: {
      key: source.slug,
      name: source.name,
      version: source.version,
      locale: source.locale,
      license: source.license,
      attribution: source.attribution,
    },
    skills: orAbsent(await skills(pack)),
    tools: orAbsent(await tools(pack)),
    languages: orAbsent(await languages(pack)),
    conditions: orAbsent(await conditions(pack)),
    species: orAbsent(await species(pack)),
    backgrounds: orAbsent(await backgrounds(pack)),
    classes: orAbsent(await classes(pack)),
    subclasses: orAbsent(await detachedSubclasses(pack)),
    subclassFeatures: orAbsent(await extendedSubclasses(pack)),
    feats: orAbsent(await feats(pack)),
    spells: orAbsent(await spells(pack)),
    effects: orAbsent(await unlinkedEffects(pack)),
    items: orAbsent(await items(pack)),
    invocations: orAbsent(await invocations(pack)),
    metamagics: orAbsent(await metamagics(pack)),
    premades: orAbsent(premadeRows),
  };

  return JSON.stringify(file, null, 2);
}

/** One entry as `exportPack` would write it, without reading the rest of the
 *  pack. A class comes without its subclasses, which are entries of their own,
 *  and a spell names every class that lists it. */
export async function exportEntry<K extends ContentKind>(
  port: DatabasePort,
  kind: K,
  source: PackSourceRow,
  key: string,
): Promise<ContentEntries[K] | undefined> {
  const pack: Pack = { port, sourceId: source.id, sourceSlug: source.slug };
  const [entry] = await ENTRY_READERS[kind](pack, key);
  if (entry === undefined) return undefined;
  // The exporter leaves absent fields as `undefined`; a file has no such value.
  return JSON.parse(JSON.stringify(entry)) as ContentEntries[K];
}

const ENTRY_READERS: {
  [K in ContentKind]: (pack: Pack, key: string) => Promise<ContentEntries[K][]>;
} = {
  item: items,
  spell: spellsWithClasses,
  feat: feats,
  background: backgrounds,
  species,
  subclass: subclassesOfAnyClass,
  class: classesAlone,
  invocation: invocations,
  metamagic: metamagics,
};

async function spellsWithClasses(pack: Pack, key: string): Promise<PackSpell[]> {
  const found = await spells(pack, key);
  const rows = await pack.port.all<{ slug: string; owner: string }>(
    `SELECT c.slug, o.slug AS owner
       FROM class_spell cs
       JOIN spell sp ON sp.id = cs.spell_id
       JOIN class c ON c.id = cs.class_id
       JOIN source o ON o.id = c.source_id
      WHERE sp.slug = ? AND sp.source_id = ? AND cs.source_id = ?
      ORDER BY o.slug, c.slug`,
    [key, pack.sourceId, pack.sourceId],
  );
  const listedBy = orAbsent(rows.map((row) => reference(pack, row)));
  return found.map((spell) => ({ ...spell, classes: listedBy }));
}

async function classesAlone(pack: Pack, key: string): Promise<PackClass[]> {
  return (await classes(pack, key)).map((found) => ({ ...found, subclasses: undefined }));
}

async function subclassesOfAnyClass(pack: Pack, key: string): Promise<PackSubclassEntry[]> {
  const rows = await pack.port.all<SubclassRow & { class_slug: string; class_owner: string }>(
    `SELECT s.id, s.slug, s.name, s.unlock_level, s.recommended_level, s.casting_progression,
            a.code AS spellcasting_ability,
            c.slug AS class_slug, co.slug AS class_owner
       FROM subclass s
       JOIN class c ON c.id = s.class_id
       JOIN source co ON co.id = c.source_id
       LEFT JOIN ability a ON a.id = s.spellcasting_ability_id
      WHERE s.source_id = ? AND s.slug = ?`,
    [pack.sourceId, key],
  );
  return entriesWithClass(pack, rows);
}

/** A pack with no rows for a collection does not name it at all: absent
 *  means "this pack adds none". */
function orAbsent<T>(rows: T[]): T[] | undefined {
  if (rows.length === 0) return undefined;
  return rows;
}

/** A recovery from level 1 is every level, which the file leaves unsaid. */
function startsAfterFirst(level: number): number | undefined {
  if (level > 1) return level;
  return undefined;
}

/** A nullable column crosses the file only when it holds a value. */
function orUndefined<T>(value: T | null): T | undefined {
  if (value === null) return undefined;
  return value;
}

/** A column whose default is zero crosses the file only when it is not zero. */
function orUndefinedWhenZero(value: number): number | undefined {
  if (value === 0) return undefined;
  return value;
}

/** Writes a reference: the target's own key when this pack or no pack owns
 *  it, `source/key` when another pack does. */
function reference(pack: Pack, row: { slug: string; owner: string | null }): string {
  if (row.owner === null || row.owner === pack.sourceSlug) return row.slug;
  return `${row.owner}/${row.slug}`;
}

// ---- Pack-extensible vocabulary ----

async function skills(pack: Pack): Promise<PackSkill[]> {
  const rows = await pack.port.all<{ slug: string; name: string; ability: AbilityCode }>(
    `SELECT s.slug, s.name, a.code AS ability
       FROM skill s JOIN ability a ON a.id = s.ability_id
      WHERE s.source_id = ?
      ORDER BY s.slug`,
    [pack.sourceId],
  );
  return rows.map((row) => ({ key: row.slug, name: row.name, ability: row.ability }));
}

async function tools(pack: Pack): Promise<PackTool[]> {
  const rows = await pack.port.all<{
    slug: string;
    name: string;
    is_artisan: number;
    ability: AbilityCode | null;
  }>(
    `SELECT t.slug, t.name, t.is_artisan, a.code AS ability
       FROM tool t LEFT JOIN ability a ON a.id = t.ability_id
      WHERE t.source_id = ?
      ORDER BY t.slug`,
    [pack.sourceId],
  );
  return rows.map((row) => {
    const tool: PackTool = { key: row.slug, name: row.name, isArtisan: row.is_artisan === 1 };
    if (row.ability !== null) tool.ability = row.ability;
    return tool;
  });
}

async function languages(pack: Pack): Promise<PackLanguage[]> {
  const rows = await pack.port.all<{ slug: string; name: string }>(
    'SELECT slug, name FROM language WHERE source_id = ? ORDER BY slug',
    [pack.sourceId],
  );
  return rows.map((row) => ({ key: row.slug, name: row.name }));
}

async function conditions(pack: Pack): Promise<PackCondition[]> {
  const rows = await pack.port.all<{ slug: string; name: string; description: string | null }>(
    'SELECT slug, name, description FROM condition WHERE source_id = ? ORDER BY slug',
    [pack.sourceId],
  );
  return rows.map((row) => ({
    key: row.slug,
    name: row.name,
    description: orUndefined(row.description),
  }));
}

// ---- Species and features ----

async function species(pack: Pack, only: string | null = null): Promise<PackSpecies[]> {
  const rows = await pack.port.all<{
    id: number;
    slug: string;
    name: string;
    size: SpeciesSize;
    speed: number;
  }>(
    `SELECT id, slug, name, size, speed FROM species
      WHERE source_id = ? AND slug = coalesce(?, slug)
      ORDER BY slug`,
    [pack.sourceId, only],
  );

  const result: PackSpecies[] = [];
  for (const row of rows) {
    const variants = await speciesVariants(pack, row.id);
    const features = await ownerFeatures(pack, 'species_id', row.id);
    result.push({
      key: row.slug,
      name: row.name,
      size: row.size,
      speed: row.speed,
      variants: orAbsent(variants),
      features: orAbsent(features),
    });
  }
  return result;
}

async function speciesVariants(pack: Pack, speciesId: number): Promise<PackSpeciesVariant[]> {
  const rows = await pack.port.all<{
    id: number;
    slug: string;
    name: string;
    variant_kind: VariantKind;
  }>(
    `SELECT id, slug, name, variant_kind
       FROM species_variant
      WHERE source_id = ? AND species_id = ?
      ORDER BY slug`,
    [pack.sourceId, speciesId],
  );

  const variants: PackSpeciesVariant[] = [];
  for (const row of rows) {
    const features = await ownerFeatures(pack, 'variant_id', row.id);
    variants.push({
      key: row.slug,
      name: row.name,
      variantKind: row.variant_kind,
      features: orAbsent(features),
    });
  }
  return variants;
}

async function ownerFeatures(
  pack: Pack,
  owner: FeatureOwner,
  ownerId: number,
): Promise<PackFeature[]> {
  const rows = await pack.port.all<{
    id: number;
    slug: string;
    name: string;
    description: string;
    level: number | null;
    free_cast: 'at_will' | 'short_rest' | 'long_rest' | null;
    prepared_change: 'short_rest_one' | null;
    free_cast_resource_slug: string | null;
    free_cast_resource_owner: string | null;
    replaces_slug: string | null;
    replaces_owner: string | null;
    expands_slug: string | null;
    expands_owner: string | null;
  }>(
    `SELECT f.id, f.slug, f.name, f.description, f.level, f.free_cast, f.prepared_change,
            r.slug AS free_cast_resource_slug, ro.slug AS free_cast_resource_owner,
            rf.slug AS replaces_slug, rfo.slug AS replaces_owner,
            xf.slug AS expands_slug, xfo.slug AS expands_owner
       FROM feature f
       LEFT JOIN feature_free_cast_resource ffr ON ffr.feature_id = f.id
       LEFT JOIN resource r ON r.id = ffr.resource_id
       LEFT JOIN source ro ON ro.id = r.source_id
       LEFT JOIN feature rf ON rf.id = f.replaces_feature_id
       LEFT JOIN source rfo ON rfo.id = rf.source_id
       LEFT JOIN feature xf ON xf.id = f.expands_feature_id
       LEFT JOIN source xfo ON xfo.id = xf.source_id
      WHERE f.source_id = ? AND f.${owner} = ? AND f.parent_feature_id IS NULL
      ORDER BY f.slug`,
    [pack.sourceId, ownerId],
  );

  const features: PackFeature[] = [];
  for (const row of rows) features.push(await featureFile(pack, row));
  return features;
}

async function featureFile(
  pack: Pack,
  row: {
    id: number;
    slug: string;
    name: string;
    description: string;
    level: number | null;
    free_cast: 'at_will' | 'short_rest' | 'long_rest' | null;
    prepared_change: 'short_rest_one' | null;
    free_cast_resource_slug: string | null;
    free_cast_resource_owner: string | null;
    replaces_slug: string | null;
    replaces_owner: string | null;
    expands_slug: string | null;
    expands_owner: string | null;
  },
): Promise<PackFeature> {
  let replaces: string | undefined;
  if (row.replaces_slug !== null) {
    replaces = reference(pack, { slug: row.replaces_slug, owner: row.replaces_owner });
  }
  let expands: string | undefined;
  if (row.expands_slug !== null) {
    expands = reference(pack, { slug: row.expands_slug, owner: row.expands_owner });
  }
  return {
    key: row.slug,
    name: row.name,
    description: row.description,
    level: row.level,
    replaces,
    expands,
    freeCast: row.free_cast ?? undefined,
    preparedChange: row.prepared_change ?? undefined,
    freeCastResource:
      row.free_cast_resource_slug === null
        ? undefined
        : reference(pack, {
            slug: row.free_cast_resource_slug,
            owner: row.free_cast_resource_owner,
          }),
    freeSpells: orAbsent(await featureFreeSpells(pack, row.id)),
    spells: orAbsent(await featureSpells(pack, row.id)),
    grantedSpells: orAbsent(await grantedSpells(pack, row.id)),
    effects: orAbsent(await junctionEffects(pack, 'feature_effect', row.id)),
    damageModifiers: orAbsent(await damageModifiers(pack, 'feature_damage_modifier', row.id)),
    resources: orAbsent(await resources(pack, 'feature_id', row.id)),
    actions: orAbsent(await actions(pack, 'feature_id', row.id)),
    choices: orAbsent(await featureChoices(pack, row.id)),
    armourTypes: orAbsent(await featureArmourTypes(pack, row.id)),
    weaponCategories: orAbsent(await featureWeaponCategories(pack, row.id)),
    options: orAbsent(await childFeatures(pack, row.id)),
  };
}

async function childFeatures(pack: Pack, parentId: number): Promise<PackFeature[]> {
  const rows = await pack.port.all<{
    id: number;
    slug: string;
    name: string;
    description: string;
    level: number | null;
    free_cast: 'at_will' | 'short_rest' | 'long_rest' | null;
    prepared_change: 'short_rest_one' | null;
    free_cast_resource_slug: string | null;
    free_cast_resource_owner: string | null;
    replaces_slug: string | null;
    replaces_owner: string | null;
    expands_slug: string | null;
    expands_owner: string | null;
  }>(
    `SELECT f.id, f.slug, f.name, f.description, f.level, f.free_cast, f.prepared_change,
            r.slug AS free_cast_resource_slug, ro.slug AS free_cast_resource_owner,
            rf.slug AS replaces_slug, rfo.slug AS replaces_owner,
            xf.slug AS expands_slug, xfo.slug AS expands_owner
       FROM feature f
       LEFT JOIN feature_free_cast_resource ffr ON ffr.feature_id = f.id
       LEFT JOIN resource r ON r.id = ffr.resource_id
       LEFT JOIN source ro ON ro.id = r.source_id
       LEFT JOIN feature rf ON rf.id = f.replaces_feature_id
       LEFT JOIN source rfo ON rfo.id = rf.source_id
       LEFT JOIN feature xf ON xf.id = f.expands_feature_id
       LEFT JOIN source xfo ON xfo.id = xf.source_id
      WHERE f.source_id = ? AND f.parent_feature_id = ?
      ORDER BY f.slug`,
    [pack.sourceId, parentId],
  );
  const children: PackFeature[] = [];
  for (const row of rows) children.push(await featureFile(pack, row));
  return children;
}

async function featureArmourTypes(pack: Pack, featureId: number): Promise<ArmourType[]> {
  const rows = await pack.port.all<{ armour_type: ArmourType }>(
    'SELECT armour_type FROM feature_armour_type WHERE feature_id = ? ORDER BY armour_type',
    [featureId],
  );
  return rows.map((row) => row.armour_type);
}

async function featureWeaponCategories(
  pack: Pack,
  featureId: number,
): Promise<WeaponCategory[]> {
  const rows = await pack.port.all<{ category: WeaponCategory }>(
    'SELECT category FROM feature_weapon_category WHERE feature_id = ? ORDER BY category',
    [featureId],
  );
  return rows.map((row) => row.category);
}

interface ChoiceTables {
  choice: string;
  count: string;
  option: string;
  owner: string;
}

const FEATURE_CHOICE_TABLES: ChoiceTables = {
  choice: 'feature_choice',
  count: 'feature_choice_count',
  option: 'feature_choice_option',
  owner: 'feature_id',
};

const FEAT_CHOICE_TABLES: ChoiceTables = {
  choice: 'feat_choice',
  count: 'feat_choice_count',
  option: 'feat_choice_option',
  owner: 'feat_id',
};

async function featureChoices(pack: Pack, featureId: number): Promise<PackFeatureChoice[]> {
  return readChoices(pack, FEATURE_CHOICE_TABLES, featureId);
}

async function featChoices(pack: Pack, featId: number): Promise<PackFeatureChoice[]> {
  return readChoices(pack, FEAT_CHOICE_TABLES, featId);
}

async function readChoices(
  pack: Pack,
  tables: ChoiceTables,
  ownerId: number,
): Promise<PackFeatureChoice[]> {
  const rows = await pack.port.all<{
    id: number;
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
    `SELECT ch.id, ch.choice_key AS key, ch.kind, ch.choose, ch.pool_kind AS pool,
            ch.pool_any_class, ch.min_spell_level, ch.max_spell_level, ch.ability_bonus,
            ch.ability_max, ch.count_basis, ch.ritual_only, ch.spell_school,
            ch.change_rule, c.slug AS class_slug, co.slug AS class_owner
       FROM ${tables.choice} ch
       LEFT JOIN class c ON c.id = ch.spell_class_id
       LEFT JOIN source co ON co.id = c.source_id
      WHERE ch.${tables.owner} = ? ORDER BY ch.choice_key`,
    [ownerId],
  );
  const choices: PackFeatureChoice[] = [];
  for (const row of rows) {
    choices.push({
      key: row.key,
      kind: row.kind,
      choose: row.choose,
      pool:
        row.pool_any_class === 1 ? 'any_class' : row.pool ?? undefined,
      ...(row.class_slug === null
        ? {}
        : { spellClass: reference(pack, { slug: row.class_slug, owner: row.class_owner }) }),
      spellClasses: orAbsent(await choiceSpellClasses(pack, tables, row.id)),
      spellSchool: row.spell_school ?? undefined,
      minSpellLevel: row.min_spell_level ?? undefined,
      maxSpellLevel: row.max_spell_level ?? undefined,
      abilityBonus: row.ability_bonus ?? undefined,
      abilityMax: row.ability_max ?? undefined,
      ...(row.count_basis === 'proficiency' ? { countBasis: 'proficiency' } : {}),
      ...(row.ritual_only === 1 ? { ritualOnly: true } : {}),
      change: row.change_rule ?? undefined,
      ...(await invocationOpener(pack, tables, row.id)),
      counts: orAbsent(
        await pack.port.all<{ level: number; count: number }>(
          `SELECT level, count FROM ${tables.count}
            WHERE choice_id = ? ORDER BY level`,
          [row.id],
        ),
      ),
      options: orAbsent(await choiceOptions(pack, tables, row.id)),
    });
  }
  return choices;
}

/** The invocation that opens the choice. A feat's choice has none. */
async function invocationOpener(
  pack: Pack,
  tables: ChoiceTables,
  choiceId: number,
): Promise<Pick<PackFeatureChoice, 'invocation'>> {
  if (tables !== FEATURE_CHOICE_TABLES) return {};
  const row = await pack.port.get<{
    slug: string;
    owner: string | null;
    cantrip_needs: CantripNeed | null;
    unprepared_only: number;
    every_rest: number;
  }>(
    `SELECT i.slug, o.slug AS owner, l.cantrip_needs, l.unprepared_only, l.every_rest
       FROM feature_choice_invocation l
       JOIN invocation i ON i.id = l.invocation_id
       LEFT JOIN source o ON o.id = i.source_id
      WHERE l.choice_id = ?`,
    [choiceId],
  );
  if (row === undefined) return {};
  return {
    invocation: {
      ref: reference(pack, row),
      cantripNeeds: row.cantrip_needs ?? undefined,
      ...(row.unprepared_only === 1 ? { unpreparedOnly: true } : {}),
      ...(row.every_rest === 1 ? { everyRest: true } : {}),
    },
  };
}

async function choiceSpellClasses(
  pack: Pack,
  tables: ChoiceTables,
  choiceId: number,
): Promise<Ref[]> {
  const rows = await pack.port.all<{ slug: string; owner: string | null }>(
    `SELECT c.slug, o.slug AS owner
       FROM ${tables.choice}_spell_class l
       JOIN class c ON c.id = l.class_id
       LEFT JOIN source o ON o.id = c.source_id
      WHERE l.choice_id = ? ORDER BY o.slug, c.slug`,
    [choiceId],
  );
  return rows.map((row) => reference(pack, row));
}

async function choiceOptions(
  pack: Pack,
  tables: ChoiceTables,
  choiceId: number,
): Promise<PackFeatureChoiceOption[]> {
  const rows = await pack.port.all<{
    skill_slug: string | null;
    skill_owner: string | null;
    tool_slug: string | null;
    tool_owner: string | null;
    language_slug: string | null;
    language_owner: string | null;
    feat_slug: string | null;
    feat_owner: string | null;
    spell_slug: string | null;
    spell_owner: string | null;
    ability_code: AbilityCode | null;
    option_feature_slug: string | null;
    option_feature_owner: string | null;
    invocation_slug: string | null;
    invocation_owner: string | null;
    metamagic_slug: string | null;
    metamagic_owner: string | null;
    option_text: string | null;
  }>(
    `SELECT s.slug AS skill_slug, so.slug AS skill_owner,
            t.slug AS tool_slug, too.slug AS tool_owner,
            l.slug AS language_slug, lo.slug AS language_owner,
            f.slug AS feat_slug, fo.slug AS feat_owner,
            sp.slug AS spell_slug, spo.slug AS spell_owner,
            a.code AS ability_code,
            of.slug AS option_feature_slug, ofo.slug AS option_feature_owner,
            inv.slug AS invocation_slug, invo.slug AS invocation_owner,
            mm.slug AS metamagic_slug, mmo.slug AS metamagic_owner,
            o.option_text
       FROM ${tables.option} o
       LEFT JOIN skill s ON s.id = o.skill_id
       LEFT JOIN source so ON so.id = s.source_id
       LEFT JOIN tool t ON t.id = o.tool_id
       LEFT JOIN source too ON too.id = t.source_id
       LEFT JOIN language l ON l.id = o.language_id
       LEFT JOIN source lo ON lo.id = l.source_id
       LEFT JOIN feat f ON f.id = o.feat_id
       LEFT JOIN source fo ON fo.id = f.source_id
       LEFT JOIN spell sp ON sp.id = o.spell_id
       LEFT JOIN source spo ON spo.id = sp.source_id
       LEFT JOIN ability a ON a.id = o.ability_id
       LEFT JOIN feature of ON of.id = o.option_feature_id
       LEFT JOIN source ofo ON ofo.id = of.source_id
       LEFT JOIN invocation inv ON inv.id = o.invocation_id
       LEFT JOIN source invo ON invo.id = inv.source_id
       LEFT JOIN metamagic mm ON mm.id = o.metamagic_id
       LEFT JOIN source mmo ON mmo.id = mm.source_id
      WHERE o.choice_id = ?
      ORDER BY o.option_no`,
    [choiceId],
  );
  return rows.map((row) => choiceOptionFile(pack, row));
}

function choiceOptionFile(
  pack: Pack,
  row: {
    skill_slug: string | null;
    skill_owner: string | null;
    tool_slug: string | null;
    tool_owner: string | null;
    language_slug: string | null;
    language_owner: string | null;
    feat_slug: string | null;
    feat_owner: string | null;
    spell_slug: string | null;
    spell_owner: string | null;
    ability_code: AbilityCode | null;
    option_feature_slug: string | null;
    option_feature_owner: string | null;
    invocation_slug: string | null;
    invocation_owner: string | null;
    metamagic_slug: string | null;
    metamagic_owner: string | null;
    option_text: string | null;
  },
): PackFeatureChoiceOption {
  if (row.skill_slug !== null) {
    return { skill: reference(pack, { slug: row.skill_slug, owner: row.skill_owner }) };
  }
  if (row.tool_slug !== null) {
    return { tool: reference(pack, { slug: row.tool_slug, owner: row.tool_owner }) };
  }
  if (row.language_slug !== null) {
    return { language: reference(pack, { slug: row.language_slug, owner: row.language_owner }) };
  }
  if (row.feat_slug !== null) {
    return { feat: reference(pack, { slug: row.feat_slug, owner: row.feat_owner }) };
  }
  if (row.spell_slug !== null) {
    return { spell: reference(pack, { slug: row.spell_slug, owner: row.spell_owner }) };
  }
  if (row.ability_code !== null) return { ability: row.ability_code };
  if (row.option_feature_slug !== null) {
    return {
      feature: reference(pack, {
        slug: row.option_feature_slug,
        owner: row.option_feature_owner,
      }),
    };
  }
  if (row.invocation_slug !== null) {
    return {
      invocation: reference(pack, {
        slug: row.invocation_slug,
        owner: row.invocation_owner,
      }),
    };
  }
  if (row.metamagic_slug !== null) {
    return {
      metamagic: reference(pack, {
        slug: row.metamagic_slug,
        owner: row.metamagic_owner,
      }),
    };
  }
  return { text: row.option_text ?? '' };
}

async function metamagics(pack: Pack, only: string | null = null): Promise<PackMetamagic[]> {
  const rows = await pack.port.all<{
    slug: string;
    name: string;
    description: string | null;
    cost: number;
    effect_json: string | null;
    resource_slug: string | null;
    resource_owner: string | null;
  }>(
    `SELECT m.slug, m.name, m.description, m.cost, m.effect_json,
            r.slug AS resource_slug, ro.slug AS resource_owner
       FROM metamagic m
       LEFT JOIN resource r ON r.id = m.resource_id
       LEFT JOIN source ro ON ro.id = r.source_id
      WHERE m.source_id = ? AND m.slug = coalesce(?, m.slug)
      ORDER BY m.slug`,
    [pack.sourceId, only],
  );
  return rows.map((row) => ({
    key: row.slug,
    name: row.name,
    description: row.description ?? undefined,
    cost: row.cost,
    effect:
      row.effect_json === null
        ? undefined
        : (JSON.parse(row.effect_json) as PackMetamagic['effect']),
    resource:
      row.resource_slug === null
        ? undefined
        : reference(pack, { slug: row.resource_slug, owner: row.resource_owner }),
  }));
}

interface FreeSpellRow {
  slug: string;
  owner: string | null;
  interval: 'short_rest' | 'long_rest';
  resource_slug: string | null;
  resource_owner: string | null;
}

async function featureFreeSpells(pack: Pack, featureId: number): Promise<PackFreeSpell[]> {
  const rows = await pack.port.all<FreeSpellRow>(
    `SELECT sp.slug, o.slug AS owner, sfc.interval,
            r.slug AS resource_slug, ro.slug AS resource_owner
       FROM spell_free_cast sfc
       JOIN spell sp ON sp.id = sfc.spell_id
       LEFT JOIN source o ON o.id = sp.source_id
       LEFT JOIN resource r ON r.id = sfc.resource_id
       LEFT JOIN source ro ON ro.id = r.source_id
      WHERE sfc.feature_id = ?
      ORDER BY sp.slug`,
    [featureId],
  );
  return freeSpells(pack, rows);
}

async function featFreeSpells(pack: Pack, featId: number): Promise<PackFreeSpell[]> {
  const rows = await pack.port.all<FreeSpellRow>(
    `SELECT sp.slug, o.slug AS owner, ffc.interval,
            r.slug AS resource_slug, ro.slug AS resource_owner
       FROM feat_free_cast ffc
       JOIN spell sp ON sp.id = ffc.spell_id
       LEFT JOIN source o ON o.id = sp.source_id
       LEFT JOIN resource r ON r.id = ffc.resource_id
       LEFT JOIN source ro ON ro.id = r.source_id
      WHERE ffc.feat_id = ?
      ORDER BY sp.slug`,
    [featId],
  );
  return freeSpells(pack, rows);
}

async function featGrantedSpells(pack: Pack, featId: number): Promise<string[]> {
  const rows = await pack.port.all<{ slug: string; owner: string | null }>(
    `SELECT sp.slug, o.slug AS owner
       FROM feat_granted_spell fgs
       JOIN spell sp ON sp.id = fgs.spell_id
       LEFT JOIN source o ON o.id = sp.source_id
      WHERE fgs.feat_id = ?
      ORDER BY sp.slug`,
    [featId],
  );
  return rows.map((row) => reference(pack, row));
}

function freeSpells(pack: Pack, rows: readonly FreeSpellRow[]): PackFreeSpell[] {
  return rows.map((row) => ({
    spell: reference(pack, { slug: row.slug, owner: row.owner }),
    interval: row.interval,
    resource:
      row.resource_slug === null
        ? undefined
        : reference(pack, { slug: row.resource_slug, owner: row.resource_owner }),
  }));
}

async function featureSpells(pack: Pack, featureId: number): Promise<string[]> {
  const rows = await pack.port.all<{ slug: string; owner: string | null }>(
    `SELECT sp.slug, o.slug AS owner
       FROM feature_spell fs
       JOIN spell sp ON sp.id = fs.spell_id
       LEFT JOIN source o ON o.id = sp.source_id
      WHERE fs.feature_id = ?
      ORDER BY sp.slug`,
    [featureId],
  );
  return rows.map((row) => reference(pack, row));
}

async function grantedSpells(pack: Pack, featureId: number): Promise<PackGrantedSpell[]> {
  const rows = await pack.port.all<{
    slug: string;
    owner: string | null;
    grant_level: number | null;
    replaceable: number;
    swap_slug: string | null;
    swap_owner: string | null;
  }>(
    `SELECT sp.slug, o.slug AS owner, gs.grant_level, gs.replaceable,
            c.slug AS swap_slug, co.slug AS swap_owner
       FROM granted_spell gs
       JOIN spell sp ON sp.id = gs.spell_id
       LEFT JOIN source o ON o.id = sp.source_id
       LEFT JOIN class c ON c.id = gs.swap_class_id
       LEFT JOIN source co ON co.id = c.source_id
      WHERE gs.feature_id = ?
      ORDER BY sp.slug`,
    [featureId],
  );
  return rows.map((row) => ({
    spell: reference(pack, row),
    grantLevel: row.grant_level,
    replaceable: row.replaceable === 1,
    ...(row.swap_slug === null
      ? {}
      : { swapClass: reference(pack, { slug: row.swap_slug, owner: row.swap_owner }) }),
  }));
}

// ---- Backgrounds ----

async function backgrounds(pack: Pack, only: string | null = null): Promise<PackBackground[]> {
  const rows = await pack.port.all<{
    id: number;
    slug: string;
    name: string;
    description: string | null;
  }>(
    'SELECT id, slug, name, description FROM background WHERE source_id = ? AND slug = coalesce(?, slug) ORDER BY slug',
    [pack.sourceId, only],
  );

  const result: PackBackground[] = [];
  for (const row of rows) {
    result.push({
      key: row.slug,
      name: row.name,
      description: orUndefined(row.description),
      abilities: await backgroundAbilities(pack, row.id),
      originFeats: orAbsent(await backgroundOriginFeats(pack, row.id)),
      skills: orAbsent(await backgroundSkills(pack, row.id)),
      tools: orAbsent(await backgroundTools(pack, row.id)),
      toolChoice: await backgroundToolChoice(pack, row.id),
      startingEquipment: orAbsent(await startingEquipment(pack, 'background_id', row.id)),
      features: orAbsent(await ownerFeatures(pack, 'background_id', row.id)),
    });
  }
  return result;
}

async function backgroundAbilities(pack: Pack, backgroundId: number): Promise<AbilityCode[]> {
  const rows = await pack.port.all<{ code: AbilityCode }>(
    `SELECT a.code
       FROM background_ability ba JOIN ability a ON a.id = ba.ability_id
      WHERE ba.background_id = ?
      ORDER BY a.code`,
    [backgroundId],
  );
  return rows.map((row) => row.code);
}

async function backgroundOriginFeats(pack: Pack, backgroundId: number): Promise<string[]> {
  const rows = await pack.port.all<{ slug: string; owner: string | null }>(
    `SELECT f.slug, o.slug AS owner
       FROM background_origin_feat bof
       JOIN feat f ON f.id = bof.feat_id
       LEFT JOIN source o ON o.id = f.source_id
      WHERE bof.background_id = ?
      ORDER BY f.slug`,
    [backgroundId],
  );
  return rows.map((row) => reference(pack, row));
}

async function backgroundSkills(pack: Pack, backgroundId: number): Promise<PackSkillRef[]> {
  const rows = await pack.port.all<{ slug: string; owner: string | null }>(
    `SELECT s.slug, o.slug AS owner
       FROM background_skill bs
       JOIN skill s ON s.id = bs.skill_id
       LEFT JOIN source o ON o.id = s.source_id
      WHERE bs.background_id = ?
      ORDER BY s.slug`,
    [backgroundId],
  );
  return rows.map((row) => ({ skill: reference(pack, row) }));
}

async function backgroundTools(pack: Pack, backgroundId: number): Promise<PackToolRef[]> {
  const rows = await pack.port.all<{ slug: string; owner: string | null }>(
    `SELECT t.slug, o.slug AS owner
       FROM background_tool bt
       JOIN tool t ON t.id = bt.tool_id
       LEFT JOIN source o ON o.id = t.source_id
      WHERE bt.background_id = ?
      ORDER BY t.slug`,
    [backgroundId],
  );
  return rows.map((row) => ({ tool: reference(pack, row) }));
}

async function backgroundToolChoice(
  pack: Pack,
  backgroundId: number,
): Promise<PackProficiencyChoice | undefined> {
  const rule = await pack.port.get<{ choose: number }>(
    'SELECT choose FROM background_tool_choice_rule WHERE background_id = ?',
    [backgroundId],
  );
  if (rule === undefined) return undefined;
  const rows = await pack.port.all<{ slug: string; owner: string | null }>(
    `SELECT t.slug, o.slug AS owner
       FROM background_tool_choice c
       JOIN tool t ON t.id = c.tool_id
       LEFT JOIN source o ON o.id = t.source_id
      WHERE c.background_id = ?
      ORDER BY t.slug`,
    [backgroundId],
  );
  return { choose: rule.choose, from: rows.map((row) => reference(pack, row)) };
}

async function startingEquipment(
  pack: Pack,
  owner: 'class_id' | 'background_id',
  ownerId: number,
): Promise<PackStartingEquipment[]> {
  const rows = await pack.port.all<{ id: number; slug: string; name: string }>(
    `SELECT id, slug, name FROM starting_equipment_option
      WHERE ${owner} = ? ORDER BY option_no`,
    [ownerId],
  );
  const packages: PackStartingEquipment[] = [];
  for (const row of rows) {
    packages.push({
      key: row.slug,
      name: row.name,
      entries: await startingEquipmentEntries(pack, row.id),
    });
  }
  return packages;
}

async function startingEquipmentEntries(
  pack: Pack,
  optionId: number,
): Promise<PackStartingEquipment['entries']> {
  const rows = await pack.port.all<{
    entry_no: number;
    item_slug: string | null;
    item_owner: string | null;
    quantity: number | null;
    money_cp: number | null;
    choose: number | null;
  }>(
    `SELECT e.entry_no, i.slug AS item_slug, o.slug AS item_owner, e.quantity,
            e.money_cp, e.choose
       FROM starting_equipment_entry e
       LEFT JOIN item i ON i.id = e.item_id
       LEFT JOIN source o ON o.id = i.source_id
      WHERE e.option_id = ?
      ORDER BY e.entry_no`,
    [optionId],
  );
  const entries: PackStartingEquipment['entries'] = [];
  for (const row of rows) {
    if (row.item_slug !== null) {
      entries.push({
        item: reference(pack, { slug: row.item_slug, owner: row.item_owner }),
        quantity: row.quantity ?? 1,
      });
      continue;
    }
    if (row.money_cp !== null) {
      entries.push({ moneyCp: row.money_cp });
      continue;
    }
    const pool = await pack.port.all<{ slug: string; owner: string | null }>(
      `SELECT i.slug, o.slug AS owner
         FROM starting_equipment_choice_option c
         JOIN item i ON i.id = c.item_id
         LEFT JOIN source o ON o.id = i.source_id
        WHERE c.option_id = ? AND c.entry_no = ?
        ORDER BY i.slug`,
      [optionId, row.entry_no],
    );
    entries.push({
      choose: row.choose ?? 1,
      from: pool.map((item) => reference(pack, item)),
    });
  }
  return entries;
}

// ---- Classes and subclasses ----

async function classes(pack: Pack, only: string | null = null): Promise<PackClass[]> {
  const rows = await pack.port.all<{
    id: number;
    slug: string;
    name: string;
    hit_die: PackClass['hitDie'];
    casting_progression: PackClass['castingProgression'];
    prepared_change: NonNullable<PackClass['preparedChange']> | null;
    cantrip_change: NonNullable<PackClass['cantripChange']> | null;
    spellcasting_ability: AbilityCode | null;
  }>(
    `SELECT c.id, c.slug, c.name, c.hit_die, c.casting_progression, c.prepared_change,
            c.cantrip_change, a.code AS spellcasting_ability
       FROM class c LEFT JOIN ability a ON a.id = c.spellcasting_ability_id
      WHERE c.source_id = ? AND c.slug = coalesce(?, c.slug)
      ORDER BY c.slug`,
    [pack.sourceId, only],
  );

  const result: PackClass[] = [];
  for (const row of rows) {
    result.push({
      key: row.slug,
      name: row.name,
      hitDie: row.hit_die,
      spellcastingAbility: row.spellcasting_ability,
      castingProgression: row.casting_progression,
      grants: orAbsent(await grants(pack, row.id)),
      cantripCounts: orAbsent(await cantripCounts(pack, row.id)),
      cantripDamageDice: orAbsent(await cantripDamageDice(pack, row.id)),
      preparedCounts: orAbsent(await preparedCounts(pack, row.id)),
      attackCounts: orAbsent(await attackCounts(pack, row.id)),
      martialDieByLevel: orAbsent(await classMartialDie(pack, row.id)),
      preparedPool: orAbsent(await classPreparedPool(pack, row.id)),
      spellSlots: orAbsent(await spellSlots(pack, row.id)),
      slotRecovery: await slotRecovery(pack, row.id),
      preparedChange: row.prepared_change ?? undefined,
      cantripChange: row.cantrip_change ?? undefined,
      grantChanges: orAbsent(await grantChanges(pack, row.id)),
      savingThrows: orAbsent(await classSavingThrows(pack, row.id)),
      skills: orAbsent(await classSkills(pack, row.id)),
      tools: orAbsent(await classTools(pack, row.id)),
      skillChoice: await classChoice(pack, row.id, 'skill'),
      toolChoice: await classChoice(pack, row.id, 'tool'),
      armourTypes: orAbsent(await classArmourTypes(pack, row.id)),
      weaponCategories: orAbsent(await classWeaponCategories(pack, row.id)),
      masteryRequirements: orAbsent(await classMasteryRequirements(pack, row.id)),
      multiclassPrereqs: orAbsent(await classMulticlassPrereqs(pack, row.id)),
      multiclass: await classMulticlassTraits(pack, row.id),
      spells: orAbsent(await classSpells(pack, row.id)),
      resources: orAbsent(await resources(pack, 'class_id', row.id)),
      features: orAbsent(await ownerFeatures(pack, 'class_id', row.id)),
      startingEquipment: orAbsent(await startingEquipment(pack, 'class_id', row.id)),
      subclasses: orAbsent(await subclasses(pack, row.id)),
    });
  }
  return result;
}

async function classPreparedPool(
  pack: Pack,
  classId: number,
): Promise<NonNullable<PackClass['preparedPool']>> {
  const rows = await pack.port.all<{ level: number; slug: string; owner: string | null }>(
    `SELECT p.class_level AS level, c.slug, o.slug AS owner
       FROM class_prepared_pool p
       JOIN class c ON c.id = p.pool_class_id
       LEFT JOIN source o ON o.id = c.source_id
      WHERE p.class_id = ?
      ORDER BY p.class_level, o.slug, c.slug`,
    [classId],
  );
  const byLevel = new Map<number, string[]>();
  for (const row of rows) {
    const list = byLevel.get(row.level) ?? [];
    list.push(reference(pack, { owner: row.owner, slug: row.slug }));
    byLevel.set(row.level, list);
  }
  return [...byLevel.entries()].map(([level, classes]) => ({ level, classes }));
}

async function grants(
  pack: Pack,
  classId: number,
): Promise<NonNullable<PackClass['grants']>> {
  const rows = await pack.port.all<{ level: number; kind: string; opens: number }>(
    `SELECT class_level AS level, grant_kind AS kind, opens
       FROM class_grant_slot
      WHERE class_id = ?
      ORDER BY class_level, grant_kind`,
    [classId],
  );
  return rows;
}

async function grantChanges(
  pack: Pack,
  classId: number,
): Promise<NonNullable<PackClass['grantChanges']>> {
  return pack.port.all<NonNullable<PackClass['grantChanges']>[number]>(
    `SELECT grant_kind AS kind, change_rule AS change
       FROM class_grant_change
      WHERE class_id = ?
      ORDER BY grant_kind`,
    [classId],
  );
}

async function cantripCounts(
  pack: Pack,
  classId: number,
): Promise<NonNullable<PackClass['cantripCounts']>> {
  return pack.port.all<{ level: number; cantrips: number }>(
    `SELECT class_level AS level, cantrips
       FROM class_cantrip_count
      WHERE class_id = ?
      ORDER BY class_level`,
    [classId],
  );
}

async function cantripDamageDice(
  pack: Pack,
  classId: number,
): Promise<NonNullable<PackClass['cantripDamageDice']>> {
  const rows = await pack.port.all<{
    slug: string;
    owner: string | null;
    from_level: number;
    dice: string;
  }>(
    `SELECT sp.slug, o.slug AS owner, d.from_level, d.dice
       FROM cantrip_damage_dice d
       JOIN spell sp ON sp.id = d.spell_id
       LEFT JOIN source o ON o.id = sp.source_id
      WHERE d.class_id = ?
      ORDER BY o.slug, sp.slug, d.from_level`,
    [classId],
  );
  return rows.map((row) => ({
    spell: reference(pack, row),
    fromLevel: row.from_level,
    dice: row.dice,
  }));
}

async function preparedCounts(
  pack: Pack,
  classId: number,
): Promise<NonNullable<PackClass['preparedCounts']>> {
  return pack.port.all<{ level: number; maxPrepared: number }>(
    `SELECT class_level AS level, max_prepared AS maxPrepared
       FROM class_prepared_count
      WHERE class_id = ?
      ORDER BY class_level`,
    [classId],
  );
}

async function attackCounts(
  pack: Pack,
  classId: number,
): Promise<NonNullable<PackClass['attackCounts']>> {
  return pack.port.all<{ level: number; attacks: number }>(
    `SELECT class_level AS level, attacks
       FROM class_attack_count
      WHERE class_id = ?
      ORDER BY class_level`,
    [classId],
  );
}

async function spellSlots(
  pack: Pack,
  classId: number,
): Promise<NonNullable<PackClass['spellSlots']>> {
  return pack.port.all<{ level: number; slotLevel: number; slotCount: number }>(
    `SELECT class_level AS level, slot_level AS slotLevel, slot_count AS slotCount
       FROM class_spell_slot
      WHERE class_id = ?
      ORDER BY class_level, slot_level`,
    [classId],
  );
}

async function slotRecovery(pack: Pack, classId: number): Promise<PackClass['slotRecovery']> {
  const row = await pack.port.get<{ interval: NonNullable<PackClass['slotRecovery']> }>(
    'SELECT interval FROM class_slot_recovery WHERE class_id = ?',
    [classId],
  );
  if (row === undefined) return null;
  return row.interval;
}

async function classMartialDie(
  pack: Pack,
  classId: number,
): Promise<{ level: number; dieSides: number }[]> {
  return pack.port.all<{ level: number; dieSides: number }>(
    `SELECT class_level AS level, die_sides AS dieSides
       FROM class_martial_die
      WHERE class_id = ?
      ORDER BY class_level`,
    [classId],
  );
}

async function classSavingThrows(pack: Pack, classId: number): Promise<AbilityCode[]> {
  const rows = await pack.port.all<{ code: AbilityCode }>(
    `SELECT a.code
       FROM class_saving_throw cs JOIN ability a ON a.id = cs.ability_id
      WHERE cs.class_id = ?
      ORDER BY a.code`,
    [classId],
  );
  return rows.map((row) => row.code);
}

async function classSkills(pack: Pack, classId: number): Promise<{ skill: string }[]> {
  const rows = await pack.port.all<{ slug: string; owner: string | null }>(
    `SELECT s.slug, o.slug AS owner
       FROM class_skill cs
       JOIN skill s ON s.id = cs.skill_id
       LEFT JOIN source o ON o.id = s.source_id
      WHERE cs.class_id = ?
      ORDER BY s.slug`,
    [classId],
  );
  return rows.map((row) => ({ skill: reference(pack, row) }));
}

async function classTools(pack: Pack, classId: number): Promise<{ tool: string }[]> {
  const rows = await pack.port.all<{ slug: string; owner: string | null }>(
    `SELECT t.slug, o.slug AS owner
       FROM class_tool ct
       JOIN tool t ON t.id = ct.tool_id
       LEFT JOIN source o ON o.id = t.source_id
      WHERE ct.class_id = ?
      ORDER BY t.slug`,
    [classId],
  );
  return rows.map((row) => ({ tool: reference(pack, row) }));
}

async function classArmourTypes(pack: Pack, classId: number): Promise<ArmourType[]> {
  const rows = await pack.port.all<{ armour_type: ArmourType }>(
    'SELECT armour_type FROM class_armour_type WHERE class_id = ? ORDER BY armour_type',
    [classId],
  );
  return rows.map((row) => row.armour_type);
}

async function classMulticlassTraits(
  pack: Pack,
  classId: number,
): Promise<PackMulticlassTraits | undefined> {
  const declared = await pack.port.get<{ class_id: number }>(
    'SELECT class_id FROM class_multiclass_traits WHERE class_id = ?',
    [classId],
  );
  if (declared === undefined) return undefined;

  const tools = await pack.port.all<{ slug: string; owner: string | null }>(
    `SELECT t.slug, o.slug AS owner
       FROM class_multiclass_tool ct
       JOIN tool t ON t.id = ct.tool_id
       LEFT JOIN source o ON o.id = t.source_id
      WHERE ct.class_id = ?
      ORDER BY t.slug`,
    [classId],
  );
  const armour = await pack.port.all<{ armour_type: ArmourType }>(
    'SELECT armour_type FROM class_multiclass_armour_type WHERE class_id = ? ORDER BY armour_type',
    [classId],
  );
  const weapons = await pack.port.all<{ code: WeaponCategory }>(
    `SELECT wc.code FROM class_multiclass_weapon_category cwc
       JOIN weapon_category wc ON wc.id = cwc.category_id
      WHERE cwc.class_id = ?
      ORDER BY wc.code`,
    [classId],
  );
  return {
    tools: orAbsent(tools.map((row) => ({ tool: reference(pack, row) }))),
    skillChoice: await classChoice(pack, classId, 'multiclassSkill'),
    toolChoice: await classChoice(pack, classId, 'multiclassTool'),
    armourTypes: orAbsent(armour.map((row) => row.armour_type)),
    weaponCategories: orAbsent(weapons.map((row) => row.code)),
  };
}

const CLASS_CHOICE_TABLES = {
  skill: {
    pool: 'class_skill_choice',
    rule: 'class_skill_choice_rule',
    column: 'skill_id',
    kind: 'skill',
  },
  tool: {
    pool: 'class_tool_choice',
    rule: 'class_tool_choice_rule',
    column: 'tool_id',
    kind: 'tool',
  },
  multiclassSkill: {
    pool: 'class_multiclass_skill_choice',
    rule: 'class_multiclass_skill_choice_rule',
    column: 'skill_id',
    kind: 'skill',
  },
  multiclassTool: {
    pool: 'class_multiclass_tool_choice',
    rule: 'class_multiclass_tool_choice_rule',
    column: 'tool_id',
    kind: 'tool',
  },
} as const;

async function classChoice(
  pack: Pack,
  classId: number,
  kind: keyof typeof CLASS_CHOICE_TABLES,
): Promise<PackProficiencyChoice | undefined> {
  const tables = CLASS_CHOICE_TABLES[kind];
  const rule = await pack.port.get<{ choose: number }>(
    `SELECT choose FROM "${tables.rule}" WHERE class_id = ?`,
    [classId],
  );
  if (rule === undefined) return undefined;

  const rows = await pack.port.all<{ slug: string; owner: string | null }>(
    `SELECT t.slug, o.slug AS owner
       FROM "${tables.pool}" c
       JOIN "${tables.kind}" t ON t.id = c.${tables.column}
       LEFT JOIN source o ON o.id = t.source_id
      WHERE c.class_id = ?
      ORDER BY t.slug`,
    [classId],
  );
  return { choose: rule.choose, from: rows.map((row) => reference(pack, row)) };
}

async function classWeaponCategories(pack: Pack, classId: number): Promise<WeaponCategory[]> {
  const rows = await pack.port.all<{ code: WeaponCategory }>(
    `SELECT w.code
       FROM class_weapon_category cw JOIN weapon_category w ON w.id = cw.category_id
      WHERE cw.class_id = ?
      ORDER BY w.code`,
    [classId],
  );
  return rows.map((row) => row.code);
}

/** Rows are alternatives, so the export groups them back into one object per
 *  category. Ordering is by code on both sides. */
async function classMasteryRequirements(
  pack: Pack,
  classId: number,
): Promise<NonNullable<PackClass['masteryRequirements']>> {
  const rows = await pack.port.all<{ category: WeaponCategory; property: WeaponProperty }>(
    `SELECT wc.code AS category, wp.code AS property
       FROM class_mastery_property_requirement r
       JOIN weapon_category wc ON wc.id = r.category_id
       JOIN weapon_property wp ON wp.id = r.property_id
      WHERE r.class_id = ?
      ORDER BY wc.code, wp.code`,
    [classId],
  );
  const grouped = new Map<WeaponCategory, WeaponProperty[]>();
  for (const row of rows) {
    const properties = grouped.get(row.category);
    if (properties === undefined) {
      grouped.set(row.category, [row.property]);
      continue;
    }
    properties.push(row.property);
  }
  return [...grouped.entries()].map(([category, properties]) => ({
    category,
    properties,
  }));
}

/** One object per group, in group order, with the abilities in table order. */
async function classMulticlassPrereqs(
  pack: Pack,
  classId: number,
): Promise<NonNullable<PackClass['multiclassPrereqs']>> {
  const rows = await pack.port.all<{
    group_no: number;
    choose: number;
    ability: AbilityCode;
    min_score: number;
  }>(
    `SELECT r.group_no, r.choose, a.code AS ability, p.min_score
       FROM class_multiclass_prereq_rule r
       JOIN class_multiclass_prereq p
         ON p.class_id = r.class_id AND p.group_no = r.group_no
       JOIN ability a ON a.id = p.ability_id
      WHERE r.class_id = ?
      ORDER BY r.group_no, a.id`,
    [classId],
  );

  const grouped = new Map<number, { choose: number; minScore: number; from: AbilityCode[] }>();
  for (const row of rows) {
    const group = grouped.get(row.group_no);
    if (group === undefined) {
      grouped.set(row.group_no, {
        choose: row.choose,
        minScore: row.min_score,
        from: [row.ability],
      });
      continue;
    }
    group.from.push(row.ability);
  }
  return [...grouped.values()];
}

/** The list the class was written with. A spell another pack adds to it is
 *  that pack's to export. */
async function classSpells(pack: Pack, classId: number): Promise<string[]> {
  const rows = await pack.port.all<{ slug: string; owner: string | null }>(
    `SELECT sp.slug, o.slug AS owner
       FROM class_spell cs
       JOIN spell sp ON sp.id = cs.spell_id
       LEFT JOIN source o ON o.id = sp.source_id
      WHERE cs.class_id = ? AND (cs.source_id IS NULL OR cs.source_id = ?)
      ORDER BY sp.slug`,
    [classId, pack.sourceId],
  );
  return rows.map((row) => reference(pack, row));
}

interface SubclassRow {
  id: number;
  slug: string;
  name: string;
  unlock_level: number;
  recommended_level: number | null;
  casting_progression: SubclassCasting;
  spellcasting_ability: AbilityCode | null;
}

async function subclasses(pack: Pack, classId: number): Promise<PackSubclass[]> {
  const rows = await pack.port.all<SubclassRow>(
    `SELECT s.id, s.slug, s.name, s.unlock_level, s.recommended_level, s.casting_progression,
            a.code AS spellcasting_ability
       FROM subclass s
       LEFT JOIN ability a ON a.id = s.spellcasting_ability_id
      WHERE s.source_id = ? AND s.class_id = ?
      ORDER BY s.slug`,
    [pack.sourceId, classId],
  );

  const result: PackSubclass[] = [];
  for (const row of rows) result.push(await subclassEntry(pack, row));
  return result;
}

/** A subclass this pack owns but attaches to a class another pack declares.
 *  The import reads these from the top-level `subclasses` array; the export
 *  used to walk only each class's nested rows and dropped them. */
async function detachedSubclasses(pack: Pack): Promise<PackSubclassEntry[]> {
  const rows = await pack.port.all<SubclassRow & { class_slug: string; class_owner: string }>(
    `SELECT s.id, s.slug, s.name, s.unlock_level, s.recommended_level, s.casting_progression,
            a.code AS spellcasting_ability,
            c.slug AS class_slug, co.slug AS class_owner
       FROM subclass s
       JOIN class c ON c.id = s.class_id
       JOIN source co ON co.id = c.source_id
       LEFT JOIN ability a ON a.id = s.spellcasting_ability_id
      WHERE s.source_id = ? AND c.source_id <> ?
      ORDER BY co.slug, c.slug, s.slug`,
    [pack.sourceId, pack.sourceId],
  );
  return entriesWithClass(pack, rows);
}

async function entriesWithClass(
  pack: Pack,
  rows: (SubclassRow & { class_slug: string; class_owner: string })[],
): Promise<PackSubclassEntry[]> {
  const result: PackSubclassEntry[] = [];
  for (const row of rows) {
    result.push({
      ...(await subclassEntry(pack, row)),
      class: reference(pack, { slug: row.class_slug, owner: row.class_owner }),
    });
  }
  return result;
}

/** The features this pack gives to subclasses another pack declares. */
async function extendedSubclasses(pack: Pack): Promise<PackSubclassFeatures[]> {
  const rows = await pack.port.all<{ id: number; slug: string; owner: string }>(
    `SELECT DISTINCT s.id, s.slug, so.slug AS owner
       FROM feature f
       JOIN subclass s ON s.id = f.subclass_id
       JOIN source so ON so.id = s.source_id
      WHERE f.source_id = ? AND s.source_id <> ?
      ORDER BY so.slug, s.slug`,
    [pack.sourceId, pack.sourceId],
  );

  const result: PackSubclassFeatures[] = [];
  for (const row of rows) {
    result.push({
      subclass: reference(pack, { slug: row.slug, owner: row.owner }),
      features: await ownerFeatures(pack, 'subclass_id', row.id),
    });
  }
  return result;
}

async function subclassEntry(pack: Pack, row: SubclassRow): Promise<PackSubclass> {
  return {
    key: row.slug,
    name: row.name,
    unlockLevel: row.unlock_level,
    recommendedLevel: row.recommended_level ?? undefined,
    skills: orAbsent(await subclassSkills(pack, row.id)),
    tools: orAbsent(await subclassTools(pack, row.id)),
    armourTypes: orAbsent(await subclassArmourTypes(pack, row.id)),
    ...(row.spellcasting_ability === null
      ? {}
      : { spellcastingAbility: row.spellcasting_ability }),
    ...(row.casting_progression === 'none'
      ? {}
      : { castingProgression: row.casting_progression }),
    cantripCounts: orAbsent(await subclassCantripCounts(pack, row.id)),
    preparedCounts: orAbsent(await subclassPreparedCounts(pack, row.id)),
    spellSlots: orAbsent(await subclassSpellSlots(pack, row.id)),
    spells: orAbsent(await subclassSpells(pack, row.id)),
    features: orAbsent(await ownerFeatures(pack, 'subclass_id', row.id)),
  };
}

async function subclassSkills(pack: Pack, subclassId: number): Promise<{ skill: string }[]> {
  const rows = await pack.port.all<{ slug: string; owner: string | null }>(
    `SELECT s.slug, o.slug AS owner
       FROM subclass_skill ss
       JOIN skill s ON s.id = ss.skill_id
       LEFT JOIN source o ON o.id = s.source_id
      WHERE ss.subclass_id = ?
      ORDER BY s.slug`,
    [subclassId],
  );
  return rows.map((row) => ({ skill: reference(pack, row) }));
}

async function subclassTools(pack: Pack, subclassId: number): Promise<{ tool: string }[]> {
  const rows = await pack.port.all<{ slug: string; owner: string | null }>(
    `SELECT t.slug, o.slug AS owner
       FROM subclass_tool st
       JOIN tool t ON t.id = st.tool_id
       LEFT JOIN source o ON o.id = t.source_id
      WHERE st.subclass_id = ?
      ORDER BY t.slug`,
    [subclassId],
  );
  return rows.map((row) => ({ tool: reference(pack, row) }));
}

async function subclassArmourTypes(pack: Pack, subclassId: number): Promise<ArmourType[]> {
  const rows = await pack.port.all<{ armour_type: ArmourType }>(
    'SELECT armour_type FROM subclass_armour_type WHERE subclass_id = ? ORDER BY armour_type',
    [subclassId],
  );
  return rows.map((row) => row.armour_type);
}

async function subclassCantripCounts(
  pack: Pack,
  subclassId: number,
): Promise<NonNullable<PackSubclass['cantripCounts']>> {
  return pack.port.all<{ level: number; cantrips: number }>(
    `SELECT class_level AS level, cantrips
       FROM subclass_cantrip_count
      WHERE subclass_id = ?
      ORDER BY class_level`,
    [subclassId],
  );
}

async function subclassPreparedCounts(
  pack: Pack,
  subclassId: number,
): Promise<NonNullable<PackSubclass['preparedCounts']>> {
  return pack.port.all<{ level: number; maxPrepared: number }>(
    `SELECT class_level AS level, max_prepared AS maxPrepared
       FROM subclass_prepared_count
      WHERE subclass_id = ?
      ORDER BY class_level`,
    [subclassId],
  );
}

async function subclassSpellSlots(
  pack: Pack,
  subclassId: number,
): Promise<NonNullable<PackSubclass['spellSlots']>> {
  return pack.port.all<{ level: number; slotLevel: number; slotCount: number }>(
    `SELECT class_level AS level, slot_level AS slotLevel, slot_count AS slotCount
       FROM subclass_spell_slot
      WHERE subclass_id = ?
      ORDER BY class_level, slot_level`,
    [subclassId],
  );
}

async function subclassSpells(pack: Pack, subclassId: number): Promise<string[]> {
  const rows = await pack.port.all<{ slug: string; owner: string | null }>(
    `SELECT sp.slug, o.slug AS owner
       FROM subclass_spell ss
       JOIN spell sp ON sp.id = ss.spell_id
       LEFT JOIN source o ON o.id = sp.source_id
      WHERE ss.subclass_id = ?
      ORDER BY sp.slug`,
    [subclassId],
  );
  return rows.map((row) => reference(pack, row));
}

// ---- Feats and effects ----

async function feats(pack: Pack, only: string | null = null): Promise<PackFeat[]> {
  const rows = await pack.port.all<{
    id: number;
    slug: string;
    name: string;
    description: string;
    category: FeatCategory;
    min_level: number | null;
    repeatable: number;
    ability_prereq_mode: 'all' | 'any';
    free_cast: 'at_will' | 'short_rest' | 'long_rest' | null;
    free_cast_resource_slug: string | null;
    free_cast_resource_owner: string | null;
    prereq_text: string | null;
  }>(
    `SELECT f.id, f.slug, f.name, f.description, fc.code AS category,
            f.min_level, f.repeatable, f.ability_prereq_mode, f.prereq_text,
            f.free_cast, r.slug AS free_cast_resource_slug, ro.slug AS free_cast_resource_owner
       FROM feat f JOIN feat_category fc ON fc.id = f.category_id
       LEFT JOIN feat_free_cast_resource ffr ON ffr.feat_id = f.id
       LEFT JOIN resource r ON r.id = ffr.resource_id
       LEFT JOIN source ro ON ro.id = r.source_id
      WHERE f.source_id = ? AND f.slug = coalesce(?, f.slug)
      ORDER BY f.slug`,
    [pack.sourceId, only],
  );

  const result: PackFeat[] = [];
  for (const row of rows) {
    result.push({
      key: row.slug,
      name: row.name,
      description: row.description,
      category: row.category,
      abilityPrereqs: orAbsent(await abilityPrereqs(pack, row.id)),
      abilityPrereqMode: row.ability_prereq_mode === 'any' ? 'any' : undefined,
      minLevel: orUndefined(row.min_level),
      repeatable: row.repeatable === 1 ? true : undefined,
      featurePrereqs: orAbsent(await featFeaturePrereqs(pack, row.id)),
      prereqText: orUndefined(row.prereq_text),
      effects: orAbsent(await junctionEffects(pack, 'feat_effect', row.id)),
      choices: orAbsent(await featChoices(pack, row.id)),
      resources: orAbsent(await resources(pack, 'feat_id', row.id)),
      freeCast: row.free_cast ?? undefined,
      freeCastResource:
        row.free_cast_resource_slug === null
          ? undefined
          : reference(pack, {
              slug: row.free_cast_resource_slug,
              owner: row.free_cast_resource_owner,
            }),
      freeSpells: orAbsent(await featFreeSpells(pack, row.id)),
      grantedSpells: orAbsent(await featGrantedSpells(pack, row.id)),
    });
  }
  return result;
}

async function featFeaturePrereqs(
  pack: Pack,
  featId: number,
): Promise<PackFeaturePrereqGroup[]> {
  const rows = await pack.port.all<{
    group_no: number;
    choose: number;
    slug: string;
    owner: string | null;
  }>(
    `SELECT g.group_no, g.choose, f.slug, o.slug AS owner
       FROM feat_prereq_feature_group g
       JOIN feat_prereq_feature_option r ON r.feat_id = g.feat_id AND r.group_no = g.group_no
       JOIN feature f ON f.id = r.feature_id
       LEFT JOIN source o ON o.id = f.source_id
      WHERE g.feat_id = ?
      ORDER BY g.group_no, f.slug`,
    [featId],
  );
  const groups = new Map<number, PackFeaturePrereqGroup>();
  for (const row of rows) {
    const group = groups.get(row.group_no);
    const ref = reference(pack, row);
    if (group === undefined) {
      groups.set(row.group_no, { choose: row.choose, from: [ref] });
      continue;
    }
    group.from.push(ref);
  }
  return [...groups.values()];
}

async function abilityPrereqs(pack: Pack, featId: number): Promise<PackAbilityPrereq[]> {
  const rows = await pack.port.all<{ ability: AbilityCode; min_score: number }>(
    `SELECT a.code AS ability, p.min_score
       FROM feat_ability_prereq p JOIN ability a ON a.id = p.ability_id
      WHERE p.feat_id = ?
      ORDER BY a.code`,
    [featId],
  );
  return rows.map((row) => ({ ability: row.ability, minScore: row.min_score }));
}

interface EffectRow {
  id: number;
  slug: string;
  name: string;
  description: string | null;
  base_value: number;
}

async function junctionEffects(
  pack: Pack,
  junction: EffectJunction,
  parentId: number,
): Promise<PackEffect[]> {
  const rows = await pack.port.all<EffectRow>(
    `SELECT e.id, e.slug, e.name, e.description, e.base_value
       FROM effect e JOIN ${junction} j ON j.effect_id = e.id
      WHERE j.${EFFECT_JUNCTIONS[junction]} = ? AND e.source_id = ?
      ORDER BY e.slug`,
    [parentId, pack.sourceId],
  );

  const effects: PackEffect[] = [];
  for (const row of rows) {
    effects.push(await effect(pack, row));
  }
  return effects;
}

/** The pack's own effects no feat, feature, spell or item carries: the file's
 *  top-level `effects` collection. */
async function unlinkedEffects(pack: Pack): Promise<PackEffect[]> {
  const rows = await pack.port.all<EffectRow>(
    `SELECT e.id, e.slug, e.name, e.description, e.base_value
       FROM effect e
      WHERE e.source_id = ?
        AND NOT EXISTS (SELECT 1 FROM feat_effect WHERE effect_id = e.id)
        AND NOT EXISTS (SELECT 1 FROM feature_effect WHERE effect_id = e.id)
        AND NOT EXISTS (SELECT 1 FROM spell_effect WHERE effect_id = e.id)
        AND NOT EXISTS (SELECT 1 FROM item_effect WHERE effect_id = e.id)
        AND NOT EXISTS (SELECT 1 FROM invocation_effect WHERE effect_id = e.id)
      ORDER BY e.slug`,
    [pack.sourceId],
  );

  const effects: PackEffect[] = [];
  for (const row of rows) {
    effects.push(await effect(pack, row));
  }
  return effects;
}

async function effect(pack: Pack, row: EffectRow): Promise<PackEffect> {
  return {
    key: row.slug,
    name: row.name,
    description: orUndefined(row.description),
    baseValue: row.base_value,
    armourClass: await effectArmourClass(pack, row.id),
    speeds: orAbsent(await effectSpeeds(pack, row.id)),
    senses: orAbsent(await effectSenses(pack, row.id)),
    crit: await effectCrit(pack, row.id),
    size: await effectSize(pack, row.id),
    weaponProperties: orAbsent(await effectWeaponProperties(pack, row.id)),
    languages: orAbsent(await effectLanguages(pack, row.id)),
    conditionModifiers: orAbsent(await effectConditionModifiers(pack, row.id)),
    damageModifiers: orAbsent(await effectDamageModifiers(pack, row.id)),
    saveProficiencies: orAbsent(await effectSaveProficiencies(pack, row.id)),
    actionOverrides: orAbsent(await effectActionOverrides(pack, row.id)),
    extraActions: await effectExtraActions(pack, row.id),
    hpMaxPerLevel: await effectHpMaxPerLevel(pack, row.id),
    weaponStyle: await effectWeaponStyle(pack, row.id),
    attunementMax: await effectAttunementMax(pack, row.id),
    cantripRange: await effectCantripRange(pack, row.id),
    rollModifiers: orAbsent(await rollModifiers(pack, row.id)),
    recharge: await recharge(pack, row.id),
    modifiers: orAbsent(await effectModifiers(pack, row.id)),
    traits: orAbsent(await effectTraits(pack, row.id)),
    whileActive: await effectWhileActive(pack, row.id),
  };
}

async function effectTraits(pack: Pack, effectId: number): Promise<PackEffectTrait[]> {
  const rows = await pack.port.all<{
    kind: PackEffectTrait['kind'];
    amount: number | null;
    ability: AbilityCode | null;
    spell_slug: string | null;
    spell_owner: string | null;
    resource_slug: string | null;
    resource_owner: string | null;
  }>(
    `SELECT t.kind, t.amount, a.code AS ability,
            s.slug AS spell_slug, so.slug AS spell_owner,
            r.slug AS resource_slug, ro.slug AS resource_owner
       FROM effect_trait t
       LEFT JOIN ability a ON a.id = t.ability_id
       LEFT JOIN spell s ON s.id = t.spell_id
       LEFT JOIN source so ON so.id = s.source_id
       LEFT JOIN resource r ON r.id = t.resource_id
       LEFT JOIN source ro ON ro.id = r.source_id
      WHERE t.effect_id = ?
      ORDER BY t.kind`,
    [effectId],
  );
  return rows.map((row) => ({
    kind: row.kind,
    amount: row.amount ?? undefined,
    ability: row.ability ?? undefined,
    spell: optionalReference(pack, row.spell_slug, row.spell_owner),
    resource: optionalReference(pack, row.resource_slug, row.resource_owner),
  }));
}

function optionalReference(
  pack: Pack,
  slug: string | null,
  owner: string | null,
): string | undefined {
  if (slug === null) return undefined;
  return reference(pack, { slug, owner });
}

async function effectWhileActive(pack: Pack, effectId: number): Promise<string | undefined> {
  const row = await pack.port.get<{ slug: string; owner: string | null }>(
    `SELECT w.slug, o.slug AS owner
       FROM effect e
       JOIN effect w ON w.id = e.while_effect_id
       LEFT JOIN source o ON o.id = w.source_id
      WHERE e.id = ?`,
    [effectId],
  );
  if (row === undefined) return undefined;
  return reference(pack, row);
}

async function effectArmourClass(
  pack: Pack,
  effectId: number,
): Promise<PackEffectArmourClass | undefined> {
  const row = await pack.port.get<{
    kind: 'formula' | 'bonus' | 'minimum';
    base_ac: number;
    requires_no_armour: number;
    requires_no_shield: number;
    requires_no_heavy_armour: number;
    requires_armour: number;
  }>(
    `SELECT kind, base_ac, requires_no_armour, requires_no_shield,
            requires_no_heavy_armour, requires_armour
       FROM effect_armour_class WHERE effect_id = ?`,
    [effectId],
  );
  if (row === undefined) return undefined;
  const abilities = await pack.port.all<{ ability: AbilityCode }>(
    `SELECT a.code AS ability
       FROM effect_armour_class_ability m JOIN ability a ON a.id = m.ability_id
      WHERE m.effect_id = ?
      ORDER BY a.code`,
    [effectId],
  );
  const requiresNoArmour =
    row.kind === 'formula'
      ? row.requires_no_armour === 1
        ? undefined
        : false
      : row.requires_no_armour === 1
        ? true
        : undefined;
  return {
    kind: row.kind,
    base: row.base_ac,
    abilities: orAbsent(abilities.map((entry) => entry.ability)),
    requiresNoArmour,
    requiresNoShield: row.requires_no_shield === 1 ? true : undefined,
    requiresNoHeavyArmour: row.requires_no_heavy_armour === 1 ? true : undefined,
    requiresArmour: row.requires_armour === 1 ? true : undefined,
  };
}

/** One is the column's default, so a pack never needs to say it. */
function writtenMultiplier(multiplier: number): number | undefined {
  if (multiplier > 1) return multiplier;
  return undefined;
}

async function effectSpeeds(
  pack: Pack,
  effectId: number,
): Promise<PackEffectSpeed[]> {
  const rows = await pack.port.all<{
    kind: SpeedKind;
    speed_delta: number;
    multiplier: number;
    fixed_speed: number | null;
  }>(
    `SELECT kind, speed_delta, multiplier, fixed_speed FROM effect_speed
      WHERE effect_id = ? ORDER BY kind`,
    [effectId],
  );
  const byLevel = await pack.port.all<{ owner_level: number; speed_delta: number }>(
    `SELECT owner_level, speed_delta FROM effect_speed_by_level
      WHERE effect_id = ? ORDER BY owner_level`,
    [effectId],
  );
  return rows.map((row) => ({
    kind: row.kind,
    speedDelta: row.speed_delta,
    multiplier: writtenMultiplier(row.multiplier),
    fixed: row.fixed_speed ?? undefined,
    byLevel:
      row.kind === 'walk'
        ? orAbsent(
            byLevel.map((entry) => ({
              level: entry.owner_level,
              speedDelta: entry.speed_delta,
            })),
          )
        : undefined,
  }));
}

async function effectSenses(pack: Pack, effectId: number): Promise<PackSense[]> {
  const rows = await pack.port.all<{ kind: SenseKind; range_feet: number }>(
    `SELECT kind, range_feet FROM effect_sense
      WHERE effect_id = ? ORDER BY kind`,
    [effectId],
  );
  return rows.map((row) => ({ kind: row.kind, rangeFeet: row.range_feet }));
}

async function effectCrit(pack: Pack, effectId: number): Promise<PackEffectCrit | undefined> {
  const row = await pack.port.get<{ threshold: number }>(
    'SELECT threshold FROM effect_crit WHERE effect_id = ?',
    [effectId],
  );
  if (row === undefined) return undefined;
  return { threshold: row.threshold };
}

async function effectSize(pack: Pack, effectId: number): Promise<SpeciesSize | undefined> {
  const row = await pack.port.get<{ size: SpeciesSize }>(
    'SELECT size FROM effect_size WHERE effect_id = ?',
    [effectId],
  );
  if (row === undefined) return undefined;
  return row.size;
}

async function effectWeaponProperties(pack: Pack, effectId: number): Promise<WeaponProperty[]> {
  const rows = await pack.port.all<{ code: WeaponProperty }>(
    `SELECT wp.code
       FROM effect_weapon_property p JOIN weapon_property wp ON wp.id = p.property_id
      WHERE p.effect_id = ?
      ORDER BY wp.code`,
    [effectId],
  );
  return rows.map((row) => row.code);
}

async function effectLanguages(pack: Pack, effectId: number): Promise<string[]> {
  const rows = await pack.port.all<{ slug: string; owner: string | null }>(
    `SELECT l.slug, o.slug AS owner
       FROM effect_language el
       JOIN language l ON l.id = el.language_id
       LEFT JOIN source o ON o.id = l.source_id
      WHERE el.effect_id = ?
      ORDER BY o.slug, l.slug`,
    [effectId],
  );
  return rows.map((row) => reference(pack, row));
}

async function effectDamageModifiers(
  pack: Pack,
  effectId: number,
): Promise<PackDamageModifierRef[]> {
  const rows = await pack.port.all<{ damage_type: string; relation: DamageRelation }>(
    `SELECT dt.slug AS damage_type, m.relation
       FROM effect_damage_modifier m
       JOIN damage_type dt ON dt.id = m.damage_type_id
      WHERE m.effect_id = ?
      ORDER BY dt.slug, m.relation`,
    [effectId],
  );
  return rows.map((row) => ({
    damageType: row.damage_type,
    relation: row.relation,
  }));
}

async function effectSaveProficiencies(
  pack: Pack,
  effectId: number,
): Promise<AbilityCode[]> {
  const rows = await pack.port.all<{ ability: AbilityCode }>(
    `SELECT a.code AS ability
       FROM effect_save_proficiency m
       JOIN ability a ON a.id = m.ability_id
      WHERE m.effect_id = ?
      ORDER BY a.code`,
    [effectId],
  );
  return rows.map((row) => row.ability);
}

async function effectActionOverrides(
  pack: Pack,
  effectId: number,
): Promise<PackActionOverride[]> {
  const rows = await pack.port.all<{
    action: string;
    activation: PackActionOverride['activation'];
  }>(
    `SELECT action, activation
       FROM effect_action_override
      WHERE effect_id = ?
      ORDER BY action`,
    [effectId],
  );
  return rows.map((row) => ({ action: row.action, activation: row.activation }));
}

async function effectExtraActions(
  pack: Pack,
  effectId: number,
): Promise<number | undefined> {
  const row = await pack.port.get<{ amount: number }>(
    'SELECT amount FROM effect_extra_action WHERE effect_id = ?',
    [effectId],
  );
  return row?.amount;
}

async function effectHpMaxPerLevel(
  pack: Pack,
  effectId: number,
): Promise<number | undefined> {
  const row = await pack.port.get<{ per_level: number }>(
    'SELECT per_level FROM effect_hp_max WHERE effect_id = ?',
    [effectId],
  );
  return row?.per_level;
}

async function effectWeaponStyle(
  pack: Pack,
  effectId: number,
): Promise<PackWeaponStyle | undefined> {
  const row = await pack.port.get<{
    off_hand_modifier: number;
    two_handed_minimum: number | null;
  }>(
    `SELECT off_hand_modifier, two_handed_minimum
       FROM effect_weapon_style WHERE effect_id = ?`,
    [effectId],
  );
  if (row === undefined) return undefined;
  return {
    offHandModifier: row.off_hand_modifier === 1 ? true : undefined,
    twoHandedMinimum: orUndefined(row.two_handed_minimum),
  };
}

async function effectCantripRange(
  pack: Pack,
  effectId: number,
): Promise<PackEffect['cantripRange']> {
  const row = await pack.port.get<{
    slug: string;
    owner: string | null;
    owner_level: number;
    min_range: number;
    bonus_range: number;
    per_level: number;
    spell_picked: number;
  }>(
    `SELECT c.slug, o.slug AS owner, r.owner_level, r.min_range, r.bonus_range,
            r.per_level, r.spell_picked
       FROM effect_cantrip_range r
       JOIN class c ON c.id = r.class_id
       LEFT JOIN source o ON o.id = c.source_id
      WHERE r.effect_id = ?`,
    [effectId],
  );
  if (row === undefined) return undefined;
  return {
    class: reference(pack, row),
    ownerLevel: row.owner_level,
    minRange: row.min_range,
    bonusRange: row.bonus_range,
    ...(row.per_level === 1 ? { perLevel: true } : {}),
    ...(row.spell_picked === 1 ? { picked: true } : {}),
  };
}

async function effectAttunementMax(
  pack: Pack,
  effectId: number,
): Promise<number | undefined> {
  const row = await pack.port.get<{ max_items: number }>(
    'SELECT max_items FROM effect_attunement WHERE effect_id = ?',
    [effectId],
  );
  return row?.max_items;
}

async function effectConditionModifiers(
  pack: Pack,
  effectId: number,
): Promise<PackConditionModifier[]> {
  const rows = await pack.port.all<{
    slug: string;
    owner: string | null;
    relation: DamageRelation;
  }>(
    `SELECT c.slug, o.slug AS owner, m.relation
       FROM effect_condition_modifier m
       JOIN condition c ON c.id = m.condition_id
       LEFT JOIN source o ON o.id = c.source_id
      WHERE m.effect_id = ?
      ORDER BY o.slug, c.slug, m.relation`,
    [effectId],
  );
  return rows.map((row) => ({
    condition: reference(pack, row),
    relation: row.relation,
  }));
}

async function rollModifiers(pack: Pack, effectId: number): Promise<PackRollModifier[]> {
  const rows = await pack.port.all<{
    modifier_id: number;
    scope: string;
    ability: AbilityCode | null;
    kind: PackRollModifier['kind'];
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
    spell_cantrip: number;
    spell_school: SpellSchool | null;
    spell_class_slug: string | null;
    spell_class_owner: string | null;
    spell_damage_type: string | null;
    skill_slug: string | null;
    skill_owner: string | null;
    min_amount: number | null;
    spell_picked: number;
  }>(
    `SELECT m.id AS modifier_id, rs.code AS scope, ab.code AS ability, m.kind, m.amount, m.dice,
            dt.slug AS damage_type, m.trigger_text, ba.code AS basis,
            m.multiplier_num, m.multiplier_den, m.when_kind,
            wa.code AS when_ability, m.when_min, m.limit_kind, m.weapon_range,
            m.spell_cantrip, m.spell_school, sc.slug AS spell_class_slug,
            sco.slug AS spell_class_owner, sdt.slug AS spell_damage_type,
            sk.slug AS skill_slug, sko.slug AS skill_owner, m.min_amount,
            m.spell_picked
       FROM effect_roll_modifier m
       JOIN roll_scope rs ON rs.id = m.scope_id
       LEFT JOIN ability ab ON ab.id = m.ability_id
       LEFT JOIN ability ba ON ba.id = m.basis_id
       LEFT JOIN ability wa ON wa.id = m.when_ability_id
       LEFT JOIN damage_type dt ON dt.id = m.damage_type_id
       LEFT JOIN class sc ON sc.id = m.spell_class_id
       LEFT JOIN source sco ON sco.id = sc.source_id
       LEFT JOIN damage_type sdt ON sdt.id = m.spell_damage_type_id
       LEFT JOIN skill sk ON sk.id = m.skill_id
       LEFT JOIN source sko ON sko.id = sk.source_id
      WHERE m.effect_id = ?
      ORDER BY rs.code, IFNULL(ab.code, ''), m.kind, m.when_kind, IFNULL(sk.slug, '')`,
    [effectId],
  );
  const byLevel = await pack.port.all<{
    modifier_id: number;
    owner_level: number;
    amount: number | null;
    dice: string | null;
  }>(
    `SELECT modifier_id, owner_level, amount, dice
       FROM effect_roll_modifier_by_level
      WHERE modifier_id IN (SELECT id FROM effect_roll_modifier WHERE effect_id = ?)
      ORDER BY modifier_id, owner_level`,
    [effectId],
  );

  return rows.map((row) => ({
    scope: row.scope,
    kind: row.kind,
    amount: isBasis(row.kind) ? undefined : row.amount,
    dice: orUndefined(row.dice),
    damageType: orUndefined(row.damage_type),
    triggerText: orUndefined(row.trigger_text),
    ability: orUndefined(row.ability),
    basis: orUndefined(row.basis),
    multiplier:
      row.multiplier_num === 1 && row.multiplier_den === 1
        ? undefined
        : { numerator: row.multiplier_num, denominator: row.multiplier_den },
    when: exportedCondition(row),
    limit: row.limit_kind === 'none' ? undefined : row.limit_kind,
    weaponRange: orUndefined(row.weapon_range),
    spell: exportedSpellFilter(pack, row),
    ...(row.skill_slug === null
      ? {}
      : { skill: reference(pack, { slug: row.skill_slug, owner: row.skill_owner }) }),
    minAmount: orUndefined(row.min_amount),
    byLevel: orAbsent(
      byLevel
        .filter((entry) => entry.modifier_id === row.modifier_id)
        .map((entry) => ({
          level: entry.owner_level,
          amount: entry.amount ?? undefined,
          dice: entry.dice ?? undefined,
        })),
    ),
  }));
}

function exportedSpellFilter(
  pack: Pack,
  row: {
    spell_cantrip: number;
    spell_school: SpellSchool | null;
    spell_class_slug: string | null;
    spell_class_owner: string | null;
    spell_damage_type: string | null;
    spell_picked: number;
  },
): PackSpellFilter | undefined {
  const filter: PackSpellFilter = {};
  if (row.spell_cantrip === 1) filter.cantrip = true;
  if (row.spell_class_slug !== null) {
    filter.class = reference(pack, { slug: row.spell_class_slug, owner: row.spell_class_owner });
  }
  if (row.spell_school !== null) filter.school = row.spell_school;
  if (row.spell_damage_type !== null) filter.damageType = row.spell_damage_type;
  if (row.spell_picked === 1) filter.picked = true;
  if (Object.keys(filter).length === 0) return undefined;
  return filter;
}

function isBasis(kind: PackRollModifier['kind']): boolean {
  return kind === 'proficiency' || kind === 'ability' || kind === 'level';
}

function exportedCondition(row: {
  when_kind: 'always' | 'proficient' | 'not_proficient' | 'ability_at_least';
  when_ability: AbilityCode | null;
  when_min: number | null;
}): PackRollCondition | undefined {
  if (row.when_kind === 'always') return undefined;
  if (row.when_kind === 'ability_at_least') {
    if (row.when_ability === null || row.when_min === null) return undefined;
    return { kind: 'ability_at_least', ability: row.when_ability, score: row.when_min };
  }
  return { kind: row.when_kind };
}

async function recharge(pack: Pack, effectId: number): Promise<PackRecharge | undefined> {
  const row = await pack.port.get<{
    interval: PackRecharge['interval'];
    uses_max: number;
    short_rest_returns: number | null;
  }>(
    'SELECT interval, uses_max, short_rest_returns FROM effect_recharge WHERE effect_id = ?',
    [effectId],
  );
  if (row === undefined) return undefined;

  return {
    interval: row.interval,
    usesMax: row.uses_max,
    shortRestReturns: orUndefined(row.short_rest_returns),
    levelBonuses: orAbsent(
      await pack.port.all<{ classLevel: number; usesBonus: number }>(
        `SELECT class_level AS classLevel, uses_bonus AS usesBonus
           FROM effect_recharge_level_bonus
          WHERE effect_id = ?
          ORDER BY class_level`,
        [effectId],
      ),
    ),
  };
}

async function effectModifiers(pack: Pack, effectId: number): Promise<PackAbilityModifier[]> {
  const rows = await pack.port.all<{
    ability: AbilityCode;
    amount: number;
    max_score: number;
    max_delta: number | null;
    sets_to_personal_max: number;
  }>(
    `SELECT a.code AS ability, m.amount, m.max_score, m.max_delta, m.sets_to_personal_max
       FROM effect_modifier m JOIN ability a ON a.id = m.ability_id
      WHERE m.effect_id = ?
      ORDER BY a.code`,
    [effectId],
  );

  const modifiers: PackAbilityModifier[] = [];
  for (const row of rows) {
    const modifier: PackAbilityModifier = {
      ability: row.ability,
      amount: row.amount,
      maxScore: row.max_score,
      maxDelta: orUndefined(row.max_delta),
    };
    if (row.sets_to_personal_max === 1) modifier.setsToPersonalMax = true;
    modifiers.push(modifier);
  }
  return modifiers;
}

// ---- Spells ----

async function invocations(pack: Pack, only: string | null = null): Promise<PackInvocation[]> {
  const rows = await pack.port.all<{
    id: number;
    slug: string;
    name: string;
    description: string;
    min_level: number;
    repeatable: number;
  }>(
    `SELECT id, slug, name, description, min_level, repeatable
       FROM invocation WHERE source_id = ? AND slug = coalesce(?, slug) ORDER BY slug`,
    [pack.sourceId, only],
  );
  const result: PackInvocation[] = [];
  for (const row of rows) {
    result.push({
      key: row.slug,
      name: row.name,
      description: row.description,
      minLevel: row.min_level === 1 ? undefined : row.min_level,
      repeatable: row.repeatable === 1 ? true : undefined,
      featurePrereqs: orAbsent(await invocationReferenceList(pack, 'invocation_prereq_feature', 'feature', row.id)),
      invocationPrereqs: orAbsent(
        await invocationReferenceList(pack, 'invocation_prereq_invocation', 'invocation', row.id, 'required_invocation_id'),
      ),
      subclassPrereqs: orAbsent(
        await invocationReferenceList(pack, 'invocation_prereq_subclass', 'subclass', row.id),
      ),
      effects: orAbsent(await invocationEffects(pack, row.id)),
      resources: orAbsent(await resources(pack, 'invocation_id', row.id)),
      freeSpells: orAbsent(await invocationSpells(pack, row.id)),
    });
  }
  return result;
}

async function invocationSpells(
  pack: Pack,
  invocationId: number,
): Promise<PackInvocationSpell[]> {
  const rows = await pack.port.all<{
    spell_slug: string;
    spell_owner: string | null;
    interval: PackInvocationSpell['interval'];
    resource_slug: string | null;
    resource_owner: string | null;
    maximum_dice: number;
  }>(
    `SELECT s.slug AS spell_slug, so.slug AS spell_owner, i.interval,
            r.slug AS resource_slug, ro.slug AS resource_owner, i.maximum_dice
       FROM invocation_spell i
       JOIN spell s ON s.id = i.spell_id
       LEFT JOIN source so ON so.id = s.source_id
       LEFT JOIN resource r ON r.id = i.resource_id
       LEFT JOIN source ro ON ro.id = r.source_id
      WHERE i.invocation_id = ?
      ORDER BY s.slug`,
    [invocationId],
  );
  return rows.map((row) => ({
    spell: reference(pack, { slug: row.spell_slug, owner: row.spell_owner }),
    interval: row.interval,
    resource: optionalReference(pack, row.resource_slug, row.resource_owner),
    ...(row.maximum_dice === 1 ? { maximumDice: true } : {}),
  }));
}

async function invocationReferenceList(
  pack: Pack,
  junction: string,
  table: 'feature' | 'invocation' | 'subclass',
  invocationId: number,
  column = `${table}_id`,
): Promise<string[]> {
  const rows = await pack.port.all<{ slug: string; owner: string | null }>(
    `SELECT t.slug, o.slug AS owner
       FROM "${junction}" j
       JOIN "${table}" t ON t.id = j."${column}"
       LEFT JOIN source o ON o.id = t.source_id
      WHERE j.invocation_id = ?
      ORDER BY t.slug`,
    [invocationId],
  );
  return rows.map((row) => reference(pack, row));
}

async function invocationEffects(pack: Pack, invocationId: number): Promise<PackEffect[]> {
  const rows = await pack.port.all<EffectRow>(
    `SELECT e.id, e.slug, e.name, e.description, e.base_value
       FROM invocation_effect j
       JOIN effect e ON e.id = j.effect_id
      WHERE j.invocation_id = ?
      ORDER BY e.slug`,
    [invocationId],
  );
  const effects: PackEffect[] = [];
  for (const row of rows) effects.push(await effect(pack, row));
  return effects;
}

// ---- Resources and actions ----

async function resources(
  pack: Pack,
  owner: 'class_id' | 'feature_id' | 'feat_id' | 'invocation_id',
  ownerId: number,
): Promise<PackResource[]> {
  const rows = await pack.port.all<{
    id: number;
    slug: string;
    name: string;
    max_minimum: number | null;
    use_dice: string | null;
  }>(
    `SELECT id, slug, name, max_minimum, use_dice FROM resource WHERE ${owner} = ?
      ORDER BY display_order, slug`,
    [ownerId],
  );
  const result: PackResource[] = [];
  for (const row of rows) {
    const uses = await resourceUses(pack, row.id);
    result.push({
      key: row.slug,
      name: row.name,
      max: await resourceTerms(pack, row.id),
      ...(uses.length === 0 ? {} : { maxByLevel: uses }),
      ...(row.max_minimum === null ? {} : { minimum: row.max_minimum }),
      ...(row.use_dice === null ? {} : { useDice: row.use_dice }),
      recovery: await resourceRecovery(pack, row.id),
    });
  }
  return result;
}

async function resourceUses(
  pack: Pack,
  resourceId: number,
): Promise<{ level: number; max: number }[]> {
  return pack.port.all<{ level: number; max: number }>(
    `SELECT class_level AS level, max_uses AS max
       FROM resource_max_by_level
      WHERE resource_id = ?
      ORDER BY class_level`,
    [resourceId],
  );
}

async function resourceTerms(pack: Pack, resourceId: number): Promise<PackResource['max']> {
  const rows = await pack.port.all<{
    kind: PackResource['max'][number]['kind'];
    amount: number | null;
    multiplier: number;
    ability: AbilityCode | null;
    slug: string | null;
    owner: string | null;
    note: string | null;
  }>(
    `SELECT t.kind, t.amount, t.multiplier, a.code AS ability,
            c.slug, co.slug AS owner, t.note
       FROM resource_max_term t
       LEFT JOIN ability a ON a.id = t.ability_id
       LEFT JOIN class c ON c.id = t.class_id
       LEFT JOIN source co ON co.id = c.source_id
      WHERE t.resource_id = ?
      ORDER BY t.term_no`,
    [resourceId],
  );
  return rows.map((row) => ({
    kind: row.kind,
    amount: row.amount ?? undefined,
    multiplier: row.multiplier,
    ability: row.ability ?? undefined,
    class: row.slug === null ? undefined : reference(pack, { slug: row.slug, owner: row.owner }),
    note: row.note ?? undefined,
  }));
}

async function resourceRecovery(
  pack: Pack,
  resourceId: number,
): Promise<PackResource['recovery']> {
  const rows = await pack.port.all<{
    event: PackResource['recovery'][number]['event'];
    amount: number | null;
    from_level: number;
    rest_dice: string | null;
    up_to: number | null;
  }>(
    `SELECT event, amount, from_level, rest_dice, up_to FROM resource_recovery
      WHERE resource_id = ? ORDER BY event`,
    [resourceId],
  );
  const terms = await pack.port.all<{
    event: PackResource['recovery'][number]['event'];
    kind: PackResource['max'][number]['kind'];
    amount: number | null;
    multiplier: number;
    ability: AbilityCode | null;
    slug: string | null;
    owner: string | null;
    note: string | null;
  }>(
    `SELECT t.event, t.kind, t.amount, t.multiplier, a.code AS ability,
            c.slug, co.slug AS owner, t.note
       FROM resource_recovery_term t
       LEFT JOIN ability a ON a.id = t.ability_id
       LEFT JOIN class c ON c.id = t.class_id
       LEFT JOIN source co ON co.id = c.source_id
      WHERE t.resource_id = ?
      ORDER BY t.event, t.term_no`,
    [resourceId],
  );
  return rows.map((row) => {
    const eventTerms = terms.filter((term) => term.event === row.event);
    return {
      event: row.event,
      fromLevel: startsAfterFirst(row.from_level),
      restDice: orUndefined(row.rest_dice),
      upTo: row.up_to ?? undefined,
      amount: eventTerms.length > 0 ? undefined : row.amount ?? undefined,
      terms: orAbsent(
        eventTerms.map((term) => ({
          kind: term.kind,
          amount: term.amount ?? undefined,
          multiplier: term.multiplier,
          ability: term.ability ?? undefined,
          class:
            term.slug === null
              ? undefined
              : reference(pack, { slug: term.slug, owner: term.owner }),
          note: term.note ?? undefined,
        })),
      ),
    };
  });
}

async function actions(
  pack: Pack,
  owner: 'feature_id' | 'spell_id' | 'item_id',
  ownerId: number,
): Promise<PackAbilityAction[]> {
  const rows = await pack.port.all<{
    id: number;
    slug: string;
    name: string;
    activation: PackAbilityAction['activation'];
    trigger: PackAbilityAction['trigger'] | null;
    once_per: PackAbilityAction['oncePer'] | null;
    min_level: number | null;
    max_level: number | null;
    invocation_slug: string | null;
    invocation_owner: string | null;
    while_slug: string | null;
    while_owner: string | null;
    spend_on_success: number;
    when_down: number;
    note: string | null;
  }>(
    `SELECT a.id, a.slug, a.name, a.activation, a.trigger, a.once_per, a.min_level,
            a.max_level, a.spend_on_success, a.when_down, a.note,
            i.slug AS invocation_slug, io.slug AS invocation_owner,
            w.slug AS while_slug, wo.slug AS while_owner
       FROM ability_action a
       LEFT JOIN invocation i ON i.id = a.invocation_id
       LEFT JOIN source io ON io.id = i.source_id
       LEFT JOIN effect w ON w.id = a.while_effect_id
       LEFT JOIN source wo ON wo.id = w.source_id
      WHERE a.${owner} = ? ORDER BY a.slug`,
    [ownerId],
  );
  const result: PackAbilityAction[] = [];
  for (const row of rows) {
    result.push({
      key: row.slug,
      name: row.name,
      activation: row.activation,
      trigger: row.trigger ?? undefined,
      oncePer: row.once_per ?? undefined,
      minLevel: row.min_level ?? undefined,
      maxLevel: row.max_level ?? undefined,
      invocation: optionalReference(pack, row.invocation_slug, row.invocation_owner),
      whileActive: optionalReference(pack, row.while_slug, row.while_owner),
      whenDown: row.when_down === 1 ? true : undefined,
      spendOnSuccess: row.spend_on_success === 1 ? true : undefined,
      ownSave: await actionOwnSave(pack, row.id),
      slotRestore: await actionSlotRestore(pack, row.id),
      mitigation: await actionMitigation(pack, row.id),
      reroll: await actionReroll(pack, row.id),
      note: row.note === null ? undefined : row.note,
      costs: orAbsent(await actionCosts(pack, row.id)),
      steps: orAbsent(await actionSteps(pack, row.id)),
    });
  }
  return result;
}

async function actionOwnSave(pack: Pack, actionId: number): Promise<PackOwnSave | undefined> {
  const row = await pack.port.get<{ ability: AbilityCode; dc: number; dc_per_use: number }>(
    `SELECT a.code AS ability, s.dc, s.dc_per_use
       FROM ability_action_own_save s JOIN ability a ON a.id = s.ability_id
      WHERE s.action_id = ?`,
    [actionId],
  );
  if (row === undefined) return undefined;
  return {
    ability: row.ability,
    dc: row.dc,
    ...(row.dc_per_use === 0 ? {} : { dcPerUse: row.dc_per_use }),
  };
}

async function actionMitigation(
  pack: Pack,
  actionId: number,
): Promise<PackAbilityAction['mitigation']> {
  const row = await pack.port.get<{
    trigger: NonNullable<PackAbilityAction['mitigation']>['trigger'];
    operation: NonNullable<PackAbilityAction['mitigation']>['operation'];
    dice: string | null;
    ability: AbilityCode | null;
    class_slug: string | null;
    class_owner: string | null;
    multiplier: number;
  }>(
    `SELECT m.trigger, m.operation, m.dice, a.code AS ability,
            c.slug AS class_slug, co.slug AS class_owner, m.multiplier
       FROM ability_action_mitigation m
       LEFT JOIN ability a ON a.id = m.ability_id
       LEFT JOIN class c ON c.id = m.class_id
       LEFT JOIN source co ON co.id = c.source_id
      WHERE m.action_id = ?`,
    [actionId],
  );
  if (row === undefined) return undefined;
  return {
    trigger: row.trigger,
    operation: row.operation,
    dice: row.dice ?? undefined,
    ability: row.ability ?? undefined,
    class:
      row.class_slug === null
        ? undefined
        : reference(pack, { slug: row.class_slug, owner: row.class_owner }),
    multiplier: row.multiplier,
  };
}

async function actionReroll(
  pack: Pack,
  actionId: number,
): Promise<PackAbilityAction['reroll']> {
  const row = await pack.port.get<{
    trigger: NonNullable<PackAbilityAction['reroll']>['trigger'];
    bonus_kind: NonNullable<PackAbilityAction['reroll']>['bonusKind'];
    amount: number | null;
    ability: AbilityCode | null;
    class_slug: string | null;
    class_owner: string | null;
  }>(
    `SELECT r.trigger, r.bonus_kind, r.amount, a.code AS ability,
            c.slug AS class_slug, co.slug AS class_owner
       FROM ability_action_reroll r
       LEFT JOIN ability a ON a.id = r.ability_id
       LEFT JOIN class c ON c.id = r.class_id
       LEFT JOIN source co ON co.id = c.source_id
      WHERE r.action_id = ?`,
    [actionId],
  );
  if (row === undefined) return undefined;
  return {
    trigger: row.trigger,
    bonusKind: row.bonus_kind,
    amount: row.amount ?? undefined,
    ability: row.ability ?? undefined,
    class:
      row.class_slug === null
        ? undefined
        : reference(pack, { slug: row.class_slug, owner: row.class_owner }),
  };
}

async function actionSlotRestore(
  pack: Pack,
  actionId: number,
): Promise<PackAbilityAction['slotRestore']> {
  const row = await pack.port.get<{
    pool: 'spellcasting' | 'pact';
    budget_kind: 'half_level' | 'half_max' | 'all';
    budget_rounding: 'down' | 'up';
    max_slot_level: number | null;
    class_slug: string | null;
    class_owner: string | null;
  }>(
    `SELECT s.pool, s.budget_kind, s.budget_rounding, s.max_slot_level,
            c.slug AS class_slug, co.slug AS class_owner
       FROM ability_action_slot_restore s
       LEFT JOIN class c ON c.id = s.budget_class_id
       LEFT JOIN source co ON co.id = c.source_id
      WHERE s.action_id = ?`,
    [actionId],
  );
  if (row === undefined) return undefined;
  return {
    pool: row.pool,
    budgetKind: row.budget_kind,
    class:
      row.class_slug === null
        ? undefined
        : reference(pack, { slug: row.class_slug, owner: row.class_owner }),
    rounding: row.budget_rounding,
    maxSlotLevel: row.max_slot_level ?? undefined,
  };
}

async function actionCosts(
  pack: Pack,
  actionId: number,
): Promise<NonNullable<PackAbilityAction['costs']>> {
  const rows = await pack.port.all<{
    kind: 'resource' | 'spell_slot' | 'use';
    resource_slug: string | null;
    resource_owner: string | null;
    slot_level: number | null;
    amount: number;
    pool: 'pact' | null;
  }>(
    `SELECT c.kind, r.slug AS resource_slug, ro.slug AS resource_owner,
            c.slot_level, c.amount, c.pool
       FROM ability_action_cost c
       LEFT JOIN resource r ON r.id = c.resource_id
       LEFT JOIN source ro ON ro.id = r.source_id
      WHERE c.action_id = ?
      ORDER BY c.cost_no`,
    [actionId],
  );
  return rows.map((row) => {
    if (row.kind === 'resource') {
      return {
        kind: 'resource',
        resource: reference(pack, {
          slug: row.resource_slug ?? '',
          owner: row.resource_owner,
        }),
        amount: row.amount,
      };
    }
    if (row.kind === 'spell_slot') {
      return {
        kind: 'spell_slot',
        level: row.slot_level ?? 1,
        amount: row.amount,
        ...(row.pool === null ? {} : { pool: row.pool }),
      };
    }
    return { kind: 'use', amount: row.amount };
  });
}

async function actionSteps(pack: Pack, actionId: number): Promise<PackAbilityStep[]> {
  const rows = await pack.port.all<{
    id: number;
    kind: PackAbilityStep['kind'];
    ability: AbilityCode | null;
    proficient: number;
    bonus: number;
    label: string | null;
    dc: number | null;
    dc_ability: AbilityCode | null;
    skill_slug: string | null;
    skill_owner: string | null;
    duration_kind: PackDuration['kind'] | null;
    duration_amount: number | null;
    duration_expires: PackDuration['expiresOn'] | null;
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
    temporary: number;
    target: PackHealTarget | null;
    bonus_plus_ability: AbilityCode | null;
    dice_ability: AbilityCode | null;
    note: string | null;
    text: string | null;
  }>(
    `SELECT st.id, st.kind, ab.code AS ability, st.proficient, st.bonus, st.label, st.dc,
            dcab.code AS dc_ability, sk.slug AS skill_slug, sko.slug AS skill_owner,
            d.kind AS duration_kind, d.amount AS duration_amount,
            d.expires_on AS duration_expires, d.concentration AS duration_concentration,
            c.slug AS condition_slug, co.slug AS condition_owner,
            ef.slug AS effect_slug, efo.slug AS effect_owner, st.concentration,
            r.slug AS resource_slug, ro.slug AS resource_owner, st.amount,
            st.amount_kind, ama.code AS amount_ability,
            amc.slug AS amount_class_slug, amco.slug AS amount_class_owner,
            bo.kind AS bonus_kind, bo.amount AS bonus_amount,
            bao.code AS bonus_ability, bco.slug AS bonus_class_slug,
            bcro.slug AS bonus_class_owner, bo.multiplier AS bonus_multiplier,
            pao.code AS bonus_plus_ability, dab.code AS dice_ability,
            st.note, st.text, st.temporary, st.target
       FROM ability_action_step st
       LEFT JOIN ability ab ON ab.id = st.ability_id
       LEFT JOIN ability dcab ON dcab.id = st.dc_ability_id
       LEFT JOIN ability ama ON ama.id = st.amount_ability_id
       LEFT JOIN class amc ON amc.id = st.amount_class_id
       LEFT JOIN source amco ON amco.id = amc.source_id
       LEFT JOIN ability_action_step_bonus bo ON bo.step_id = st.id
       LEFT JOIN ability bao ON bao.id = bo.ability_id
       LEFT JOIN ability pao ON pao.id = bo.plus_ability_id
       LEFT JOIN ability dab ON dab.id = st.dice_ability_id
       LEFT JOIN class bco ON bco.id = bo.class_id
       LEFT JOIN source bcro ON bcro.id = bco.source_id
       LEFT JOIN skill sk ON sk.id = st.skill_id
       LEFT JOIN source sko ON sko.id = sk.source_id
       LEFT JOIN duration d ON d.id = st.duration_id
       LEFT JOIN condition c ON c.id = st.condition_id
       LEFT JOIN source co ON co.id = c.source_id
       LEFT JOIN effect ef ON ef.id = st.effect_id
       LEFT JOIN source efo ON efo.id = ef.source_id
       LEFT JOIN resource r ON r.id = st.resource_id
       LEFT JOIN source ro ON ro.id = r.source_id
      WHERE st.action_id = ?
      ORDER BY st.step_no`,
    [actionId],
  );
  const result: PackAbilityStep[] = [];
  for (const row of rows) result.push(await actionStep(pack, row));
  return result;
}

async function actionStep(
  pack: Pack,
  row: {
    id: number;
    kind: PackAbilityStep['kind'];
    ability: AbilityCode | null;
    proficient: number;
    bonus: number;
    label: string | null;
    dc: number | null;
    dc_ability: AbilityCode | null;
    skill_slug: string | null;
    skill_owner: string | null;
    duration_kind: PackDuration['kind'] | null;
    duration_amount: number | null;
    duration_expires: PackDuration['expiresOn'] | null;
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
    temporary: number;
    target: PackHealTarget | null;
    bonus_plus_ability: AbilityCode | null;
    dice_ability: AbilityCode | null;
    note: string | null;
    text: string | null;
  },
): Promise<PackAbilityStep> {
  const label = row.label === null ? undefined : row.label;
  if (row.kind === 'attack') {
    return {
      kind: 'attack',
      ability: row.ability ?? 'STR',
      proficient: row.proficient === 1,
      bonus: row.bonus,
      damage: await stepDamage(pack, row.id),
      label,
    };
  }
  if (row.kind === 'damage') {
    return {
      kind: 'damage',
      dice: row.text ?? '',
      type: (await stepDamage(pack, row.id))[0]?.type,
      types: orAbsent(await stepDamageChoices(pack, row.id)),
      bonus: exportedStepBonus(pack, row),
      byLevel: orAbsent(await stepDice(pack, row.id)),
      diceAbility: row.dice_ability ?? undefined,
      label,
    };
  }
  if (row.kind === 'heal') {
    return {
      kind: 'heal',
      dice: row.text ?? '',
      bonus: exportedStepBonus(pack, row),
      byLevel: orAbsent(await stepDice(pack, row.id)),
      label,
      ...(row.temporary === 1 ? { temporary: true } : {}),
      ...(row.target === null ? {} : { target: row.target }),
    };
  }
  if (row.kind === 'save') {
    return {
      kind: 'save',
      ability: row.ability ?? 'DEX',
      dc: row.dc ?? undefined,
      dcAbility: row.dc_ability ?? undefined,
      label,
    };
  }
  if (row.kind === 'check') {
    return {
      kind: 'check',
      ability: row.ability ?? 'DEX',
      skill:
        row.skill_slug === null
          ? undefined
          : reference(pack, { slug: row.skill_slug, owner: row.skill_owner }),
      dc: row.dc ?? undefined,
      label,
    };
  }
  if (row.kind === 'apply_effect') {
    return {
      kind: 'apply_effect',
      name: label ?? undefined,
      effect:
        row.effect_slug === null
          ? undefined
          : reference(pack, { slug: row.effect_slug, owner: row.effect_owner }),
      duration:
        row.duration_kind === null
          ? undefined
          : {
              kind: row.duration_kind,
              amount: row.duration_amount ?? undefined,
              expiresOn: row.duration_expires ?? undefined,
              concentration: row.duration_concentration === 1,
            },
      condition:
        row.condition_slug === null
          ? undefined
          : reference(pack, { slug: row.condition_slug, owner: row.condition_owner }),
      concentration: row.concentration === 1,
      note: row.note ?? undefined,
    };
  }
  if (row.kind === 'spend') {
    return {
      kind: 'spend',
      resource: reference(pack, { slug: row.resource_slug ?? '', owner: row.resource_owner }),
      amount: row.amount ?? 1,
    };
  }
  if (row.kind === 'regain') {
    return {
      kind: 'regain',
      resource: reference(pack, { slug: row.resource_slug ?? '', owner: row.resource_owner }),
      amount: row.amount_kind === null ? row.amount ?? 1 : undefined,
      amountKind: row.amount_kind ?? undefined,
      amountAbility: row.amount_ability ?? undefined,
      amountClass:
        row.amount_class_slug === null
          ? undefined
          : reference(pack, {
              slug: row.amount_class_slug,
              owner: row.amount_class_owner,
            }),
    };
  }
  const [first, ...later] = await stepDice(pack, row.id);
  return {
    kind: 'note',
    text: row.text ?? '',
    dice: first?.dice,
    byLevel: orAbsent(later),
  };
}

async function stepDice(pack: Pack, stepId: number): Promise<PackStepDice[]> {
  return pack.port.all<PackStepDice>(
    `SELECT owner_level AS level, dice FROM ability_action_step_dice
      WHERE step_id = ? ORDER BY owner_level`,
    [stepId],
  );
}

function exportedStepBonus(
  pack: Pack,
  row: {
    bonus_kind: PackStepAmountKind | null;
    bonus_amount: number | null;
    bonus_ability: AbilityCode | null;
    bonus_class_slug: string | null;
    bonus_class_owner: string | null;
    bonus_multiplier: number | null;
    bonus_plus_ability: AbilityCode | null;
  },
): PackStepBonus | undefined {
  if (row.bonus_kind === null) return undefined;
  return {
    kind: row.bonus_kind,
    amount: row.bonus_amount ?? undefined,
    ability: row.bonus_ability ?? undefined,
    class:
      row.bonus_class_slug === null
        ? undefined
        : reference(pack, {
            slug: row.bonus_class_slug,
            owner: row.bonus_class_owner,
          }),
    ...((row.bonus_multiplier ?? 1) > 1 ? { multiplier: row.bonus_multiplier ?? 1 } : {}),
    ...(row.bonus_plus_ability === null ? {} : { plusAbility: row.bonus_plus_ability }),
  };
}

async function stepDamageChoices(pack: Pack, stepId: number): Promise<string[]> {
  const rows = await pack.port.all<{ type: string }>(
    `SELECT dt.slug AS type
       FROM ability_action_step_damage_choice c
       JOIN damage_type dt ON dt.id = c.damage_type_id
      WHERE c.step_id = ?
      ORDER BY c.choice_no`,
    [stepId],
  );
  return rows.map((row) => row.type);
}

async function stepDamage(
  pack: Pack,
  stepId: number,
): Promise<{ dice: string; type: string }[]> {
  return pack.port.all<{ dice: string; type: string }>(
    `SELECT dd.dice, dt.slug AS type
       FROM ability_action_step_damage dd
       JOIN damage_type dt ON dt.id = dd.damage_type_id
      WHERE dd.step_id = ?
      ORDER BY dd.damage_no`,
    [stepId],
  );
}

// ---- Spells ----

async function spells(pack: Pack, only: string | null = null): Promise<PackSpell[]> {
  const rows = await pack.port.all<{
    id: number;
    slug: string;
    name: string;
    spell_level: number;
    school: PackSpell['school'];
    casting_time: string;
    spell_range: string;
    duration: string;
    concentration: number;
    ritual: number;
    verbal: number;
    somatic: number;
    material: number;
    material_cost_cp: number;
    description: string | null;
  }>(
    `SELECT id, slug, name, spell_level, school, casting_time, spell_range, duration,
            concentration, ritual, verbal, somatic, material, material_cost_cp, description
       FROM spell
      WHERE source_id = ? AND slug = coalesce(?, slug)
      ORDER BY slug`,
    [pack.sourceId, only],
  );

  const result: PackSpell[] = [];
  for (const row of rows) {
    result.push({
      key: row.slug,
      name: row.name,
      spellLevel: row.spell_level,
      school: row.school,
      castingTime: row.casting_time,
      spellRange: row.spell_range,
      duration: row.duration,
      concentration: row.concentration === 1,
      ritual: row.ritual === 1,
      verbal: row.verbal === 1,
      somatic: row.somatic === 1,
      material: row.material === 1,
      materialCostCp: row.material_cost_cp,
      description: orUndefined(row.description),
      classes: orAbsent(await spellClasses(pack, row.id)),
      damageTypes: orAbsent(await spellDamageTypes(pack, row.id)),
      attack: await spellAttack(pack, row.id),
      save: await spellSave(pack, row.id),
      damage: orAbsent(await spellDamage(pack, row.id)),
      heal: await spellHeal(pack, row.id),
      scaling: orAbsent(await spellScaling(pack, row.id)),
      effects: orAbsent(await junctionEffects(pack, 'spell_effect', row.id)),
      damageModifiers: orAbsent(await damageModifiers(pack, 'spell_damage_modifier', row.id)),
      actions: orAbsent(await actions(pack, 'spell_id', row.id)),
    });
  }
  return result;
}

/** The classes this pack does not declare whose list carries the spell. A
 *  declared class exports its own list, so only cross-source links appear. */
async function spellClasses(pack: Pack, spellId: number): Promise<string[]> {
  const rows = await pack.port.all<{ slug: string; owner: string }>(
    `SELECT c.slug, o.slug AS owner
       FROM class_spell cs
       JOIN class c ON c.id = cs.class_id
       JOIN source o ON o.id = c.source_id
      WHERE cs.spell_id = ? AND cs.source_id = ? AND c.source_id <> ?
      ORDER BY o.slug, c.slug`,
    [spellId, pack.sourceId, pack.sourceId],
  );
  return rows.map((row) => reference(pack, row));
}

async function spellAttack(pack: Pack, spellId: number): Promise<PackSpell['attack']> {  const row = await pack.port.get<{ ability: AbilityCode | null; bonus: number }>(
    `SELECT a.code AS ability, s.bonus
       FROM spell_attack s LEFT JOIN ability a ON a.id = s.ability_id
      WHERE s.spell_id = ?`,
    [spellId],
  );
  if (row === undefined) return undefined;
  return { ability: row.ability ?? undefined, bonus: row.bonus };
}

async function spellSave(pack: Pack, spellId: number): Promise<PackSpell['save']> {
  const row = await pack.port.get<{ ability: AbilityCode }>(
    `SELECT a.code AS ability
       FROM spell_save s JOIN ability a ON a.id = s.ability_id
      WHERE s.spell_id = ?`,
    [spellId],
  );
  if (row === undefined) return undefined;
  return { ability: row.ability };
}

interface DamageRow {
  dice: string;
  type: string;
  separate: number;
  save?: AbilityCode | null;
}

/** The flag and the save are written only where they are set. */
function damageRow(row: DamageRow): PackAbilityDamage {
  const damage: PackAbilityDamage = { dice: row.dice, type: row.type };
  if (row.separate === 1) damage.separate = true;
  if (row.save) damage.save = row.save;
  return damage;
}

async function spellDamage(
  pack: Pack,
  spellId: number,
): Promise<NonNullable<PackSpell['damage']>> {
  const rows = await pack.port.all<DamageRow>(
    `SELECT d.dice, dt.slug AS type, d.separate, a.code AS save
       FROM spell_damage d JOIN damage_type dt ON dt.id = d.damage_type_id
       LEFT JOIN ability a ON a.id = d.save_ability_id
      WHERE d.spell_id = ?
      ORDER BY d.damage_no`,
    [spellId],
  );
  return rows.map(damageRow);
}

async function spellHeal(pack: Pack, spellId: number): Promise<PackSpell['heal']> {
  const row = await pack.port.get<{ dice: string }>(
    'SELECT dice FROM spell_heal WHERE spell_id = ?',
    [spellId],
  );
  return row?.dice;
}

async function spellScaling(
  pack: Pack,
  spellId: number,
): Promise<NonNullable<PackSpell['scaling']>> {
  const rows = await pack.port.all<{
    level: number;
    damage_no: number;
    dice: string | null;
    type: string | null;
    heal: string | null;
    note: string | null;
    separate: number;
  }>(
    `SELECT s.level, s.damage_no, s.dice, dt.slug AS type, s.heal, s.note, s.separate
       FROM spell_scaling s LEFT JOIN damage_type dt ON dt.id = s.damage_type_id
      WHERE s.spell_id = ?
      ORDER BY s.level, s.damage_no`,
    [spellId],
  );
  const result: NonNullable<PackSpell['scaling']> = [];
  for (const row of rows) {
    let entry = result.find((candidate) => candidate.level === row.level);
    if (entry === undefined) {
      entry = {
        level: row.level,
        damage: [],
        heal: row.heal ?? undefined,
        note: row.note ?? undefined,
      };
      result.push(entry);
    }
    if (row.dice !== null && row.type !== null) {
      entry.damage?.push(damageRow({ dice: row.dice, type: row.type, separate: row.separate }));
    }
  }
  return result;
}

async function spellDamageTypes(pack: Pack, spellId: number): Promise<PackSpellDamageType[]> {
  const rows = await pack.port.all<{
    damage_type: string;
    selection: PackSpellDamageType['selection'];
    delivery: PackSpellDamageType['delivery'];
  }>(
    `SELECT dt.slug AS damage_type, s.selection, s.delivery
       FROM spell_damage_type s JOIN damage_type dt ON dt.id = s.damage_type_id
      WHERE s.spell_id = ?
      ORDER BY dt.slug`,
    [spellId],
  );
  return rows.map((row) => ({
    damageType: row.damage_type,
    selection: row.selection,
    delivery: row.delivery,
  }));
}

// ---- Items ----

/** A premade exports the four references, not the generated character. The
 *  class, species, variant and background may belong to another pack, so each
 *  carries its own owner slug. */
interface PremadeRow {
  slug: string;
  name: string;
  description: string | null;
  class_slug: string;
  class_owner: string | null;
  species_slug: string;
  species_owner: string | null;
  variant_slug: string | null;
  variant_owner: string | null;
  background_slug: string;
  background_owner: string | null;
}

async function premades(pack: Pack): Promise<PackPremade[]> {
  const rows = await pack.port.all<PremadeRow>(
    `SELECT p.slug, p.name, p.description,
            c.slug AS class_slug, co.slug AS class_owner,
            s.slug AS species_slug, so.slug AS species_owner,
            v.slug AS variant_slug, vo.slug AS variant_owner,
            b.slug AS background_slug, bo.slug AS background_owner
       FROM premade p
       JOIN class c ON c.id = p.class_id
       LEFT JOIN source co ON co.id = c.source_id
       JOIN species s ON s.id = p.species_id
       LEFT JOIN source so ON so.id = s.source_id
       LEFT JOIN species_variant v ON v.id = p.variant_id
       LEFT JOIN source vo ON vo.id = v.source_id
       JOIN background b ON b.id = p.background_id
       LEFT JOIN source bo ON bo.id = b.source_id
      WHERE p.source_id = ?
      ORDER BY p.slug`,
    [pack.sourceId],
  );
  return rows.map((row) => premadeFile(pack, row));
}

function premadeFile(pack: Pack, row: PremadeRow): PackPremade {
  const premade: PackPremade = {
    key: row.slug,
    name: row.name,
    description: orUndefined(row.description),
    class: reference(pack, { slug: row.class_slug, owner: row.class_owner }),
    species: reference(pack, { slug: row.species_slug, owner: row.species_owner }),
    background: reference(pack, {
      slug: row.background_slug,
      owner: row.background_owner,
    }),
  };
  if (row.variant_slug !== null) {
    premade.variant = reference(pack, {
      slug: row.variant_slug,
      owner: row.variant_owner,
    });
  }
  return premade;
}

async function items(pack: Pack, only: string | null = null): Promise<PackItem[]> {
  const rows = await pack.port.all<{
    id: number;
    slug: string;
    name: string;
    weight: number;
    cost_cp: number;
    description: string | null;
    requires_attunement: number;
    is_magical_item: number;
    is_ammunition: number;
  }>(
    `SELECT i.id, i.slug, i.name, i.weight, i.cost_cp, i.description, i.requires_attunement,
            i.is_magical_item,
            EXISTS (SELECT 1 FROM ammunition a WHERE a.item_id = i.id) AS is_ammunition
       FROM item i
      WHERE i.source_id = ? AND i.slug = coalesce(?, i.slug)
      ORDER BY i.slug`,
    [pack.sourceId, only],
  );

  const result: PackItem[] = [];
  for (const row of rows) {
    const item: PackItem = {
      key: row.slug,
      name: row.name,
      weight: row.weight,
      costCp: row.cost_cp,
      description: orUndefined(row.description),
      requiresAttunement: row.requires_attunement === 1,
      weapon: await weapon(pack, row),
      armour: await armour(pack, row),
      effects: orAbsent(await junctionEffects(pack, 'item_effect', row.id)),
      damageModifiers: orAbsent(await damageModifiers(pack, 'item_damage_modifier', row.id)),
      actions: orAbsent(await actions(pack, 'item_id', row.id)),
    };
    if (row.is_ammunition === 1) item.ammunition = true;
    if (row.is_magical_item === 1) item.isMagicalItem = true;
    result.push(item);
  }
  return result;
}

async function weapon(pack: Pack, item: { id: number }): Promise<PackWeapon | undefined> {
  const row = await pack.port.get<{
    category: WeaponCategory;
    damage_dice: string;
    damage_type: string;
    mastery_property: MasteryProperty | null;
    versatile_dice: string | null;
    attack_bonus: number;
    damage_bonus: number;
    thrown_range: number | null;
    thrown_range_long: number | null;
    range_normal: number | null;
    range_long: number | null;
    ammunition_slug: string | null;
    ammunition_owner: string | null;
  }>(
    `SELECT wc.code AS category, w.damage_dice, dt.slug AS damage_type, mp.code AS mastery_property,
            w.versatile_dice, w.attack_bonus, w.damage_bonus,
            w.thrown_range, w.thrown_range_long,
            w.range_normal, w.range_long,
            ai.slug AS ammunition_slug, ao.slug AS ammunition_owner
       FROM weapon w
       JOIN weapon_category wc ON wc.id = w.category_id
       JOIN damage_type dt ON dt.id = w.damage_type_id
       LEFT JOIN mastery_property mp ON mp.id = w.mastery_property_id
       LEFT JOIN item ai ON ai.id = w.ammunition_id
       LEFT JOIN source ao ON ao.id = ai.source_id
      WHERE w.item_id = ?`,
    [item.id],
  );
  if (row === undefined) return undefined;

  const properties = await pack.port.all<{ code: WeaponProperty }>(
    `SELECT w.code
       FROM weapon_property_map wm JOIN weapon_property w ON w.id = wm.property_id
      WHERE wm.item_id = ?
      ORDER BY w.code`,
    [item.id],
  );

  const result: PackWeapon = {
    category: row.category,
    damageDice: row.damage_dice,
    damageType: row.damage_type,
    masteryProperty: orUndefined(row.mastery_property),
    versatileDice: orUndefined(row.versatile_dice),
    attackBonus: orUndefinedWhenZero(row.attack_bonus),
    damageBonus: orUndefinedWhenZero(row.damage_bonus),
    thrownRange:
      row.thrown_range === null
        ? undefined
        : {
            normal: row.thrown_range,
            long: orUndefined(row.thrown_range_long),
          },
    range:
      row.range_normal === null
        ? undefined
        : { normal: row.range_normal, long: orUndefined(row.range_long) },
    properties: orAbsent(properties.map((property) => property.code)),
  };
  if (row.ammunition_slug !== null) {
    result.ammunition = reference(pack, {
      slug: row.ammunition_slug,
      owner: row.ammunition_owner,
    });
  }
  return result;
}

async function armour(pack: Pack, item: { id: number }): Promise<PackArmour | undefined> {
  const row = await pack.port.get<{
    armour_type: ArmourType;
    base_ac: number;
    max_dex_bonus: number | null;
    stealth_disadvantage: number;
    strength: number | null;
  }>(
    `SELECT armour_type, base_ac, max_dex_bonus, stealth_disadvantage, strength
       FROM armour
      WHERE item_id = ?`,
    [item.id],
  );
  if (row === undefined) return undefined;
  return {
    armourType: row.armour_type,
    baseAc: row.base_ac,
    maxDexBonus: orUndefined(row.max_dex_bonus),
    stealthDisadvantage: row.stealth_disadvantage === 1,
    strength: orUndefined(row.strength),
  };
}

async function damageModifiers(
  pack: Pack,
  junction: DamageModifierJunction,
  parentId: number,
): Promise<PackDamageModifierRef[]> {
  const column = DAMAGE_MODIFIER_JUNCTIONS[junction];
  const rows = await pack.port.all<{
    damage_type: string;
    relation: PackDamageModifierRef['relation'];
    conditions_note: string | null;
  }>(
    `SELECT dt.slug AS damage_type, dm.relation, j.conditions_note
       FROM ${junction} j
       JOIN damage_modifier dm ON dm.id = j.damage_modifier_id
       JOIN damage_type dt ON dt.id = dm.damage_type_id
      WHERE j.${column} = ?
      ORDER BY dt.slug, dm.relation`,
    [parentId],
  );
  return rows.map((row) => ({
    damageType: row.damage_type,
    relation: row.relation,
    conditionsNote: orUndefined(row.conditions_note),
  }));
}
