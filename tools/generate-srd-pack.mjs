// Generates shared/srd/srdPack.ts from the 2024 SRD API.
//
// The app ships no hand-written content. This script reads the published
// SRD 5.2.1 resources at https://www.dnd5eapi.co/api/2024 and maps them to the
// pack format the importer already validates. Run:
//
//   node tools/generate-srd-pack.mjs
//
// The output is committed so the desktop and mobile shells can seed the
// database without a network call.
import { mkdirSync, writeFileSync } from 'node:fs';

const BASE = 'https://www.dnd5eapi.co/api/2024';
const LEGACY_BASE = 'https://www.dnd5eapi.co/api';
const SOURCE = {
  key: 'srd-5.2.1',
  name: 'System Reference Document 5.2.1',
  version: '5.2.1',
  license: 'CC-BY-4.0',
  attribution:
    'System Reference Document 5.2.1, (c) Wizards of the Coast LLC, CC-BY-4.0. ' +
    'Source: https://www.dndbeyond.com/resources/1781-system-reference-document-5-2-1',
};

const ABILITY = new Set(['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA']);
const WEAPON_PROPERTIES = new Set([
  'finesse',
  'versatile',
  'heavy',
  'light',
  'loading',
  'reach',
  'thrown',
  'two_handed',
  'ammunition',
  'improvised',
]);
const TOOL_CATEGORIES = new Set([
  'tools',
  'artisans-tools',
  'gaming-sets',
  'musical-instruments',
  'other-tools',
]);
const ARMOUR_CATEGORIES = new Map([
  ['light-armor', 'light'],
  ['medium-armor', 'medium'],
  ['heavy-armor', 'heavy'],
  ['shields', 'shield'],
]);
const WEAPON_CATEGORIES = new Map([
  ['simple-melee-weapons', 'simple_melee'],
  ['simple-ranged-weapons', 'simple_ranged'],
  ['martial-melee-weapons', 'martial_melee'],
  ['martial-ranged-weapons', 'martial_ranged'],
]);
const FEAT_CATEGORIES = new Map([
  ['origin', 'origin'],
  ['general', 'general'],
  ['fighting-style', 'fighting_style'],
  ['epic-boon', 'epic_boon'],
]);

const cache = new Map();

/** Rows where dnd5eapi disagrees with the printed SRD 5.2.1. The document is the
 *  authority: anyone can read the table, so these are corrected here rather than
 *  shipped wrong. Each value is the price the PDF prints, in copper pieces. */
const PRICE_CP_OVERRIDES = new Map([
  ['alchemists-fire', 5000],
  ['basket', 40],
  ['bedroll', 100],
  ['blanket', 50],
  ['caltrops', 100],
  ['chest', 500],
  ['clothes-travelers', 200],
  ['component-pouch', 2500],
  ['parchment', 10],
]);

async function api(path) {
  if (cache.has(path)) return cache.get(path);
  const response = await fetch(`${BASE}${path}`);
  if (!response.ok) {
    throw new Error(`${path} returned ${response.status}`);
  }
  const body = await response.json();
  cache.set(path, body);
  return body;
}

function pathOf(url) {
  return url.replace('/api/2024', '');
}

async function list(path) {
  return (await api(path)).results;
}

async function detail(resource) {
  return api(pathOf(resource.url));
}

/** Some proficiency list URLs point at "tool-<slug>" while the working route is
 *  the list entry's index. Try the published URL, then the index. */
async function proficiencyDetail(entry) {
  try {
    return await api(pathOf(entry.url));
  } catch {
    return api(`/proficiencies/${entry.index}`);
  }
}

async function mapLimit(items, limit, work) {
  const results = new Array(items.length);
  let next = 0;
  async function run() {
    for (;;) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await work(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

function abilityCode(name) {
  if (!ABILITY.has(name)) throw new Error(`unknown ability ${name}`);
  return name;
}

function gpToCp(cost) {
  if (!cost) return 0;
  const unit = cost.unit;
  if (unit === 'gp') return cost.quantity * 100;
  if (unit === 'sp') return cost.quantity * 10;
  if (unit === 'cp') return cost.quantity;
  throw new Error(`unknown coin unit ${unit}`);
}

/** The API prints a weapon's reach as `{normal: 5, long: null}`, and a ranged
 *  weapon's pair as `{normal: 20, long: 60}`. */
function rangeOf(range) {
  if (range.long === undefined || range.long === null) return { normal: range.normal };
  return { normal: range.normal, long: range.long };
}

function materialCostCp(material) {
  if (typeof material !== 'string') return 0;
  const match = /worth ([\d,]+) (gp|sp|cp)/i.exec(material);
  if (!match) return 0;
  const quantity = Number(match[1].replace(/,/g, ''));
  const unit = match[2].toLowerCase();
  if (unit === 'gp') return quantity * 100;
  if (unit === 'sp') return quantity * 10;
  return quantity;
}

function slug(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function variantKind(name) {
  if (name.includes('Lineage')) return 'lineage';
  if (name.includes('Ancestor')) return 'ancestry';
  if (name.includes('Ancestry')) return 'ancestry';
  if (name.includes('Legacy')) return 'legacy';
  throw new Error(`cannot classify subspecies "${name}"`);
}
async function buildVocabulary() {
  const skills = await mapLimit(await list('/skills'), 8, async (skill) => {
    const row = await detail(skill);
    return { key: row.index, name: row.name, ability: abilityCode(row.ability_score.name) };
  });

  const languages = (await list('/languages')).map((language) => ({
    key: language.index,
    name: language.name,
  }));

  return { skills, languages };
}

async function buildEquipment() {
  const rows = await mapLimit(await list('/equipment'), 8, (item) => detail(item));

  const tools = [];
  const items = [];
  const categoryByItem = new Map();
  const itemsByCategory = new Map();

  for (const row of rows) {
    const categories = new Set((row.equipment_categories ?? []).map((entry) => entry.index));
    const category = [...WEAPON_CATEGORIES.entries()].find(([key]) => categories.has(key));
    categoryByItem.set(row.index, category?.[1] ?? null);
    for (const name of categories) {
      if (!itemsByCategory.has(name)) itemsByCategory.set(name, []);
      itemsByCategory.get(name).push(row.index);
    }

    if ([...TOOL_CATEGORIES].some((key) => categories.has(key))) {
      tools.push({
        key: row.index,
        name: row.name,
        isArtisan: categories.has('artisans-tools'),
      });
    }

    const item = {
      key: row.index,
      name: row.name,
      weight: row.weight ?? 0,
      costCp: PRICE_CP_OVERRIDES.get(row.index) ?? gpToCp(row.cost),
      requiresAttunement: false,
    };
    if (categories.has('ammunition')) item.ammunition = true;
    if (row.description?.length) item.description = row.description.join('\n');

    if (categories.has('weapons')) {
      if (category === undefined) throw new Error(`weapon ${row.index} has no category`);
      if (!row.damage?.damage_dice) throw new Error(`weapon ${row.index} has no damage`);
      const properties = (row.properties ?? []).map((property) =>
        property.index.replace(/-/g, '_'),
      );
      for (const property of properties) {
        if (!WEAPON_PROPERTIES.has(property)) {
          throw new Error(`unknown weapon property ${property} on ${row.index}`);
        }
      }
      const weapon = {
        category: category[1],
        damageDice: row.damage.damage_dice,
        damageType: row.damage.damage_type.index,
        masteryProperty: row.mastery?.index,
        versatileDice: row.two_handed_damage?.damage_dice,
        thrownRange:
          properties.includes('thrown') && row.throw_range !== undefined
            ? rangeOf(row.throw_range)
            : undefined,
        range: row.range?.normal === undefined ? undefined : rangeOf(row.range),
        ammunition: row.ammunition?.index,
        properties,
      };
      item.weapon = weapon;
      if (weapon.masteryProperty === undefined) delete weapon.masteryProperty;
      if (weapon.versatileDice === undefined) delete weapon.versatileDice;
      if (weapon.thrownRange === undefined) delete weapon.thrownRange;
      if (weapon.range === undefined) delete weapon.range;
      if (weapon.ammunition === undefined) delete weapon.ammunition;
      if (weapon.properties.length === 0) delete weapon.properties;
    }

    const armourType = [...ARMOUR_CATEGORIES.entries()].find(([key]) => categories.has(key));
    if (armourType !== undefined) {
      let maxDexBonus;
      if (row.armor_class.dex_bonus) {
        maxDexBonus = row.armor_class.max_bonus > 0 ? row.armor_class.max_bonus : undefined;
      } else {
        maxDexBonus = 0;
      }
      const armour = {
        armourType: armourType[1],
        baseAc: row.armor_class.base,
        maxDexBonus,
        stealthDisadvantage: row.stealth_disadvantage ?? false,
      };
      item.armour = armour;
      if (maxDexBonus === undefined) delete armour.maxDexBonus;
    }

    items.push(item);
  }

  return { tools, items, categoryByItem, itemsByCategory };
}

async function buildFeats(featureKeysByName) {
  return mapLimit(await list('/feats'), 8, async (feat) => {
    const row = await detail(feat);
    const category = FEAT_CATEGORIES.get(row.type);
    if (category === undefined) throw new Error(`unknown feat type ${row.type}`);
    const result = {
      key: row.index,
      name: row.name,
      description: row.description,
      category,
    };
    const prerequisite = row.prerequisites ?? {};
    if (typeof prerequisite.minimum_level === 'number') {
      result.minLevel = prerequisite.minimum_level;
    }
    if (prerequisite.feature_named) {
      const from = featureKeysByName.get(prerequisite.feature_named) ?? [];
      if (from.length > 0) {
        result.featurePrereqs = [{ choose: 1, from }];
      } else {
        result.prereqText = prerequisite.feature_named;
        console.warn(
          `feat ${row.index} names the feature "${prerequisite.feature_named}", ` +
            'which no class carries; kept as text',
        );
      }
    } else if (Array.isArray(prerequisite.features)) {
      result.featurePrereqs = [
        { choose: 1, from: prerequisite.features.map((entry) => entry.index ?? entry) },
      ];
    }
    const repeatable =
      row.repeatable === true ||
      prerequisite.repeatable === true ||
      (typeof row.repeatable === 'string' && row.repeatable.trim() !== '');
    if (repeatable) result.repeatable = true;
    return result;
  });
}

/** The feats name a feature, but the pack stores keys. The same name can belong
 *  to several classes ("Spellcasting"), and the requirement is "any one". */
function featureKeysByName(classes) {
  const names = new Map();
  for (const classEntry of classes) {
    const features = [
      ...(classEntry.features ?? []),
      ...(classEntry.subclasses ?? []).flatMap((entry) => entry.features ?? []),
    ];
    for (const feature of features) {
      if (!names.has(feature.name)) names.set(feature.name, []);
      names.get(feature.name).push(feature.key);
    }
  }
  return names;
}

/** The 2024 API omits the target's save and the cantrip upgrade table; the
 *  2014 endpoint for the same index publishes both. A renamed or removed
 *  spell simply has no legacy row. */
async function legacySpell(index) {
  const response = await fetch(`${LEGACY_BASE}/spells/${index}`);
  if (!response.ok) return null;
  return response.json();
}

function spellRolls(row, legacy) {
  const rolls = { attack: undefined, save: undefined, damage: [], heal: undefined, scaling: [] };
  if (row.attack_type !== undefined) rolls.attack = { bonus: 0 };
  const saveIndex = legacy?.dc?.dc_type?.index;
  if (saveIndex !== undefined) rolls.save = { ability: saveIndex.toUpperCase() };

  const type =
    row.damage?.damage_type?.index ?? legacy?.damage?.[0]?.damage_type?.index;
  if (type === undefined) return rolls;

  const slotRows = row.damage?.damage_at_slot_level ?? {};
  const legacyRows = legacy?.damage?.[0] ?? {};
  let rows;
  if (row.level === 0) {
    rows = legacyRows.damage_at_character_level ?? slotRows;
  } else {
    rows =
      Object.keys(slotRows).length > 0
        ? slotRows
        : (legacyRows.damage_at_slot_level ?? {});
  }

  for (const [key, dice] of Object.entries(rows)) {
    const level = Number(key);
    if (row.level === 0) {
      if (level <= 1) rolls.damage.push({ dice, type });
      else rolls.scaling.push({ level, damage: [{ dice, type }] });
      continue;
    }
    if (level === row.level) rolls.damage.push({ dice, type });
    else if (level > row.level) rolls.scaling.push({ level, damage: [{ dice, type }] });
  }
  return rolls;
}

async function buildSpells() {
  return mapLimit(await list('/spells'), 8, async (spell) => {
    const row = await detail(spell);
    const legacy = await legacySpell(row.index);
    const components = new Set(row.components ?? []);
    const description = [row.description];
    if (row.higher_level) description.push(`Using a Higher-Level Spell Slot. ${row.higher_level}`);
    if (row.material) description.push(`Material: ${row.material}`);

    const result = {
      key: row.index,
      name: row.name,
      spellLevel: row.level,
      school: row.school.index,
      castingTime: row.casting_time,
      spellRange: row.range,
      duration: row.duration,
      concentration: row.concentration,
      ritual: row.ritual,
      verbal: components.has('V'),
      somatic: components.has('S'),
      material: components.has('M'),
      materialCostCp: materialCostCp(row.material),
      description: description.join('\n\n'),
    };
    if (row.damage?.damage_type) {
      result.damageTypes = [
        {
          damageType: row.damage.damage_type.index,
          selection: 'fixed',
          delivery: 'cast',
        },
      ];
    }
    const rolls = spellRolls(row, legacy);
    if (rolls.attack !== undefined) result.attack = rolls.attack;
    if (rolls.save !== undefined) result.save = rolls.save;
    if (rolls.damage.length > 0) result.damage = rolls.damage;
    if (rolls.scaling.length > 0) result.scaling = rolls.scaling;
    return result;
  });
}

function traitFeature(key, trait, level, pools, baseSpeed) {
  const feature = {
    key,
    name: trait.name,
    description: trait.description,
    level,
  };
  // The API publishes a trait's speed when it changes the species' own, so the
  // delta is data. Darkvision has no such field: its range lives in the
  // trait's name and description only, and this generator does not parse prose.
  if (
    typeof trait.speed === 'number' &&
    typeof baseSpeed === 'number' &&
    trait.speed !== baseSpeed
  ) {
    feature.effects = [
      {
        key: `${key}-speed`,
        name: `${trait.name} (Speed)`,
        baseValue: 0,
        speed: { speedDelta: trait.speed - baseSpeed },
      },
    ];
  }
  if (trait.spells?.length) {
    feature.grantedSpells = trait.spells.map((entry) => ({
      spell: entry.spell.index,
      grantLevel: level,
      replaceable: false,
    }));
  }
  applyTraitChoices(feature, trait.index, pools);
  return feature;
}

/** The 2024 traits whose choice is data, not prose. Matching on the trait's
 *  own index keeps the mapping visible and stops a rewrite of the description
 *  from silently changing the mechanics. */
function applyTraitChoices(feature, index, pools) {
  if (index === 'skillful') {
    feature.choices = [
      {
        key: 'skill',
        kind: 'skill',
        choose: 1,
        options: pools.skills.map((skill) => ({ skill })),
      },
    ];
  }
  if (index === 'versatile') {
    feature.choices = [
      {
        key: 'origin-feat',
        kind: 'origin_feat',
        choose: 1,
        options: pools.originFeats.map((feat) => ({ feat })),
      },
    ];
  }
  if (index === 'keen-senses') {
    feature.choices = [
      {
        key: 'skill',
        kind: 'skill',
        choose: 1,
        options: [{ skill: 'insight' }, { skill: 'perception' }, { skill: 'survival' }],
      },
    ];
  }
  if (
    index === 'elven-lineage' ||
    index === 'gnomish-lineage' ||
    index === 'fiendish-legacy'
  ) {
    feature.choices = [
      {
        key: 'casting-ability',
        kind: 'ability',
        choose: 1,
        options: [{ ability: 'INT' }, { ability: 'WIS' }, { ability: 'CHA' }],
      },
    ];
  }
}

async function buildSpecies(pools) {
  const rows = await mapLimit(await list('/species'), 6, async (species) => {
    const row = await detail(species);
    const subspecies = await mapLimit(row.subspecies ?? [], 6, (variant) => detail(variant));

    const speciesTraits = await mapLimit(row.traits ?? [], 6, (trait) => detail(trait));
    const features = speciesTraits.map((trait) =>
      traitFeature(`${row.index}-${trait.index}`, trait, null, pools, row.speed),
    );

    const variants = await mapLimit(subspecies, 4, async (variant) => {
      const variantTraits = await mapLimit(variant.traits ?? [], 6, async (ref) => ({
        level: ref.level ?? null,
        trait: await detail(ref),
      }));
      return {
        key: variant.index,
        name: variant.name,
        variantKind: variantKind(variant.name),
        features: variantTraits.map(({ level, trait }) =>
          traitFeature(`${variant.index}-${trait.index}`, trait, level, pools, row.speed),
        ),
      };
    });

    let size = 'medium';
    if (row.size) {
      size = row.size.toLowerCase();
    } else if (row.size_options) {
      // The schema stores one size per species. The API lets Tiefling choose
      // Small or Medium; the traditional Medium is the least surprising
      // default, and the warning keeps the limitation visible.
      console.warn(`species ${row.index} offers size options; storing medium`);
    }

    return {
      key: row.index,
      name: row.name,
      size,
      speed: row.speed,
      features,
      variants,
    };
  });

  return rows;
}

async function buildBackgrounds(proficiencies, equipment) {
  return mapLimit(await list('/backgrounds'), 6, async (background) => {
    const row = await detail(background);
    const skills = [];
    const tools = [];
    let toolChoice;
    for (const entry of row.proficiencies ?? []) {
      const proficiency = proficiencies.get(entry.index) ?? (await proficiencyDetail(entry));
      if (proficiency.type === 'Skills' && proficiency.reference?.url?.includes('/skills/')) {
        skills.push({ skill: proficiency.reference.index });
      }
      if (
        isToolType(proficiency.type) &&
        proficiency.reference?.url?.includes('/equipment/') &&
        equipment.tools.some((tool) => tool.key === proficiency.reference.index)
      ) {
        tools.push({ tool: proficiency.reference.index });
      }
    }
    for (const choice of row.proficiency_choices ?? []) {
      const pool = [];
      for (const option of choice.from?.options ?? []) {
        const item = option.item;
        if (!item) continue;
        const proficiency = proficiencies.get(item.index) ?? (await proficiencyDetail(item));
        if (
          isToolType(proficiency.type) &&
          proficiency.reference?.url?.includes('/equipment/') &&
          equipment.tools.some((tool) => tool.key === proficiency.reference.index)
        ) {
          pool.push(proficiency.reference.index);
        }
      }
      if (pool.length > 0) toolChoice = { choose: choice.choose, from: pool };
    }

    const result = {
      key: row.index,
      name: row.name,
      abilities: row.ability_scores.map((ability) => abilityCode(ability.name)),
    };
    if (row.feat) result.originFeats = [row.feat.index];
    if (skills.length > 0) result.skills = skills;
    if (tools.length > 0) result.tools = tools;
    if (toolChoice) result.toolChoice = toolChoice;
    const packages = startingEquipmentFrom(
      `${row.index}-package`,
      row.equipment_options ?? row.starting_equipment_options,
      equipment,
    );
    if (packages.length > 0) result.startingEquipment = packages;
    return result;
  });
}

/** The API nests a package inside a package: one `equipment_options` entry
 *  offers alternatives a, b, c under `from.options`, and an alternative is a
 *  list of counted references, money, or a nested choice. Each alternative
 *  becomes one pack package. */
function startingEquipmentFrom(prefix, options, equipment) {
  const packages = [];
  for (const [index, option] of (options ?? []).entries()) {
    for (const [alternativeIndex, alternative] of (option.from?.options ?? []).entries()) {
      const entries = [];
      addAlternative(entries, alternative, equipment);
      if (entries.length === 0) continue;
      const letter = String.fromCharCode(97 + alternativeIndex);
      packages.push({
        key: `${prefix}-${packages.length + 1}`,
        name: `Package ${index + 1}${letter}`,
        entries,
      });
    }
  }
  return packages;
}

function addAlternative(entries, alternative, equipment) {
  if (alternative.option_type === 'money') {
    entries.push({
      moneyCp: gpToCp({ quantity: alternative.count, unit: alternative.unit }),
    });
    return;
  }
  if (alternative.option_type === 'multiple') {
    for (const item of alternative.items ?? []) addEntry(entries, item, equipment);
    return;
  }
  addEntry(entries, alternative, equipment);
}

function addEntry(entries, item, equipment) {
  if (item.option_type === 'money') {
    entries.push({ moneyCp: gpToCp({ quantity: item.count, unit: item.unit }) });
    return;
  }
  if (item.option_type === 'choice') {
    const from = choicePool(item.choice, equipment);
    if (from.length > 0) entries.push({ choose: item.choice.choose ?? 1, from });
    return;
  }
  if (item.option_type !== 'counted_reference') {
    throw new Error(`unknown equipment entry ${item.option_type}`);
  }
  const url = item.of?.url ?? '';
  if (url.includes('/equipment-categories/')) {
    const from = equipment.itemsByCategory.get(item.of.index) ?? [];
    if (from.length > 0) entries.push({ choose: item.count ?? 1, from });
    return;
  }
  entries.push({ item: item.of.index, quantity: item.count ?? 1 });
}

function choicePool(choice, equipment) {
  const source = choice.from ?? {};
  if (source.option_set_type === 'equipment_category') {
    return equipment.itemsByCategory.get(source.equipment_category.index) ?? [];
  }
  const pool = [];
  for (const option of source.options ?? []) {
    if (option.option_type !== 'counted_reference') continue;
    pool.push(option.of.index);
  }
  return pool;
}

const TOOL_PROFICIENCY_TYPES = new Set([
  'Tools',
  "Artisan's Tools",
  'Musical Instruments',
  'Other',
]);

function isToolType(type) {
  return TOOL_PROFICIENCY_TYPES.has(type);
}

function classFeatureGrants(levels) {
  const grants = [];
  let previousMastery = 0;
  for (const level of levels) {
    const names = new Set((level.features ?? []).map((feature) => feature.name));
    if (names.has('Ability Score Improvement')) {
      grants.push({ level: level.level, kind: 'asi_or_feat', opens: 1 });
    }
    if (names.has('Epic Boon')) {
      grants.push({ level: level.level, kind: 'epic_boon', opens: 1 });
    }
    if (names.has('Fighting Style')) {
      grants.push({ level: level.level, kind: 'fighting_style', opens: 1 });
    }
    const mastery = level.class_specific?.weapon_mastery;
    if (typeof mastery === 'number') {
      const opens = mastery - previousMastery;
      if (opens > 0) {
        grants.push({ level: level.level, kind: 'weapon_mastery', opens });
      }
      previousMastery = mastery;
    }
  }
  return grants;
}

function castingProgression(index, ability, levels) {
  if (ability === null) return 'none';
  if (index === 'warlock') return 'pact';
  const first = levels.find((level) => level.level === 1);
  const slots = first?.spellcasting?.spell_slots_level_1 ?? 0;
  if (slots > 0) return 'full';
  return 'half';
}

function slotRecovery(index, ability) {
  if (ability === null) return null;
  if (index === 'warlock') return 'short_rest';
  return 'long_rest';
}

/** The 2024 SRD prints "Extra Attack" at 5, "Two Extra Attacks" at 11 and
 *  "Three Extra Attacks" at 20. The name states how many attacks the level
 *  grants, so a class table is read instead of a list of class names. */
const EXTRA_ATTACK = /^(?:(One|Two|Three) )?Extra Attacks?$/;
const EXTRA_COUNT = { One: 1, Two: 2, Three: 3 };

function attackCounts(levels) {
  const counts = [];
  for (const level of levels) {
    let extra = 0;
    for (const feature of level.features ?? []) {
      const match = EXTRA_ATTACK.exec(feature.name);
      if (match === null) continue;
      extra = Math.max(extra, EXTRA_COUNT[match[1]] ?? 1);
    }
    if (extra === 0) continue;
    counts.push({ level: level.level, attacks: 1 + extra });
  }
  return counts;
}

function classProgress(levels) {
  const cantripCounts = [];
  const preparedCounts = [];
  const spellSlots = [];
  for (const level of levels) {
    const casting = level.spellcasting;
    if (casting === undefined) continue;
    if (casting.cantrips_known > 0) {
      cantripCounts.push({ level: level.level, cantrips: casting.cantrips_known });
    }
    if (casting.prepared_spells > 0) {
      preparedCounts.push({ level: level.level, maxPrepared: casting.prepared_spells });
    }
    for (let slotLevel = 1; slotLevel <= 9; slotLevel++) {
      const count = casting[`spell_slots_level_${slotLevel}`] ?? 0;
      if (count > 0) {
        spellSlots.push({ level: level.level, slotLevel, slotCount: count });
      }
    }
  }
  return { cantripCounts, preparedCounts, spellSlots };
}

/** 2024 multiclassing needs 13 in the class's primary ability. The API lists
 *  fixed abilities in `ability_scores` and alternatives in
 *  `ability_score_options` ("Strength or Dexterity"), which is one group with
 *  a choose count. */
function multiclassPrereqs(row) {
  const primary = row.primary_ability;
  if (!primary) return [];

  const groups = [];
  for (const score of primary.ability_scores ?? []) {
    groups.push({ choose: 1, minScore: 13, from: [abilityCode(score.name)] });
  }
  const options = primary.ability_score_options;
  if (options) {
    const from = (options.from?.options ?? []).map((option) =>
      abilityCode(option.item.name),
    );
    if (from.length > 0) {
      groups.push({ choose: options.choose, minScore: 13, from });
    }
  }
  return groups;
}

function applyClassFeatureChoices(feature, className) {
  const prefix = `${className}-`;
  const key = feature.key.startsWith(prefix)
    ? feature.key.slice(prefix.length)
    : feature.key;
  if (className === 'rogue' && key === 'expertise') {
    feature.choices = [
      {
        key: 'expertise',
        kind: 'skill_expertise',
        choose: 2,
        counts: [
          { level: 1, count: 2 },
          { level: 6, count: 4 },
        ],
      },
    ];
  }
  if (className === 'rogue' && key === 'thieves-cant') {
    feature.choices = [
      {
        key: 'language',
        kind: 'language',
        choose: 1,
        options: [{ language: 'thieves-cant' }],
      },
    ];
  }
  if (className === 'wizard' && key === 'spellcasting') {
    const counts = [];
    for (let level = 1; level <= 20; level++) {
      counts.push({ level, count: 6 + 2 * (level - 1) });
    }
    feature.choices = [
      { key: 'spellbook', kind: 'spellbook', choose: 6, counts },
    ];
  }
  if (className === 'cleric' && key === 'divine-order') {
    addOrderOptions(feature, [
      {
        key: 'cleric-divine-order-protector',
        name: 'Protector',
        description: 'Heavy armour and martial weapons.',
        armourTypes: ['heavy'],
        weaponCategories: ['martial_melee', 'martial_ranged'],
      },
      {
        key: 'cleric-divine-order-thaumaturge',
        name: 'Thaumaturge',
        description: 'One extra Cleric cantrip and a bonus to Arcana and Religion checks.',
        choices: [{ key: 'cantrip', kind: 'spell', choose: 1 }],
      },
    ]);
  }
  if (className === 'warlock' && key === 'eldritch-invocations') {
    feature.choices = [
      {
        key: 'invocation',
        kind: 'invocation',
        choose: 1,
        counts: WARLOCK_INVOCATION_COUNTS,
        options: WARLOCK_INVOCATIONS.map((invocation) => ({
          invocation: invocation.key,
        })),
      },
    ];
  }
  if (className === 'druid' && key === 'primal-order') {
    addOrderOptions(feature, [
      {
        key: 'druid-primal-order-magician',
        name: 'Magician',
        description: 'One extra Druid cantrip and a bonus to Arcana and Nature checks.',
        choices: [{ key: 'cantrip', kind: 'spell', choose: 1 }],
      },
      {
        key: 'druid-primal-order-warden',
        name: 'Warden',
        description: 'Medium armour and martial weapons.',
        armourTypes: ['medium'],
        weaponCategories: ['martial_melee', 'martial_ranged'],
      },
    ]);
  }
}

/** The resources the SRD's classes spend, keyed by class and feature. Each
 *  entry quotes the text it encodes. A total that is not a straight line
 *  (Rage, Second Wind, Channel Divinity, Wild Shape, Action Surge) stays
 *  manual: the sheet lets the player write the maximum rather than growing an
 *  expression language that cannot express a table. */
const CLASS_RESOURCES = {
  'barbarian:rage': {
    // "You can enter your Rage the number of times shown for your Barbarian
    // level in the Rages column": 2, 3, 4, 5, 6 at levels 1, 3, 6, 12, 17.
    key: 'rage',
    name: 'Rage',
    max: [],
    maxByLevel: [
      { level: 1, max: 2 },
      { level: 3, max: 3 },
      { level: 6, max: 4 },
      { level: 12, max: 5 },
      { level: 17, max: 6 },
    ],
    recovery: [{ event: 'short_rest', amount: 1 }, { event: 'long_rest' }],
  },
  'monk:monks-focus': {
    // "Your Monk level determines the number of points you have... you regain
    // all your expended points" at the end of a Short or Long Rest.
    key: 'focus-points',
    name: 'Focus Points',
    max: [{ kind: 'class_level', class: 'monk' }],
    recovery: [{ event: 'short_rest' }, { event: 'long_rest' }],
  },
  'cleric:channel-divinity': {
    // "You can use this class's Channel Divinity twice... You gain additional
    // uses ... as shown in the Channel Divinity column": 2, 3, 4 at levels
    // 2, 6, 18.
    key: 'channel-divinity',
    name: 'Channel Divinity',
    max: [],
    maxByLevel: [
      { level: 2, max: 2 },
      { level: 6, max: 3 },
      { level: 18, max: 4 },
    ],
    recovery: [{ event: 'short_rest', amount: 1 }, { event: 'long_rest' }],
  },
  'fighter:second-wind': {
    // "You can use this feature twice... When you reach certain Fighter levels,
    // you gain more uses ... as shown in the Second Wind column": 2, 3, 4 at
    // levels 1, 4, 10.
    key: 'second-wind',
    name: 'Second Wind',
    max: [],
    maxByLevel: [
      { level: 1, max: 2 },
      { level: 4, max: 3 },
      { level: 10, max: 4 },
    ],
    recovery: [{ event: 'short_rest', amount: 1 }, { event: 'long_rest' }],
  },
  'fighter:action-surge': {
    // "Once you use this feature, you can't do so again until you finish a
    // Short or Long Rest. Starting at level 17, you can use it twice."
    key: 'action-surge',
    name: 'Action Surge',
    max: [],
    maxByLevel: [
      { level: 2, max: 1 },
      { level: 17, max: 2 },
    ],
    recovery: [{ event: 'short_rest' }, { event: 'long_rest' }],
  },
  'bard:bardic-inspiration': {
    // "...a number of times equal to your Charisma modifier (minimum of once),
    // and you regain all expended uses when you finish a Long Rest."
    key: 'bardic-inspiration',
    name: 'Bardic Inspiration',
    max: [{ kind: 'ability_modifier', ability: 'CHA' }],
    minimum: 1,
    recovery: [{ event: 'long_rest' }],
  },
  'druid:wild-shape': {
    // "You can use Wild Shape twice... You gain additional uses ... as shown
    // in the Wild Shape column": 2, 3, 4 at levels 2, 6, 17.
    key: 'wild-shape',
    name: 'Wild Shape',
    max: [],
    maxByLevel: [
      { level: 2, max: 2 },
      { level: 6, max: 3 },
      { level: 17, max: 4 },
    ],
    recovery: [{ event: 'short_rest', amount: 1 }, { event: 'long_rest' }],
  },
  'paladin:lay-on-hands': {
    // "...a total number of Hit Points equal to five times your Paladin
    // level... replenishes when you finish a Long Rest."
    key: 'lay-on-hands',
    name: 'Lay On Hands',
    max: [{ kind: 'class_level', class: 'paladin', multiplier: 5 }],
    recovery: [{ event: 'long_rest' }],
  },
  'sorcerer:font-of-magic': {
    // "You have 2 Sorcery Points, and you gain more as you reach higher
    // levels... You regain all expended Sorcery Points when you finish a Long
    // Rest."
    key: 'sorcery-points',
    name: 'Sorcery Points',
    max: [{ kind: 'class_level', class: 'sorcerer' }],
    recovery: [{ event: 'long_rest' }],
  },
};

/** The SRD's Eldritch Invocation Options (SRD 5.2.1 p. 70). The API publishes
 *  the Warlock feature but not this section, so the level, the repeatable flag
 *  and the chained pact prerequisites are curated here. Text is the SRD's. */
const WARLOCK_INVOCATIONS = [
  {
    key: 'agonizing-blast',
    name: 'Agonizing Blast',
    minLevel: 2,
    repeatable: true,
    description:
      'Choose one of your known Warlock cantrips that deals damage. You can add your Charisma modifier to that spell’s damage rolls.',
  },
  {
    key: 'armor-of-shadows',
    name: 'Armor of Shadows',
    description: 'You can cast Mage Armor on yourself without expending a spell slot.',
  },
  {
    key: 'ascendant-step',
    name: 'Ascendant Step',
    minLevel: 5,
    description: 'You can cast Levitate on yourself without expending a spell slot.',
  },
  {
    key: 'devils-sight',
    name: 'Devil’s Sight',
    minLevel: 2,
    description:
      'You can see normally in Dim Light and Darkness—both magical and nonmagical—within 120 feet of yourself.',
  },
  {
    key: 'devouring-blade',
    name: 'Devouring Blade',
    minLevel: 12,
    description:
      'The Extra Attack of your Thirsting Blade invocation confers two extra attacks rather than one.',
    invocationPrereqs: ['thirsting-blade'],
  },
  {
    key: 'eldritch-mind',
    name: 'Eldritch Mind',
    description:
      'You have Advantage on Constitution saving throws that you make to maintain Concentration.',
  },
  {
    key: 'eldritch-smite',
    name: 'Eldritch Smite',
    minLevel: 5,
    description:
      'Once per turn when you hit a creature with your pact weapon, you can expend a Pact Magic spell slot to deal an extra 1d8 Force damage to the target, plus another 1d8 per level of the spell slot, and you can give the target the Prone condition if it is Huge or smaller.',
    invocationPrereqs: ['pact-of-the-blade'],
  },
  {
    key: 'eldritch-spear',
    name: 'Eldritch Spear',
    minLevel: 2,
    repeatable: true,
    description:
      'Choose one of your known Warlock cantrips that deals damage and has a range of 10+ feet. When you cast that spell, its range increases by a number of feet equal to 30 times your Warlock level.',
  },
  {
    key: 'fiendish-vigor',
    name: 'Fiendish Vigor',
    minLevel: 2,
    description:
      'You can cast False Life on yourself without expending a spell slot. When you cast the spell with this feature, you don’t roll the die for the Temporary Hit Points; you automatically get the highest number on the die.',
  },
  {
    key: 'gaze-of-two-minds',
    name: 'Gaze of Two Minds',
    minLevel: 5,
    description:
      'You can use a Bonus Action to touch a willing creature and perceive through its senses until the end of your next turn. While perceiving through the other creature’s senses, you can cast spells as if you were in your space or the other creature’s space if the two of you are within 60 feet of each other.',
  },
  {
    key: 'gift-of-the-depths',
    name: 'Gift of the Depths',
    minLevel: 5,
    description:
      'You can breathe underwater, and you gain a Swim Speed equal to your Speed. You can also cast Water Breathing once without expending a spell slot, regaining that use on a Long Rest.',
  },
  {
    key: 'gift-of-the-protectors',
    name: 'Gift of the Protectors',
    minLevel: 9,
    description:
      'A new page appears in your Book of Shadows. When any creature whose name is on the page is reduced to 0 Hit Points but not killed outright, the creature magically drops to 1 Hit Point instead. Once this magic is triggered, no creature can benefit from it until you finish a Long Rest.',
    invocationPrereqs: ['pact-of-the-tome'],
  },
  {
    key: 'investment-of-the-chain-master',
    name: 'Investment of the Chain Master',
    minLevel: 5,
    description:
      'When you cast Find Familiar, you infuse the summoned familiar with a measure of your eldritch power: it gains a Fly or Swim Speed of 40 feet, you can command it to attack as a Bonus Action, its damage can be Necrotic or Radiant, it uses your spell save DC, and you can grant it Resistance as a Reaction.',
    invocationPrereqs: ['pact-of-the-chain'],
  },
  {
    key: 'lessons-of-the-first-ones',
    name: 'Lessons of the First Ones',
    minLevel: 2,
    repeatable: true,
    description:
      'You gain one Origin feat of your choice. Each time you gain this invocation, choose a different Origin feat.',
  },
  {
    key: 'lifedrinker',
    name: 'Lifedrinker',
    minLevel: 9,
    description:
      'Once per turn when you hit a creature with your pact weapon, you can deal an extra 1d6 Necrotic, Psychic, or Radiant damage to the creature, and you can expend one of your Hit Point Dice to regain Hit Points equal to the roll plus your Constitution modifier.',
    invocationPrereqs: ['pact-of-the-blade'],
  },
  {
    key: 'mask-of-many-faces',
    name: 'Mask of Many Faces',
    minLevel: 2,
    description: 'You can cast Disguise Self without expending a spell slot.',
  },
  {
    key: 'master-of-myriad-forms',
    name: 'Master of Myriad Forms',
    minLevel: 5,
    description: 'You can cast Alter Self without expending a spell slot.',
  },
  {
    key: 'misty-visions',
    name: 'Misty Visions',
    minLevel: 2,
    description: 'You can cast Silent Image without expending a spell slot.',
  },
  {
    key: 'one-with-shadows',
    name: 'One with Shadows',
    minLevel: 5,
    description:
      'While you’re in an area of Dim Light or Darkness, you can cast Invisibility on yourself without expending a spell slot.',
  },
  {
    key: 'otherworldly-leap',
    name: 'Otherworldly Leap',
    minLevel: 2,
    description: 'You can cast Jump on yourself without expending a spell slot.',
  },
  {
    key: 'pact-of-the-blade',
    name: 'Pact of the Blade',
    description:
      'As a Bonus Action, you can conjure a pact weapon or bond with a magic weapon you touch. You can use your Charisma modifier for its attack and damage rolls, and it can deal Necrotic, Psychic, or Radiant damage.',
  },
  {
    key: 'pact-of-the-chain',
    name: 'Pact of the Chain',
    description:
      'You learn Find Familiar and can cast it as a Magic action without expending a spell slot, choosing a normal form or one of the special forms.',
  },
  {
    key: 'pact-of-the-tome',
    name: 'Pact of the Tome',
    description:
      'You conjure a Book of Shadows that grants three cantrips and two level 1 ritual spells as prepared Warlock spells, and that serves as a Spellcasting Focus.',
  },
  {
    key: 'repelling-blast',
    name: 'Repelling Blast',
    minLevel: 2,
    repeatable: true,
    description:
      'Choose one of your known Warlock cantrips that requires an attack roll. When you hit a Large or smaller creature with that cantrip, you can push the creature up to 10 feet straight away from you.',
  },
  {
    key: 'thirsting-blade',
    name: 'Thirsting Blade',
    minLevel: 5,
    description:
      'You gain the Extra Attack feature for your pact weapon only, attacking twice with the weapon instead of once.',
    invocationPrereqs: ['pact-of-the-blade'],
  },
  {
    key: 'visions-of-distant-realms',
    name: 'Visions of Distant Realms',
    minLevel: 9,
    description: 'You can cast Arcane Eye without expending a spell slot.',
  },
  {
    key: 'whispers-of-the-grave',
    name: 'Whispers of the Grave',
    minLevel: 7,
    description: 'You can cast Speak with Dead without expending a spell slot.',
  },
  {
    key: 'witch-sight',
    name: 'Witch Sight',
    minLevel: 15,
    description: 'You have Truesight with a range of 30 feet.',
  },
];

/** The Invocations column of the Warlock Features table. Rows are totals, so
 *  only the levels where the total changes are recorded. */
const WARLOCK_INVOCATION_COUNTS = [
  { level: 1, count: 1 },
  { level: 2, count: 3 },
  { level: 5, count: 5 },
  { level: 7, count: 6 },
  { level: 9, count: 7 },
  { level: 12, count: 8 },
  { level: 15, count: 9 },
  { level: 18, count: 10 },
];

function applyFeatureResources(feature, className) {
  const prefix = `${className}-`;
  const key = feature.key.startsWith(prefix)
    ? feature.key.slice(prefix.length)
    : feature.key;
  const resource = CLASS_RESOURCES[`${className}:${key}`];
  if (resource !== undefined) feature.resources = [resource];
}

function addOrderOptions(feature, options) {
  feature.options = options.map((option) => ({ ...option, level: 1 }));
  feature.choices = [
    {
      key: 'order',
      kind: 'feature_option',
      choose: 1,
      options: options.map((option) => ({ feature: option.key })),
    },
  ];
}

async function buildClasses(equipment, proficiencies) {  const rows = await mapLimit(await list('/classes'), 4, async (classEntry) => {
    const row = await detail(classEntry);
    const levels = await api(pathOf(row.class_levels));
    const ability = row.spellcasting?.spellcasting_ability?.name ?? null;

    const featureRefs = new Map();
    for (const level of levels) {
      for (const feature of level.features ?? []) {
        if (!featureRefs.has(feature.index)) {
          featureRefs.set(feature.index, { level: level.level, ref: feature });
        }
      }
    }
    const features = [];
    for (const { level, ref } of featureRefs.values()) {
      const feature = await api(pathOf(ref.url));
      const entry = {
        key: feature.index,
        name: feature.name,
        description: feature.description,
        level,
      };
      applyClassFeatureChoices(entry, row.index);
      applyFeatureResources(entry, row.index);
      features.push(entry);
    }

    const fixedSkills = new Set();
    const fixedTools = new Set();
    let skillChoice;
    let toolChoice;
    const armourTypes = new Set();
    const weaponCategories = new Set();

    for (const choice of row.proficiency_choices ?? []) {
      const skillRefs = [];
      const toolRefs = [];
      for (const option of choice.from?.options ?? []) {
        const item = option.item;
        if (!item) continue;
        const proficiency = proficiencies.get(item.index) ?? (await proficiencyDetail(item));
        if (proficiency.type === 'Skills' && proficiency.reference?.url?.includes('/skills/')) {
          skillRefs.push(proficiency.reference.index);
        }
        if (
          isToolType(proficiency.type) &&
          proficiency.reference?.url?.includes('/equipment/') &&
          equipment.tools.some((tool) => tool.key === proficiency.reference.index)
        ) {
          toolRefs.push(proficiency.reference.index);
        }
      }

      if (skillRefs.length > 0 && toolRefs.length > 0) {
        throw new Error(`class ${row.index} has a mixed skill/tool choice`);
      }
      if (skillRefs.length > 0) {
        if (skillChoice) throw new Error(`class ${row.index} has more than one skill choice`);
        if (choice.choose > skillRefs.length) {
          throw new Error(`class ${row.index} chooses ${choice.choose} from ${skillRefs.length}`);
        }
        skillChoice = { choose: choice.choose, from: skillRefs };
      }
      if (toolRefs.length > 0) {
        if (toolChoice) throw new Error(`class ${row.index} has more than one tool choice`);
        if (choice.choose > toolRefs.length) {
          throw new Error(`class ${row.index} chooses ${choice.choose} from ${toolRefs.length}`);
        }
        toolChoice = { choose: choice.choose, from: toolRefs };
      }
    }

    for (const entry of row.proficiencies ?? []) {
      const proficiency = proficiencies.get(entry.index) ?? (await proficiencyDetail(entry));
      const name = proficiency.name;

      if (name === 'All armor') {
        for (const value of ['light', 'medium', 'heavy', 'shield']) armourTypes.add(value);
        continue;
      }
      if (name === 'Light Armor') armourTypes.add('light');
      if (name === 'Medium Armor') armourTypes.add('medium');
      if (name === 'Heavy Armor') armourTypes.add('heavy');
      if (name === 'Shields') armourTypes.add('shield');

      if (name === 'Simple Weapons') {
        weaponCategories.add('simple_melee');
        weaponCategories.add('simple_ranged');
      }
      if (name === 'Martial Weapons') {
        weaponCategories.add('martial_melee');
        weaponCategories.add('martial_ranged');
      }

      if (proficiency.type === 'Skills' && proficiency.reference?.url?.includes('/skills/')) {
        fixedSkills.add(proficiency.reference.index);
      }

      if (proficiency.reference?.url?.includes('/equipment/')) {
        const equipmentIndex = proficiency.reference.index;
        if (
          isToolType(proficiency.type) &&
          equipment.tools.some((tool) => tool.key === equipmentIndex)
        ) {
          fixedTools.add(equipmentIndex);
        }
        const category = equipment.categoryByItem.get(equipmentIndex);
        if (category !== null && category !== undefined && name !== 'Simple Weapons') {
          weaponCategories.add(category);
        }
      }
    }

    const spells = row.spells ? (await api(pathOf(row.spells))).results.map((spell) => spell.index) : [];
    const progress = classProgress(levels);

    const subclasses = await mapLimit(row.subclasses ?? [], 3, async (subclass) => {
      const sub = await detail(subclass);
      const features = sub.features ?? [];
      const unlockLevel = features.length === 0 ? 1 : Math.min(...features.map((f) => f.level));
      return {
        key: sub.index,
        name: sub.name,
        unlockLevel,
        castingProgression:
          sub.index === 'eldritch-knight' || sub.index === 'arcane-trickster'
            ? 'third'
            : 'none',
        features: features.map((feature) => ({
          key: `${sub.index}-${slug(feature.name)}`,
          name: feature.name,
          description: feature.description,
          level: feature.level,
        })),
      };
    });

    return {
      key: row.index,
      name: row.name,
      hitDie: row.hit_die,
      spellcastingAbility: ability === null ? null : abilityCode(ability),
      castingProgression: castingProgression(row.index, ability, levels),
      slotRecovery: slotRecovery(row.index, ability),
      grants: classFeatureGrants(levels),
      cantripCounts: progress.cantripCounts,
      preparedCounts: progress.preparedCounts,
      attackCounts: attackCounts(levels),
      spellSlots: progress.spellSlots,
      savingThrows: row.saving_throws.map((saving) => abilityCode(saving.name)),
      skills: [...fixedSkills].map((skill) => ({ skill })),
      tools: [...fixedTools].map((tool) => ({ tool })),
      skillChoice,
      toolChoice,
      armourTypes: [...armourTypes],
      weaponCategories: [...weaponCategories],
      multiclassPrereqs: multiclassPrereqs(row),
      spells,
      features,
      startingEquipment: startingEquipmentFrom(
        `${row.index}-package`,
        row.starting_equipment_options ?? row.equipment_options,
        equipment,
      ),
      subclasses,
    };
  });

  return rows;
}

async function main() {
  const vocabulary = await buildVocabulary();
  const equipment = await buildEquipment();
  const proficiencyRows = await mapLimit(await list('/proficiencies'), 8, (entry) =>
    proficiencyDetail(entry),
  );
  const proficiencies = new Map(proficiencyRows.map((entry) => [entry.index, entry]));
  const spells = await buildSpells();
  const backgrounds = await buildBackgrounds(proficiencies, equipment);
  const classes = await buildClasses(equipment, proficiencies);
  const feats = await buildFeats(featureKeysByName(classes));
  const species = await buildSpecies({
    skills: vocabulary.skills.map((skill) => skill.key),
    originFeats: feats.filter((feat) => feat.category === 'origin').map((feat) => feat.key),
  });

  const pack = {
    format: 'ember-codex.pack',
    formatVersion: 1,
    source: SOURCE,
    skills: vocabulary.skills,
    tools: equipment.tools,
    languages: vocabulary.languages,
    species,
    backgrounds,
    classes,
    feats,
    spells,
    invocations: WARLOCK_INVOCATIONS,
    items: equipment.items,
  };

  const output = [
    '// AUTO-GENERATED by tools/generate-srd-pack.mjs. Do not edit by hand.',
    '// Source: System Reference Document 5.2.1 (CC-BY-4.0), read from',
    '// https://www.dnd5eapi.co/api/2024.',
    '',
    `export const SRD_PACK_JSON: string = ${JSON.stringify(JSON.stringify(pack))};`,
    '',
  ].join('\n');

  mkdirSync(new URL('../shared/srd', import.meta.url), { recursive: true });
  writeFileSync(new URL('../shared/srd/srdPack.ts', import.meta.url), output, 'utf8');
  console.log(
    `wrote shared/srd/srdPack.ts: ${classes.length} classes, ${spells.length} spells, ` +
      `${equipment.items.length} items, ${feats.length} feats, ${species.length} species`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
