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

  for (const row of rows) {
    const categories = new Set((row.equipment_categories ?? []).map((entry) => entry.index));
    const category = [...WEAPON_CATEGORIES.entries()].find(([key]) => categories.has(key));
    categoryByItem.set(row.index, category?.[1] ?? null);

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
      costCp: gpToCp(row.cost),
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
        thrownRange: properties.includes('thrown') ? row.range?.normal : undefined,
        ammunition: row.ammunition?.index,
        properties,
      };
      item.weapon = weapon;
      if (weapon.masteryProperty === undefined) delete weapon.masteryProperty;
      if (weapon.versatileDice === undefined) delete weapon.versatileDice;
      if (weapon.thrownRange === undefined) delete weapon.thrownRange;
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

  return { tools, items, categoryByItem };
}

async function buildFeats() {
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
      result.featurePrereqs = [{ choose: 1, from: [prerequisite.feature_named] }];
    } else if (Array.isArray(prerequisite.features)) {
      result.featurePrereqs = [
        { choose: 1, from: prerequisite.features.map((entry) => entry.index ?? entry) },
      ];
    }
    if (row.repeatable === true || prerequisite.repeatable === true) {
      result.repeatable = true;
    }
    return result;
  });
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
    if (row.damage?.damage_type) {
      result.damageTypes = [
        {
          damageType: row.damage.damage_type.index,
          selection: 'fixed',
          delivery: 'cast',
        },
      ];
    }
    return result;
  });
}

function traitFeature(key, trait, level) {
  const feature = {
    key,
    name: trait.name,
    description: trait.description,
    level,
  };
  if (trait.spells?.length) {
    feature.grantedSpells = trait.spells.map((entry) => ({
      spell: entry.spell.index,
      grantLevel: level,
      replaceable: false,
    }));
  }
  applyTraitChoices(feature, trait.index);
  return feature;
}

/** The 2024 traits whose choice is data, not prose. Matching on the trait's
 *  own index keeps the mapping visible and stops a rewrite of the description
 *  from silently changing the mechanics. */
function applyTraitChoices(feature, index) {
  if (index === 'skillful') {
    feature.choices = [{ key: 'skill', kind: 'skill', choose: 1 }];
  }
  if (index === 'versatile') {
    feature.choices = [{ key: 'origin-feat', kind: 'origin_feat', choose: 1 }];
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

async function buildSpecies() {
  const rows = await mapLimit(await list('/species'), 6, async (species) => {
    const row = await detail(species);
    const subspecies = await mapLimit(row.subspecies ?? [], 6, (variant) => detail(variant));

    const speciesTraits = await mapLimit(row.traits ?? [], 6, (trait) => detail(trait));
    const features = speciesTraits.map((trait) =>
      traitFeature(`${row.index}-${trait.index}`, trait, null),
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
          traitFeature(`${variant.index}-${trait.index}`, trait, level),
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
    );
    if (packages.length > 0) result.startingEquipment = packages;
    return result;
  });
}

/** The API's package shape differs by collection, so this accepts the item
 *  reference wherever it appears and keeps only what the format can store. */
function startingEquipmentFrom(prefix, options) {
  const packages = [];
  for (const [index, option] of (options ?? []).entries()) {
    const entries = [];
    for (const item of option.from?.options ?? option.items ?? []) {
      const reference = item.item ?? item;
      if (!reference?.index) continue;
      entries.push({ item: reference.index, quantity: item.count ?? 1 });
    }
    if (Array.isArray(option.money)) {
      for (const money of option.money) entries.push({ moneyCp: gpToCp(money) });
    } else if (option.money) {
      entries.push({ moneyCp: gpToCp(option.money) });
    }
    packages.push({
      key: `${prefix}-${index + 1}`,
      name: option.desc ?? option.name ?? `Package ${index + 1}`,
      entries,
    });
  }
  return packages;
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

function classProgress(levels) {
  const cantripCounts = [];
  const spellSlots = [];
  for (const level of levels) {
    const casting = level.spellcasting;
    if (casting === undefined) continue;
    if (casting.cantrips_known > 0) {
      cantripCounts.push({ level: level.level, cantrips: casting.cantrips_known });
    }
    for (let slotLevel = 1; slotLevel <= 9; slotLevel++) {
      const count = casting[`spell_slots_level_${slotLevel}`] ?? 0;
      if (count > 0) {
        spellSlots.push({ level: level.level, slotLevel, slotCount: count });
      }
    }
  }
  return { cantripCounts, spellSlots };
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
  if (className === 'rogue' && feature.key === 'expertise') {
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
  if (className === 'rogue' && feature.key === 'thieves-cant') {
    feature.choices = [{ key: 'language', kind: 'language', choose: 1 }];
  }
  if (className === 'wizard' && feature.key === 'spellcasting') {
    const counts = [];
    for (let level = 1; level <= 20; level++) {
      counts.push({ level, count: 6 + 2 * (level - 1) });
    }
    feature.choices = [
      { key: 'spellbook', kind: 'spellbook', choose: 6, counts },
    ];
  }
  if (className === 'cleric' && feature.key === 'divine-order') {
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
  if (className === 'druid' && feature.key === 'primal-order') {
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
  const feats = await buildFeats();
  const spells = await buildSpells();
  const species = await buildSpecies();
  const backgrounds = await buildBackgrounds(proficiencies, equipment);
  const classes = await buildClasses(equipment, proficiencies);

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
