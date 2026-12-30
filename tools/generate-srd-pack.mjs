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

import { applySrdAutomation } from './srd-automation.mjs';

const BASE = 'https://www.dnd5eapi.co/api/2024';
const LEGACY_BASE = 'https://www.dnd5eapi.co/api';
const SOURCE = {
  key: 'srd-5.2.1',
  name: 'System Reference Document 5.2.1',
  version: '5.2.1',
  license: 'CC-BY-4.0',
  // Word for word from the SRD's Legal Information page, which also asks for no
  // other attribution to Wizards.
  attribution:
    'This work includes material from the System Reference Document 5.2.1 (“SRD 5.2.1”) by ' +
    'Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is ' +
    'licensed under the Creative Commons Attribution 4.0 International License, available at ' +
    'https://creativecommons.org/licenses/by/4.0/legalcode. ' +
    'This material has been adapted for use in this app.',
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

/** Armour the source files under the wrong category. */
const ARMOUR_TYPE_OVERRIDES = new Map([['hide-armor', 'medium']]);

/** Text the source runs on into the next entry of the document. */
const DESCRIPTION_OVERRIDES = new Map([
  ['ladder', 'A Ladder is 10 feet tall. You must climb to move up or down it.'],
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

/** The ability a tool's checks use. Every SRD tool states one. */
function toolAbility(row) {
  if (row.ability === undefined) throw new Error(`tool ${row.index} states no ability`);
  return row.ability.index.toUpperCase();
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
        ability: toolAbility(row),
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
    if (row.description?.length) {
      item.description = DESCRIPTION_OVERRIDES.get(row.index) ?? row.description.join('\n');
    }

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
        armourType: ARMOUR_TYPE_OVERRIDES.get(row.index) ?? armourType[1],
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
    applyFeatChoices(result, row.index);
    return result;
  });
}

/** The feats whose benefit is a picked ability score. The description carries
 *  the text; the choice carries the mechanism, so the +1 reaches the sheet.
 *  `ability-score-improvement` stays prose: its "+2 one, or +1 two" shape is
 *  the background distribution, not a single pick. */
const FEAT_ABILITY_CHOICES = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'];

function applyFeatChoices(feat, key) {
  if (key === 'grappler') {
    feat.choices = [
      {
        key: 'ability',
        kind: 'ability',
        choose: 1,
        abilityBonus: 1,
        abilityMax: 20,
        options: [{ ability: 'STR' }, { ability: 'DEX' }],
      },
    ];
  }
  if (key.startsWith('boon-')) {
    feat.choices = [
      {
        key: 'ability',
        kind: 'ability',
        choose: 1,
        abilityBonus: 1,
        abilityMax: 30,
        options: FEAT_ABILITY_CHOICES.map((ability) => ({ ability })),
      },
    ];
  }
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

/** The 2024 API publishes no damage for a few spells, and the 2014 table for
 *  the same index fills them. A renamed or new spell has no legacy row. */
async function legacyDamage(index) {
  const response = await fetch(`${LEGACY_BASE}/spells/${index}`);
  if (!response.ok) return undefined;
  return (await response.json()).damage?.[0];
}

function spellRolls(row, damage) {
  const rolls = { attack: undefined, save: undefined, damage: [], heal: undefined, scaling: [] };
  if (row.attack_type !== undefined) rolls.attack = { bonus: 0 };
  const saveIndex = row.dc?.dc_type?.index;
  if (saveIndex !== undefined) rolls.save = { ability: saveIndex.toUpperCase() };

  for (const part of [damage ?? []].flat()) addDamage(rolls, row.level, part);
  addHeal(rolls, row.level, SPELL_HEAL[row.index] ?? {});
  return rolls;
}

function addDamage(rolls, spellLevel, damage) {
  const type = damage.damage_type?.index;
  if (type === undefined) return;

  let rows = damage.damage_at_slot_level ?? {};
  if (spellLevel === 0) {
    rows = damage.damage_at_character_level ?? rows;
  }
  // A cantrip's table is keyed by character level and starts at 1.
  const baseLevel = Math.max(1, spellLevel);
  const roll = (dice) => {
    if (damage.separate) return { dice, type, separate: true };
    return { dice, type };
  };
  // The save is stored once, with the damage at the spell's own level.
  const baseRoll = (dice) => {
    if (damage.save === undefined) return roll(dice);
    return { ...roll(dice), save: damage.save };
  };

  for (const [key, dice] of Object.entries(rows)) {
    const level = Number(key);
    if (level <= 1 && spellLevel === 0) rolls.damage.push(roll(dice));
    else if (level === spellLevel) rolls.damage.push(baseRoll(dice));
    else if (level > baseLevel) scalingRow(rolls, level).damage.push(roll(dice));
  }
}

function addHeal(rolls, spellLevel, rows) {
  for (const [key, dice] of Object.entries(rows)) {
    const level = Number(key);
    if (level === spellLevel) rolls.heal = dice;
    else scalingRow(rolls, level).heal = dice;
  }
}

function scalingRow(rolls, level) {
  let found = rolls.scaling.find((entry) => entry.level === level);
  if (found === undefined) {
    found = { level, damage: [] };
    rolls.scaling.push(found);
  }
  return found;
}

async function buildSpells() {
  return mapLimit(await list('/spells'), 8, async (spell) => {
    const row = await detail(spell);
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
    const damage = SPELL_DAMAGE[row.index] ?? row.damage ?? (await legacyDamage(row.index));
    const published = [SPELL_DAMAGE[row.index] ?? row.damage ?? []].flat();
    const types = [...new Set(published.map((part) => part.damage_type?.index).filter(Boolean))];
    if (types.length > 0) {
      result.damageTypes = types.map((type) => ({
        damageType: type,
        selection: 'fixed',
        delivery: 'cast',
      }));
    }
    const rolls = spellRolls(row, damage);
    if (rolls.attack !== undefined) result.attack = rolls.attack;
    if (rolls.save !== undefined) result.save = rolls.save;
    if (rolls.damage.length > 0) result.damage = rolls.damage;
    if (rolls.heal !== undefined) result.heal = rolls.heal;
    if (rolls.scaling.length > 0) result.scaling = rolls.scaling;
    const effects = SPELL_EFFECTS[row.index];
    if (effects !== undefined) result.effects = effects;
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
        speeds: [{ kind: 'walk', speedDelta: trait.speed - baseSpeed }],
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

/** Named, not read from the level table: the 2024 Paladin and Ranger have slots
 *  at level 1, as the full casters do. */
function castingProgression(index, ability) {
  if (ability === null) return 'none';
  if (index === 'warlock') return 'pact';
  if (index === 'paladin' || index === 'ranger') return 'half';
  return 'full';
}

function slotRecovery(index, ability) {
  if (ability === null) return null;
  if (index === 'warlock') return 'short_rest';
  return 'long_rest';
}

/** The Spell Preparation by Class table: when a class changes its prepared
 *  spells, and how many. */
const PREPARED_CHANGE = {
  bard: 'level_up',
  cleric: 'long_rest_any',
  druid: 'long_rest_any',
  paladin: 'long_rest_one',
  ranger: 'long_rest_one',
  sorcerer: 'level_up',
  warlock: 'level_up',
  wizard: 'long_rest_any',
};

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

const MARTIAL_WEAPONS = ['martial_melee', 'martial_ranged'];
const LIGHT_AND_MEDIUM = ['light', 'medium', 'shield'];

/** What each class gives when it is not the first, which the API does not
 *  list. `skills` draws one skill from the class's own pool, or from every
 *  skill where the pool is already all of them, and `instrument` one tool from
 *  the class's own tool pool. */
const MULTICLASS = {
  barbarian: { armourTypes: ['shield'], weaponCategories: MARTIAL_WEAPONS },
  bard: { skills: true, instrument: true, armourTypes: ['light'] },
  cleric: { armourTypes: LIGHT_AND_MEDIUM },
  druid: { armourTypes: ['light', 'shield'] },
  fighter: { armourTypes: LIGHT_AND_MEDIUM, weaponCategories: MARTIAL_WEAPONS },
  monk: {},
  paladin: { armourTypes: LIGHT_AND_MEDIUM, weaponCategories: MARTIAL_WEAPONS },
  ranger: { skills: true, armourTypes: LIGHT_AND_MEDIUM, weaponCategories: MARTIAL_WEAPONS },
  rogue: { skills: true, tools: ['thieves-tools'], armourTypes: ['light'] },
  sorcerer: {},
  warlock: { armourTypes: ['light'] },
  wizard: {},
};

function multiclassTraits(key, skillChoice, toolChoice) {
  const { skills, instrument, tools, ...training } = MULTICLASS[key];
  return {
    tools: tools?.map((tool) => ({ tool })),
    skillChoice: skills ? { choose: 1, from: skillChoice.from } : undefined,
    toolChoice: instrument ? { choose: 1, from: toolChoice.from } : undefined,
    ...training,
  };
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

/** The Sorcerer's Metamagic options. The 2024 SRD does not expose them as
 *  their own endpoint, so they are authored here with their point costs. */
const METAMAGIC_OPTIONS = [
  {
    key: 'careful-spell',
    name: 'Careful Spell',
    cost: 1,
    description:
      "When you cast a spell that forces other creatures to make a saving throw, you can protect some of those creatures from the spell's full force. To do so, spend 1 Sorcery Point and choose a number of those creatures up to your Charisma modifier (minimum of one creature). A chosen creature automatically succeeds on its saving throw against the spell, and it takes no damage if it would normally take half damage on a successful save.",
    resource: 'sorcery-points',
    effect: {
      note: 'Up to your Charisma modifier (min 1) creatures automatically succeed on the save and take no damage.',
    },
  },
  {
    key: 'distant-spell',
    name: 'Distant Spell',
    cost: 1,
    description:
      "When you cast a spell that has a range of 5 feet or greater, you can spend 1 Sorcery Point to double the spell's range. Or when you cast a spell that has a range of Touch, you can spend 1 Sorcery Point to make the spell's range 30 feet.",
    resource: 'sorcery-points',
    effect: { rangeMultiplier: 2, note: 'A Touch spell becomes 30 feet.' },
  },
  {
    key: 'empowered-spell',
    name: 'Empowered Spell',
    cost: 1,
    description:
      "When you roll damage for a spell, you can spend 1 Sorcery Point to reroll a number of the damage dice up to your Charisma modifier (minimum of one), and you must use the new rolls. You can use Empowered Spell even if you've already used a different Metamagic option during the casting of the spell.",
    resource: 'sorcery-points',
    effect: { note: 'Reroll up to your Charisma modifier (min 1) damage dice.' },
  },
  {
    key: 'extended-spell',
    name: 'Extended Spell',
    cost: 1,
    description:
      "When you cast a spell that has a duration of 1 minute or longer, you can spend 1 Sorcery Point to double its duration to a maximum duration of 24 hours. If the spell requires Concentration, you have Advantage on saving throws to maintain Concentration.",
    resource: 'sorcery-points',
    effect: {
      durationMultiplier: 2,
      note: 'Advantage on Concentration saves.',
    },
  },
  {
    key: 'heightened-spell',
    name: 'Heightened Spell',
    cost: 2,
    description:
      'When you cast a spell that forces a creature to make a saving throw, you can spend 2 Sorcery Points to give one target of the spell Disadvantage on its saving throws against the spell.',
    resource: 'sorcery-points',
    effect: {
      saveMode: 'disadvantage',
      note: 'One target has disadvantage on its save.',
    },
  },
  {
    key: 'quickened-spell',
    name: 'Quickened Spell',
    cost: 2,
    description:
      'When you cast a spell that has a casting time of an action, you can spend 2 Sorcery Points to change the casting time to a Bonus Action for this casting.',
    resource: 'sorcery-points',
    effect: { activation: 'bonus_action' },
  },
  {
    key: 'seeking-spell',
    name: 'Seeking Spell',
    cost: 1,
    description:
      "If you make an attack roll for a spell and miss, you can spend 1 Sorcery Point to reroll the d20, and you must use the new roll. You can use Seeking Spell even if you've already used a different Metamagic option during the casting of the spell.",
    resource: 'sorcery-points',
    effect: { note: 'Reroll a missed spell attack.' },
  },
  {
    key: 'subtle-spell',
    name: 'Subtle Spell',
    cost: 1,
    description:
      'When you cast a spell, you can spend 1 Sorcery Point to cast it without any Verbal, Somatic, or Material components, except Material components that are consumed by the spell or that have a cost specified in the spell.',
    resource: 'sorcery-points',
    effect: { components: 'none' },
  },
  {
    key: 'transmuted-spell',
    name: 'Transmuted Spell',
    cost: 1,
    description:
      'When you cast a spell that deals a type of damage from the following list, you can spend 1 Sorcery Point to change that damage type to one of the other listed types: Acid, Cold, Fire, Lightning, Poison, Thunder.',
    resource: 'sorcery-points',
    effect: {
      damageTypes: ['acid', 'cold', 'fire', 'lightning', 'poison', 'thunder'],
    },
  },
  {
    key: 'twinned-spell',
    name: 'Twinned Spell',
    cost: 1,
    description:
      "When you cast a spell, such as Charm Person, that can be cast with a higher-level spell slot to target an additional creature, you can spend 1 Sorcery Point to increase the spell's effective level by 1.",
    resource: 'sorcery-points',
    effect: {
      targets: 2,
      note: 'Increase the effective level by 1 to target one more creature.',
    },
  },
];

function applyClassFeatureChoices(feature, className) {
  const prefix = `${className}-`;
  const key = feature.key.startsWith(prefix)
    ? feature.key.slice(prefix.length)
    : feature.key;
  if (className === 'sorcerer' && key === 'metamagic') {
    feature.choices = [
      {
        key: 'metamagic',
        kind: 'metamagic',
        choose: 2,
        counts: [
          { level: 2, count: 2 },
          { level: 10, count: 4 },
          { level: 17, count: 6 },
        ],
        options: METAMAGIC_OPTIONS.map((option) => ({ metamagic: option.key })),
      },
    ];
  }
  if (className === 'cleric' && key === 'divine-intervention') {
    feature.freeCast = 'long_rest';
    feature.freeCastResource = 'divine-intervention';
    feature.resources = [
      freeCastPool('divine-intervention', 'Divine Intervention', 1, 'long_rest'),
    ];
    feature.choices = [
      {
        key: 'spell',
        kind: 'spell',
        choose: 1,
        pool: 'class_spell',
        maxSpellLevel: 5,
        counts: [{ level: 10, count: 1 }],
      },
    ];
  }
  if (className === 'paladin' && key === 'paladins-smite') {
    feature.freeSpells = [
      {
        spell: 'divine-smite',
        interval: 'long_rest',
        resource: 'divine-smite-free',
      },
    ];
    feature.resources = [
      freeCastPool('divine-smite-free', 'Divine Smite (free)', 1, 'long_rest'),
    ];
  }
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
  if (className === 'warlock' && key === 'mystic-arcanum') {
    feature.freeCast = 'long_rest';
    feature.freeCastResource = 'mystic-arcanum';
    feature.resources = [
      {
        key: 'mystic-arcanum',
        name: 'Mystic Arcanum',
        max: [{ kind: 'constant', amount: 1 }],
        maxByLevel: [
          { level: 11, max: 1 },
          { level: 13, max: 2 },
          { level: 15, max: 3 },
          { level: 17, max: 4 },
        ],
        recovery: [{ event: 'long_rest' }],
      },
    ];
    feature.choices = [
      {
        key: 'arcanum-6',
        kind: 'spell',
        pool: 'class_spell',
        minSpellLevel: 6,
        maxSpellLevel: 6,
        choose: 1,
        counts: [{ level: 11, count: 1 }],
      },
      {
        key: 'arcanum-7',
        kind: 'spell',
        pool: 'class_spell',
        minSpellLevel: 7,
        maxSpellLevel: 7,
        choose: 1,
        counts: [{ level: 13, count: 1 }],
      },
      {
        key: 'arcanum-8',
        kind: 'spell',
        pool: 'class_spell',
        minSpellLevel: 8,
        maxSpellLevel: 8,
        choose: 1,
        counts: [{ level: 15, count: 1 }],
      },
      {
        key: 'arcanum-9',
        kind: 'spell',
        pool: 'class_spell',
        minSpellLevel: 9,
        maxSpellLevel: 9,
        choose: 1,
        counts: [{ level: 17, count: 1 }],
      },
    ];
  }
  if (className === 'wizard' && key === 'spell-mastery') {
    feature.freeCast = 'at_will';
    feature.choices = [
      {
        key: 'mastery-1',
        kind: 'spell',
        pool: 'spellbook',
        minSpellLevel: 1,
        maxSpellLevel: 1,
        choose: 1,
        counts: [{ level: 18, count: 1 }],
      },
      {
        key: 'mastery-2',
        kind: 'spell',
        pool: 'spellbook',
        minSpellLevel: 2,
        maxSpellLevel: 2,
        choose: 1,
        counts: [{ level: 18, count: 1 }],
      },
    ];
  }
  if (className === 'wizard' && key === 'signature-spells') {
    feature.freeCast = 'short_rest';
    feature.freeCastResource = 'signature-spells';
    feature.resources = [
      freeCastPool('signature-spells', 'Signature Spells', 2, 'short_rest'),
    ];
    feature.choices = [
      {
        key: 'signature',
        kind: 'spell',
        pool: 'spellbook',
        minSpellLevel: 3,
        maxSpellLevel: 3,
        choose: 2,
        counts: [{ level: 20, count: 2 }],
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

/** The effects an activation opens, keyed by class and feature the same way as
 *  CLASS_RESOURCES. They are written at the pack's top level, not on the
 *  feature: a timed effect must stay off the sheet until the action starts it. */
const CLASS_EFFECTS = {
  'sorcerer:innate-sorcery': {
    key: 'innate-sorcery',
    name: 'Innate Sorcery',
    baseValue: 0,
    rollModifiers: [
      { scope: 'spell_save_dc', kind: 'flat', amount: 1 },
      { scope: 'spell_attack', kind: 'advantage' },
    ],
  },
  'fighter:action-surge': {
    key: 'action-surge',
    name: 'Action Surge',
    baseValue: 0,
    extraActions: 1,
  },
};

/** The levels where a table value changes, plus its first level. */
function levelBreakpoints(levels, read) {
  const rows = [];
  let previous;
  for (const level of levels) {
    const value = read(level);
    if (value === undefined || value === null) continue;
    if (rows.length > 0 && value === previous) continue;
    rows.push({ level: level.level, value });
    previous = value;
  }
  return rows;
}

/** The unarmed damage die a class substitutes, at the levels where it changes. */
function classMartialDieByLevel(levels) {
  return levelBreakpoints(levels, (level) => level.class_specific?.martial_arts_die).map(
    (row) => ({ level: row.level, dieSides: row.value }),
  );
}

/** Rage's damage is in the class table, not the feature text: +2 at 1, +3 at 9,
 *  +4 at 16. The base row is the level-1 value and the breakpoints carry the
 *  rest. It applies to Strength attacks, so the modifier names STR. */
function rageEffect(levels) {
  return {
    key: 'rage',
    name: 'Rage',
    baseValue: 0,
    rollModifiers: [
      { scope: 'ability_check', ability: 'STR', kind: 'advantage' },
      { scope: 'save', ability: 'STR', kind: 'advantage' },
      {
        scope: 'weapon_damage',
        ability: 'STR',
        kind: 'flat',
        amount: 0,
        byLevel: levelBreakpoints(
          levels,
          (level) => level.class_specific?.rage_damage_bonus,
        ).map((row) => ({ level: row.level, amount: row.value })),
      },
    ],
    damageModifiers: [
      { damageType: 'bludgeoning', relation: 'resistant' },
      { damageType: 'piercing', relation: 'resistant' },
      { damageType: 'slashing', relation: 'resistant' },
    ],
  };
}

/** Unarmored Movement is +10 at 2 up to +30 at 18, read from the class table. */
function unarmoredMovementEffect(levels) {
  const byLevel = levelBreakpoints(
    levels,
    (level) => level.class_specific?.unarmored_movement_bonus,
  )
    .filter((row) => row.value > 0)
    .map((row) => ({ level: row.level, speedDelta: row.value }));
  if (byLevel.length === 0) return undefined;
  return {
    key: 'monk-unarmored-movement',
    name: 'Unarmored Movement',
    baseValue: 0,
    speeds: [{ kind: 'walk', speedDelta: 0, byLevel }],
  };
}

/** The buttons that open a timed window. The cost spends the resource the same
 *  feature declares, so a feature is one row that costs its pool and opens its
 *  window. */
const CLASS_ACTIONS = {
  'barbarian:rage': [
    {
      key: 'rage',
      name: 'Rage',
      activation: 'bonus_action',
      costs: [{ kind: 'resource', resource: 'rage', amount: 1 }],
      steps: [
        {
          kind: 'apply_effect',
          name: 'Rage',
          effect: 'rage',
          duration: { kind: 'minutes', amount: 1, expiresOn: 'turn_end' },
        },
      ],
    },
  ],
  'sorcerer:innate-sorcery': [
    {
      key: 'innate-sorcery',
      name: 'Innate Sorcery',
      activation: 'bonus_action',
      costs: [{ kind: 'resource', resource: 'innate-sorcery', amount: 1 }],
      steps: [
        {
          kind: 'apply_effect',
          name: 'Innate Sorcery',
          effect: 'innate-sorcery',
          duration: { kind: 'minutes', amount: 1, expiresOn: 'turn_end' },
        },
      ],
    },
  ],
  'fighter:second-wind': [
    {
      key: 'second-wind',
      name: 'Second Wind',
      activation: 'bonus_action',
      costs: [{ kind: 'resource', resource: 'second-wind', amount: 1 }],
      steps: [
        {
          kind: 'heal',
          dice: '1d10',
          bonus: { kind: 'class_level', class: 'fighter' },
        },
      ],
    },
  ],
  // Action Surge is a free activation that opens a turn-long window: the extra
  // action is an effect, so it leaves the sheet when the turn ends.
  'fighter:action-surge': [
    {
      key: 'action-surge',
      name: 'Action Surge',
      activation: 'free',
      costs: [{ kind: 'resource', resource: 'action-surge', amount: 1 }],
      steps: [
        {
          kind: 'apply_effect',
          name: 'Action Surge',
          effect: 'action-surge',
          duration: { kind: 'rounds', amount: 1, expiresOn: 'turn_end' },
        },
      ],
    },
  ],
  'wizard:arcane-recovery': [
    {
      key: 'arcane-recovery',
      name: 'Arcane Recovery',
      activation: 'manual',
      trigger: 'short_rest',
      oncePer: 'long_rest',
      slotRestore: {
        pool: 'spellcasting',
        budgetKind: 'half_level',
        class: 'wizard',
        rounding: 'up',
        maxSlotLevel: 5,
      },
    },
  ],
  'sorcerer:sorcerous-restoration': [
    {
      key: 'sorcerous-restoration',
      name: 'Sorcerous Restoration',
      activation: 'manual',
      trigger: 'short_rest',
      oncePer: 'long_rest',
      steps: [
        {
          kind: 'regain',
          resource: 'sorcery-points',
          amountKind: 'half_level',
          amountClass: 'sorcerer',
        },
      ],
    },
  ],
  // The reactions that reduce or reroll. Their rule hangs off the action, so
  // the Actions table shows one button and the sheet logs what it produced.
  'rogue:uncanny-dodge': [
    {
      key: 'uncanny-dodge',
      name: 'Uncanny Dodge',
      activation: 'reaction',
      mitigation: { trigger: 'hit', operation: 'half' },
    },
  ],
  'monk:deflect-attacks': [
    {
      key: 'deflect-attacks',
      name: 'Deflect Attacks',
      activation: 'reaction',
      mitigation: {
        trigger: 'hit',
        operation: 'reduce',
        dice: '1d10',
        ability: 'DEX',
        class: 'monk',
      },
    },
  ],
  'monk:slow-fall': [
    {
      key: 'slow-fall',
      name: 'Slow Fall',
      activation: 'reaction',
      mitigation: {
        trigger: 'fall',
        operation: 'reduce',
        class: 'monk',
        multiplier: 5,
      },
    },
  ],
  'fighter:indomitable': [
    {
      key: 'indomitable',
      name: 'Indomitable',
      activation: 'reaction',
      oncePer: 'long_rest',
      reroll: { trigger: 'save_failed', bonusKind: 'class_level', class: 'fighter' },
    },
  ],
  'monk:disciplined-survivor': [
    {
      key: 'disciplined-survivor',
      name: 'Disciplined Survivor',
      activation: 'reaction',
      costs: [{ kind: 'resource', resource: 'focus-points', amount: 1 }],
      reroll: { trigger: 'save_failed', bonusKind: 'constant', amount: 0 },
    },
  ],
};

/** Unarmored Defense is a class feature, not an activation: the effect hangs on
 *  the feature and applies whenever it is owned. The Monk also forbids a
 *  shield; the Barbarian does not. */
const CLASS_FEATURE_EFFECTS = {
  'barbarian:unarmored-defense': [
    {
      key: 'barbarian-unarmored-defense',
      name: 'Unarmored Defense',
      baseValue: 0,
      armourClass: { kind: 'formula', base: 10, abilities: ['DEX', 'CON'] },
    },
  ],
  'monk:unarmored-defense': [
    {
      key: 'monk-unarmored-defense',
      name: 'Unarmored Defense',
      baseValue: 0,
      armourClass: {
        kind: 'formula',
        base: 10,
        abilities: ['DEX', 'WIS'],
        requiresNoShield: true,
      },
    },
  ],
  'rogue:slippery-mind': [
    {
      key: 'slippery-mind',
      name: 'Slippery Mind',
      baseValue: 0,
      saveProficiencies: ['WIS', 'CHA'],
    },
  ],
  'monk:disciplined-survivor': [
    {
      key: 'disciplined-survivor',
      name: 'Disciplined Survivor',
      baseValue: 0,
      saveProficiencies: ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'],
    },
  ],
  'rogue:cunning-action': [
    {
      key: 'cunning-action',
      name: 'Cunning Action',
      baseValue: 0,
      actionOverrides: [
        { action: 'dash', activation: 'bonus_action' },
        { action: 'disengage', activation: 'bonus_action' },
        { action: 'hide', activation: 'bonus_action' },
      ],
    },
  ],
  // The SRD nests Patient Defense and Step of the Wind inside Monk's Focus,
  // which grants all three options at level 2; their basic modes cost no Focus.
  'monk:monks-focus': [
    {
      key: 'monks-focus-actions',
      name: 'Monk’s Focus',
      baseValue: 0,
      actionOverrides: [
        { action: 'dash', activation: 'bonus_action' },
        { action: 'disengage', activation: 'bonus_action' },
        { action: 'dodge', activation: 'bonus_action' },
      ],
    },
  ],
  'ranger:roving': [
    {
      key: 'roving',
      name: 'Roving',
      baseValue: 0,
      speeds: [
        { kind: 'climb', speedDelta: 0 },
        { kind: 'swim', speedDelta: 0 },
      ],
    },
  ],
  'ranger:feral-senses': [
    {
      key: 'feral-senses',
      name: 'Feral Senses',
      baseValue: 0,
      senses: [{ kind: 'blindsight', rangeFeet: 30 }],
    },
  ],
  'paladin:aura-of-courage': [
    {
      key: 'aura-of-courage',
      name: 'Aura of Courage',
      baseValue: 0,
      conditionModifiers: [{ condition: 'frightened', relation: 'immune' }],
    },
  ],
};

/** The same shape for a subclass feature. Thief's Fast Hands moves Utilize to
 *  a Bonus Action; the key is the subclass index, not the class. */
const SUBCLASS_FEATURE_EFFECTS = {
  'thief:fast-hands': [
    {
      key: 'fast-hands',
      name: 'Fast Hands',
      baseValue: 0,
      actionOverrides: [{ action: 'utilize', activation: 'bonus_action' }],
    },
  ],
  'draconic-sorcery:dragon-wings': [
    {
      key: 'dragon-wings',
      name: 'Dragon Wings',
      baseValue: 0,
      speeds: [{ kind: 'fly', speedDelta: 0 }],
    },
  ],
};

/** Healing by slot level, none of which the published data carries. */
const SPELL_HEAL = {
  'cure-wounds': {
    1: '2d8 + MOD', 2: '4d8 + MOD', 3: '6d8 + MOD', 4: '8d8 + MOD',
    5: '10d8 + MOD', 6: '12d8 + MOD', 7: '14d8 + MOD', 8: '16d8 + MOD',
    9: '18d8 + MOD',
  },
  'healing-word': {
    1: '2d4 + MOD', 2: '4d4 + MOD', 3: '6d4 + MOD', 4: '8d4 + MOD',
    5: '10d4 + MOD', 6: '12d4 + MOD', 7: '14d4 + MOD', 8: '16d4 + MOD',
    9: '18d4 + MOD',
  },
  'mass-cure-wounds': {
    5: '5d8 + MOD', 6: '6d8 + MOD', 7: '7d8 + MOD', 8: '8d8 + MOD',
    9: '9d8 + MOD',
  },
  'mass-healing-word': {
    3: '2d4 + MOD', 4: '3d4 + MOD', 5: '4d4 + MOD', 6: '5d4 + MOD',
    7: '6d4 + MOD', 8: '7d4 + MOD', 9: '8d4 + MOD',
  },
  'prayer-of-healing': {
    2: '2d8', 3: '3d8', 4: '4d8', 5: '5d8',
    6: '6d8', 7: '7d8', 8: '8d8', 9: '9d8',
  },
  regenerate: { 7: '4d8 + 15' },
  heal: { 6: '70', 7: '80', 8: '90', 9: '100' },
  'mass-heal': { 9: '700' },
  'false-life': {
    1: '2d4 + 4 TEMP', 2: '2d4 + 9 TEMP', 3: '2d4 + 14 TEMP',
    4: '2d4 + 19 TEMP', 5: '2d4 + 24 TEMP', 6: '2d4 + 29 TEMP',
    7: '2d4 + 34 TEMP', 8: '2d4 + 39 TEMP', 9: '2d4 + 44 TEMP',
  },
  'conjure-celestial': { 7: '4d12 + MOD', 8: '5d12 + MOD', 9: '6d12 + MOD' },
  'vampiric-touch': { 3: 'HALF' },
};

/** Spells whose published damage is missing, stops at the base slot or
 *  disagrees with the 2024 text. A list is a spell with more than one damage;
 *  a separate one is rolled by hand, apart from the cast. */
const SPELL_DAMAGE = {
  'arcane-hand': {
    damage_type: { index: 'force' },
    damage_at_slot_level: {
      5: '5d8', 6: '7d8', 7: '9d8', 8: '11d8',
      9: '13d8',
    },
  },
  'arcane-sword': {
    damage_type: { index: 'force' },
    damage_at_slot_level: { 7: '4d12 + MOD' },
  },
  'chromatic-orb': {
    damage_type: { index: 'acid' },
    damage_at_slot_level: {
      1: '3d8', 2: '4d8', 3: '5d8', 4: '6d8',
      5: '7d8', 6: '8d8', 7: '9d8', 8: '10d8',
      9: '11d8',
    },
  },
  disintegrate: {
    damage_type: { index: 'force' },
    damage_at_slot_level: {
      6: '10d6 + 40', 7: '13d6 + 40', 8: '16d6 + 40', 9: '19d6 + 40',
    },
  },
  'dragons-breath': {
    damage_type: { index: 'acid' },
    damage_at_slot_level: {
      2: '3d6', 3: '4d6', 4: '5d6', 5: '6d6',
      6: '7d6', 7: '8d6', 8: '9d6', 9: '10d6',
    },
  },
  'flame-blade': {
    damage_type: { index: 'fire' },
    damage_at_slot_level: {
      2: '3d6 + MOD', 3: '4d6 + MOD', 4: '5d6 + MOD', 5: '6d6 + MOD',
      6: '7d6 + MOD', 7: '8d6 + MOD', 8: '9d6 + MOD', 9: '10d6 + MOD',
    },
  },
  'glyph-of-warding': {
    damage_type: { index: 'acid' },
    damage_at_slot_level: {
      3: '5d8', 4: '6d8', 5: '7d8', 6: '8d8',
      7: '9d8', 8: '10d8', 9: '11d8',
    },
  },
  'ice-knife': [
    {
      damage_type: { index: 'piercing' },
      damage_at_slot_level: {
        1: '1d10', 2: '1d10', 3: '1d10', 4: '1d10',
        5: '1d10', 6: '1d10', 7: '1d10', 8: '1d10',
        9: '1d10',
      },
    },
    {
      damage_type: { index: 'cold' },
      damage_at_slot_level: {
        1: '2d6', 2: '3d6', 3: '4d6', 4: '5d6',
        5: '6d6', 6: '7d6', 7: '8d6', 8: '9d6',
        9: '10d6',
      },
    },
  ],
  'spiritual-weapon': {
    damage_type: { index: 'force' },
    damage_at_slot_level: {
      2: '1d8 + MOD', 3: '2d8 + MOD', 4: '3d8 + MOD', 5: '4d8 + MOD',
      6: '5d8 + MOD', 7: '6d8 + MOD', 8: '7d8 + MOD', 9: '8d8 + MOD',
    },
  },
  'wall-of-ice': [
    {
      damage_type: { index: 'cold' },
      damage_at_slot_level: { 6: '10d6', 7: '12d6', 8: '14d6', 9: '16d6' },
    },
    {
      damage_type: { index: 'cold' },
      separate: true,
      save: 'CON',
      damage_at_slot_level: { 6: '5d6', 7: '6d6', 8: '7d6', 9: '8d6' },
    },
  ],
  'wall-of-thorns': [
    {
      damage_type: { index: 'piercing' },
      damage_at_slot_level: { 6: '7d8', 7: '8d8', 8: '9d8', 9: '10d8' },
    },
    {
      damage_type: { index: 'slashing' },
      separate: true,
      save: 'DEX',
      damage_at_slot_level: { 6: '7d8', 7: '8d8', 8: '9d8', 9: '10d8' },
    },
  ],
};

/** Spell effects that change the sheet while the cast is live. They hang on
 *  the spell, and the derived cast button starts them, so nothing applies
 *  until the slot is spent. */
const SPELL_EFFECTS = {
  shield: [
    {
      key: 'shield-ac',
      name: 'Shield',
      baseValue: 0,
      armourClass: { kind: 'bonus', base: 5 },
    },
  ],
  'mage-armor': [
    {
      key: 'mage-armor-ac',
      name: 'Mage Armor',
      baseValue: 0,
      armourClass: { kind: 'formula', base: 13, abilities: ['DEX'] },
    },
  ],
  // "the target's Speed is doubled, it gains a +2 bonus to Armor Class, it has
  // Advantage on Dexterity saving throws"
  haste: [
    {
      key: 'haste-effect',
      name: 'Haste',
      baseValue: 0,
      armourClass: { kind: 'bonus', base: 2 },
      speeds: [{ kind: 'walk', speedDelta: 0, multiplier: 2 }],
      rollModifiers: [{ scope: 'save', ability: 'DEX', kind: 'advantage' }],
    },
  ],
  // "a Fly Speed of 10 feet" and "Advantage on Strength, Dexterity, and
  // Constitution saving throws"
  'gaseous-form': [
    {
      key: 'gaseous-form-effect',
      name: 'Gaseous Form',
      baseValue: 0,
      speeds: [{ kind: 'fly', speedDelta: 0, fixed: 10 }],
      rollModifiers: [
        { scope: 'save', ability: 'STR', kind: 'advantage' },
        { scope: 'save', ability: 'DEX', kind: 'advantage' },
        { scope: 'save', ability: 'CON', kind: 'advantage' },
      ],
    },
  ],
  // "Advantage on Wisdom saving throws and Death Saving Throws"
  'beacon-of-hope': [
    {
      key: 'beacon-of-hope-effect',
      name: 'Beacon of Hope',
      baseValue: 0,
      rollModifiers: [
        { scope: 'save', ability: 'WIS', kind: 'advantage' },
        { scope: 'death_save', kind: 'advantage' },
      ],
    },
  ],
  // "a +2 bonus to AC"
  'shield-of-faith': [
    {
      key: 'shield-of-faith-effect',
      name: 'Shield of Faith',
      baseValue: 0,
      armourClass: { kind: 'bonus', base: 2 },
    },
  ],
  // "a +1 bonus to AC and saving throws"
  'warding-bond': [
    {
      key: 'warding-bond-effect',
      name: 'Warding Bond',
      baseValue: 0,
      armourClass: { kind: 'bonus', base: 1 },
      rollModifiers: [{ scope: 'save', kind: 'flat', amount: 1 }],
    },
  ],
  // "an Armor Class of 17 if its AC is lower than that"
  barkskin: [
    {
      key: 'barkskin-effect',
      name: 'Barkskin',
      baseValue: 0,
      armourClass: { kind: 'minimum', base: 17 },
    },
  ],
  // "The target's Speed increases by 10 feet"
  longstrider: [
    {
      key: 'longstrider-effect',
      name: 'Longstrider',
      baseValue: 0,
      speeds: [{ kind: 'walk', speedDelta: 10 }],
    },
  ],
  // "a Fly Speed of 60 feet"
  fly: [
    {
      key: 'fly-effect',
      name: 'Fly',
      baseValue: 0,
      speeds: [{ kind: 'fly', speedDelta: 0, fixed: 60 }],
    },
  ],
  // "a Climb Speed equal to its Speed"
  'spider-climb': [
    {
      key: 'spider-climb-effect',
      name: 'Spider Climb',
      baseValue: 0,
      speeds: [{ kind: 'climb', speedDelta: 0 }],
    },
  ],
  // "a Swim Speed equal to its Speed"
  'freedom-of-movement': [
    {
      key: 'freedom-of-movement-effect',
      name: 'Freedom of Movement',
      baseValue: 0,
      speeds: [{ kind: 'swim', speedDelta: 0 }],
    },
  ],
};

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
  'sorcerer:innate-sorcery': {
    // "You can use this feature twice, and you regain all expended uses of it
    // when you finish a Long Rest."
    key: 'innate-sorcery',
    name: 'Innate Sorcery',
    max: [],
    maxByLevel: [{ level: 1, max: 2 }],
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

function featureKey(feature, className) {
  const prefix = `${className}-`;
  return feature.key.startsWith(prefix) ? feature.key.slice(prefix.length) : feature.key;
}

function applyFeatureResources(feature, className) {
  const resource = CLASS_RESOURCES[`${className}:${featureKey(feature, className)}`];
  if (resource !== undefined) feature.resources = [resource];
}

function applyFeatureActions(feature, className) {
  const actions = CLASS_ACTIONS[`${className}:${featureKey(feature, className)}`];
  if (actions !== undefined) feature.actions = actions;
}

function applyFeatureEffects(feature, className, levels) {
  const effects = CLASS_FEATURE_EFFECTS[`${className}:${featureKey(feature, className)}`];
  if (effects !== undefined) feature.effects = effects;
  if (className === 'monk' && featureKey(feature, className) === 'unarmored-movement') {
    const movement = unarmoredMovementEffect(levels);
    if (movement !== undefined) feature.effects = [movement];
  }
}

function applySubclassFeatureEffects(feature, subclassKey) {
  const effects =
    SUBCLASS_FEATURE_EFFECTS[`${subclassKey}:${featureKey(feature, subclassKey)}`];
  if (effects !== undefined) feature.effects = effects;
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

/** The one-use pool behind a once-per-rest free cast. */
function freeCastPool(key, name, max, interval) {
  return {
    key,
    name,
    max: [{ kind: 'constant', amount: max }],
    recovery: [{ event: interval }],
  };
}

/** The 2024 Bard's Magical Secrets widens the prepared list from level 10 to
 *  the Cleric, Druid and Wizard lists. The Bard's own list is already there. */
function classPreparedPool(className) {
  if (className === 'bard') {
    return [{ level: 10, classes: ['cleric', 'druid', 'wizard'] }];
  }
  return undefined;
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
      applyFeatureActions(entry, row.index);
      applyFeatureEffects(entry, row.index, levels);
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
        features: features.map((feature) => {
          const entry = {
            key: `${sub.index}-${slug(feature.name)}`,
            name: feature.name,
            description: feature.description,
            level: feature.level,
          };
          applySubclassFeatureEffects(entry, sub.index);
          return entry;
        }),
      };
    });

    return {
      key: row.index,
      name: row.name,
      hitDie: row.hit_die,
      spellcastingAbility: ability === null ? null : abilityCode(ability),
      castingProgression: castingProgression(row.index, ability),
      slotRecovery: slotRecovery(row.index, ability),
      preparedChange: PREPARED_CHANGE[row.index],
      grants: classFeatureGrants(levels),
      cantripCounts: progress.cantripCounts,
      preparedCounts: progress.preparedCounts,
      attackCounts: attackCounts(levels),
      martialDieByLevel:
        classMartialDieByLevel(levels).length > 0
          ? classMartialDieByLevel(levels)
          : undefined,
      preparedPool: classPreparedPool(row.index),
      spellSlots: progress.spellSlots,
      savingThrows: row.saving_throws.map((saving) => abilityCode(saving.name)),
      skills: [...fixedSkills].map((skill) => ({ skill })),
      tools: [...fixedTools].map((tool) => ({ tool })),
      skillChoice,
      toolChoice,
      armourTypes: [...armourTypes],
      weaponCategories: [...weaponCategories],
      multiclassPrereqs: multiclassPrereqs(row),
      multiclass: multiclassTraits(row.index, skillChoice, toolChoice),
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
    effects: [...Object.values(CLASS_EFFECTS), rageEffect(await api('/classes/barbarian/levels'))],
    invocations: WARLOCK_INVOCATIONS,
    metamagics: METAMAGIC_OPTIONS,
    items: equipment.items,
  };

  const output = [
    '// AUTO-GENERATED by tools/generate-srd-pack.mjs. Do not edit by hand.',
    '// Source: System Reference Document 5.2.1 (CC-BY-4.0), read from',
    '// https://www.dnd5eapi.co/api/2024.',
    '',
    `export const SRD_PACK_JSON: string = ${JSON.stringify(JSON.stringify(applySrdAutomation(pack, 'en')))};`,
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
