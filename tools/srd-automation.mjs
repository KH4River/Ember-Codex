// Mechanical automation for the shipped SRD pack: the API text alone leaves
// formulas, resistances and actions in prose. Applied by both generators and
// by a one-off patch of the committed JSON. Every string it writes is chosen
// by locale, because the same mechanics ship in an English and a Spanish pack.

import { applySrdRules } from './srd-rules.mjs';
import { applySrdSheetRules } from './srd-sheet-rules.mjs';
import { addFeatureUses, addSpeciesUses } from './srd-uses.mjs';

const SPEED = (speedDelta, byLevel) => ({ speedDelta, ...(byLevel ? { byLevel } : {}) });

const METRES_TO_FEET = new Map([
  [3, 10], [6, 20], [9, 30], [12, 40], [15, 50],
  [18, 60], [24, 80], [30, 100], [36, 120], [45, 150], [60, 200],
]);

const DAMAGE = new Map([
  ['ácido', 'acid'], ['acid', 'acid'],
  ['contundente', 'bludgeoning'], ['bludgeoning', 'bludgeoning'],
  ['cortante', 'slashing'], ['slashing', 'slashing'],
  ['frío', 'cold'], ['cold', 'cold'],
  ['fuego', 'fire'], ['fire', 'fire'],
  ['fuerza', 'force'], ['force', 'force'],
  ['relámpago', 'lightning'], ['lightning', 'lightning'],
  ['necrótico', 'necrotic'], ['necrotic', 'necrotic'],
  ['perforante', 'piercing'], ['piercing', 'piercing'],
  ['veneno', 'poison'], ['poison', 'poison'],
  ['psíquico', 'psychic'], ['psychic', 'psychic'],
  ['radiante', 'radiant'], ['radiant', 'radiant'],
  ['trueno', 'thunder'], ['thunder', 'thunder'],
]);

const ABILITIES = new Map([
  ['fuerza', 'STR'], ['strength', 'STR'],
  ['destreza', 'DEX'], ['dexterity', 'DEX'],
  ['constitución', 'CON'], ['constitution', 'CON'],
  ['inteligencia', 'INT'], ['intelligence', 'INT'],
  ['sabiduría', 'WIS'], ['wisdom', 'WIS'],
  ['carisma', 'CHA'], ['charisma', 'CHA'],
]);

export const STRINGS = {
  en: {
    unarmoredDefense: 'Unarmored Defense',
    draconicResilience: 'Draconic Resilience',
    wildCompanionShape: 'Wild Companion (Wild Shape)',
    wildCompanionSlot: 'Wild Companion (spell slot)',
    wildCompanionNote: 'Cast Find Familiar without Material components; the familiar is Fey and disappears when you finish a Long Rest.',
    jackOfAllTrades: 'Jack of All Trades',
    fastMovement: 'Fast Movement',
    unarmoredMovement: 'Unarmored Movement',
    cunningAction: 'Cunning Action',
    fastHands: 'Fast Hands',
    improvedCritical: 'Improved Critical',
    superiorCritical: 'Superior Critical',
    rage: 'Rage',
    actionSurge: 'Action Surge',
    indomitable: 'Indomitable',
    deflectAttacks: 'Deflect Attacks',
    slowFall: 'Slow Fall',
    uncannyDodge: 'Uncanny Dodge',
    dangerSense: 'Danger Sense',
    feralInstinct: 'Feral Instinct',
    remarkableAthlete: 'Remarkable Athlete',
    auraOfProtection: 'Aura of Protection',
    preciseHunter: 'Precise Hunter',
    roving: 'Roving',
    darkvision: 'Darkvision',
    triggerIncapacitated: 'Unless you have the Incapacitated condition',
    triggerAura: 'You and allies inside the 10-foot aura',
    triggerMark: "Against the creature marked by your Hunter's Mark",
    triggerStrength: 'Strength-based attacks only',
    flurry: ['Flurry of Blows', 'Spend 1 Focus Point to make two Unarmed Strikes as a Bonus Action.'],
    patient: ['Patient Defense', 'Take the Disengage action as a Bonus Action; spend 1 Focus Point to also take Dodge.'],
    step: ['Step of the Wind', 'Take the Dash action as a Bonus Action; spend 1 Focus Point to also Disengage and double your jump distance.'],
    metamagics: {
      'careful-spell': ['Careful Spell', 'Protect up to your Charisma modifier creatures: they succeed on the save and take no damage on a success.'],
      'distant-spell': ['Distant Spell', 'A range of Touch becomes 30 feet.'],
      'empowered-spell': ['Empowered Spell', 'Reroll up to your Charisma modifier damage dice.'],
      'extended-spell': ['Extended Spell', 'Up to 24 hours; Advantage on the save to maintain Concentration.'],
      'heightened-spell': ['Heightened Spell', 'One target has Disadvantage on its save against the spell.'],
      'quickened-spell': ['Quickened Spell', 'Change the casting time from an action to a Bonus Action.'],
      'seeking-spell': ['Seeking Spell', 'Reroll a missed spell attack.'],
      'subtle-spell': ['Subtle Spell', 'Cast without Verbal, Somatic or Material components.'],
      'transmuted-spell': ['Transmuted Spell', 'Change the damage type to acid, cold, fire, lightning, poison or thunder.'],
      'twinned-spell': ['Twinned Spell', 'Increase the effective level by 1 to affect one more creature.'],
    },
  },
  es: {
    unarmoredDefense: 'Defensa sin armadura',
    draconicResilience: 'Resistencia dracónica',
    wildCompanionShape: 'Compañero salvaje (Forma salvaje)',
    wildCompanionSlot: 'Compañero salvaje (espacio de conjuro)',
    wildCompanionNote: 'Lanza Encontrar familiar sin componentes materiales; el familiar es feérico y desaparece al terminar un descanso largo.',
    jackOfAllTrades: 'Aprendiz aventajado',
    fastMovement: 'Movimiento rápido',
    unarmoredMovement: 'Movimiento sin armadura',
    cunningAction: 'Acción astuta',
    fastHands: 'Manos rápidas',
    improvedCritical: 'Crítico mejorado',
    superiorCritical: 'Crítico superior',
    rage: 'Furia',
    actionSurge: 'Acción súbita',
    indomitable: 'Indómito',
    deflectAttacks: 'Desviar ataques',
    slowFall: 'Caída lenta',
    uncannyDodge: 'Esquiva asombrosa',
    dangerSense: 'Sentido del peligro',
    feralInstinct: 'Instinto salvaje',
    remarkableAthlete: 'Atleta notable',
    auraOfProtection: 'Aura de protección',
    preciseHunter: 'Cazador preciso',
    roving: 'Vagabundo',
    darkvision: 'Visión en la oscuridad',
    triggerIncapacitated: 'Salvo que tengas el estado de incapacitado',
    triggerAura: 'Tú y tus aliados dentro del aura de 3 m',
    triggerMark: 'Contra la criatura marcada por tu Marca del cazador',
    triggerStrength: 'Solo ataques basados en Fuerza',
    flurry: ['Ráfaga de golpes', 'Gasta 1 punto de concentración para hacer dos golpes sin arma como acción adicional.'],
    patient: ['Defensa paciente', 'Como acción adicional te retiras; si gastas 1 punto, también esquivas.'],
    step: ['Paso del viento', 'Como acción adicional corres; si gastas 1 punto, también te retiras y duplicas tu salto.'],
    metamagics: {
      'careful-spell': ['Conjuro cuidadoso', 'Protege hasta tu modificador de Carisma criaturas: superan la salvación y no reciben daño si se reduce a la mitad.'],
      'distant-spell': ['Conjuro distante', 'Un alcance de toque pasa a 9 m.'],
      'empowered-spell': ['Conjuro potenciado', 'Vuelve a tirar hasta tu modificador de Carisma dados de daño.'],
      'extended-spell': ['Conjuro extendido', 'Hasta 24 horas; ventaja en la salvación para mantener la concentración.'],
      'heightened-spell': ['Conjuro intensificado', 'Un objetivo tiene desventaja en su salvación contra el conjuro.'],
      'quickened-spell': ['Conjuro acelerado', 'Cambia el tiempo de lanzamiento de acción a acción adicional.'],
      'seeking-spell': ['Conjuro certero', 'Vuelve a tirar un ataque de conjuro fallido.'],
      'subtle-spell': ['Conjuro sutil', 'Lanza sin componentes verbales, somáticos ni materiales.'],
      'transmuted-spell': ['Conjuro transmutado', 'Cambia el tipo de daño a ácido, frío, fuego, relámpago, veneno o trueno.'],
      'twinned-spell': ['Conjuro gemelo', 'Aumenta en 1 el nivel efectivo para afectar a una criatura más.'],
    },
  },
};

/** Spells whose damage type the caster picks when casting. */
const CHOICE_DAMAGE = {
  'chromatic-orb': {
    dice: '3d8', delivery: 'cast',
    types: ['acid', 'cold', 'fire', 'lightning', 'poison', 'thunder'],
  },
  'dragons-breath': {
    dice: '3d6', delivery: 'aura',
    types: ['acid', 'cold', 'fire', 'lightning', 'poison'],
  },
  'glyph-of-warding': {
    dice: '5d8', delivery: 'cast',
    types: ['acid', 'cold', 'fire', 'lightning', 'thunder'],
  },
};

/** Spells that summon something: the dice in their text belong to its attacks,
 *  not to the cast. */
const NO_OWN_DAMAGE = new Set(['giant-insect']);

function visit(features, onFeature) {
  for (const feature of features ?? []) {
    onFeature(feature);
    visit(feature.options, onFeature);
  }
}

// The class tables the API leaves out. Paladin, Ranger and Rogue master two
// kinds of weapon from level 1 and the API's level table carries no count.
const TWO_MASTERIES = ['paladin', 'ranger', 'rogue'];

const BARBARIAN_SKILLS = [
  'animal-handling', 'athletics', 'intimidation', 'nature', 'perception', 'survival',
];
const SCHOLAR_SKILLS = ['arcana', 'history', 'investigation', 'medicine', 'nature', 'religion'];

const skillOptions = (skills) => skills.map((skill) => ({ skill }));

const FEATURE_CHOICES = {
  'barbarian-primal-knowledge': [
    { key: 'skill', kind: 'skill', choose: 1, options: skillOptions(BARBARIAN_SKILLS) },
  ],
  'bard-expertise': [
    {
      key: 'expertise',
      kind: 'skill_expertise',
      choose: 2,
      counts: [{ level: 2, count: 2 }, { level: 9, count: 4 }],
    },
  ],
  'ranger-expertise': [{ key: 'expertise', kind: 'skill_expertise', choose: 2 }],
  'ranger-deft-explorer': [
    { key: 'expertise', kind: 'skill_expertise', choose: 1 },
    { key: 'language', kind: 'language', choose: 2 },
  ],
  'wizard-scholar': [
    { key: 'expertise', kind: 'skill_expertise', choose: 1, options: skillOptions(SCHOLAR_SKILLS) },
  ],
};

// Martial weapons only with one of these properties (alternatives). The Monk
// and the Rogue are trained, and master weapons, on no other terms.
const MARTIAL_LIMITS = {
  monk: ['light'],
  rogue: ['finesse', 'light'],
};

// Features whose effect row changed after it first shipped, so the table's row
// replaces the stored one rather than only filling an empty slot.
const REPLACED_EFFECTS = new Set(['bard-jack-of-all-trades', 'draconic-sorcery-draconic-resilience']);

function addClassRules(pack) {
  for (const cls of pack.classes ?? []) {
    if (TWO_MASTERIES.includes(cls.key)) addTwoMasteries(cls);
    if (MARTIAL_LIMITS[cls.key] && !(cls.masteryRequirements ?? []).length) {
      cls.masteryRequirements = ['martial_melee', 'martial_ranged'].map((category) => ({
        category,
        properties: MARTIAL_LIMITS[cls.key],
      }));
    }
    for (const feature of cls.features ?? []) {
      const choices = FEATURE_CHOICES[feature.key];
      if (choices && !(feature.choices ?? []).length) feature.choices = choices;
    }
  }
}

function addTwoMasteries(cls) {
  const grants = cls.grants ?? [];
  if (grants.some((grant) => grant.kind === 'weapon_mastery')) return;
  cls.grants = [{ level: 1, kind: 'weapon_mastery', opens: 2 }, ...grants];
}

export function applySrdAutomation(pack, locale = 'en') {
  const s = STRINGS[locale] ?? STRINGS.en;
  const tables = makeTables(s);

  if (!(pack.metamagics ?? []).length) {
    pack.metamagics = tables.metamagics.map(({ key, name, note }) => ({
      key,
      name,
      cost: key === 'heightened-spell' || key === 'quickened-spell' ? 2 : 1,
      resource: 'sorcery-points',
      effect: { note },
    }));
  }

  const effectKeys = new Set((pack.effects ?? []).map((effect) => effect.key));
  for (const effect of tables.topLevelEffects) {
    if (!effectKeys.has(effect.key)) {
      pack.effects = [...(pack.effects ?? []), effect];
      effectKeys.add(effect.key);
    }
  }

  const handle = (feature) => {
    const effects = tables.effects[feature.key];
    // A translated pack copies the English effect rows, so a rule that changed
    // in this table (Jack of All Trades moved to the skill scope) has to replace
    // the stale copy, not only fill an empty slot. The effect keeps the feature
    // name the pack already prints.
    if (REPLACED_EFFECTS.has(feature.key) && effects) {
      feature.effects = effects.map((effect) => ({ ...effect, name: feature.name }));
    } else if (effects && !(feature.effects ?? []).length) {
      feature.effects = effects;
    }
    const actions = tables.actions[feature.key];
    if (actions && !(feature.actions ?? []).length) feature.actions = actions;
    const resources = tables.resources[feature.key];
    if (resources && !(feature.resources ?? []).length) feature.resources = resources;
    if (feature.key === 'monk-monks-focus' && !(feature.options ?? []).length) {
      feature.options = tables.monkFocus.map((option) => ({
        ...option,
        level: feature.level ?? 2,
      }));
    }
    if (feature.key === 'sorcerer-metamagic' && !(feature.choices ?? []).length) {
      feature.choices = [{
        key: 'metamagic',
        kind: 'metamagic',
        choose: 2,
        counts: [
          { level: 2, count: 2 },
          { level: 10, count: 3 },
          { level: 17, count: 4 },
        ],
        options: tables.metamagics.map(({ key }) => ({ metamagic: key })),
      }];
    }
    const rider = tables.riders[feature.key];
    if (rider && !(feature.effects ?? []).length) {
      feature.effects = [{
        key: `${feature.key}-rider`,
        name: rider.name,
        baseValue: 0,
        ...(rider.rollModifiers ? { rollModifiers: rider.rollModifiers } : {}),
        ...(rider.speeds ? { speeds: rider.speeds } : {}),
      }];
    }
  };

  for (const cls of pack.classes ?? []) {
    visit(cls.features, handle);
    for (const sub of cls.subclasses ?? []) visit(sub.features, handle);
  }

  const speciesFeature = (feature) => {
    const text = feature.description ?? '';
    const darkvision = /visi[oó]n en la oscuridad|darkvision/i.test(feature.name ?? '')
      ? text.match(/(\d+)\s*(?:m|feet|ft)/i)
      : null;
    if (darkvision) {
      const raw = Number(darkvision[1]);
      const feet = /feet|ft/i.test(darkvision[0]) ? raw : METRES_TO_FEET.get(raw);
      if (feet && !(feature.effects ?? []).length) {
        feature.effects = [{
          key: `${feature.key}-darkvision`,
          name: s.darkvision,
          baseValue: 0,
          senses: [{ kind: 'darkvision', rangeFeet: feet }],
        }];
      }
    }

    const resistance = /^(?:Resistencia al daño|Damage Resistance):\s*(.+)$/i.exec(feature.name ?? '');
    if (resistance) {
      const code = DAMAGE.get(resistance[1].trim().toLowerCase());
      if (code && !(feature.damageModifiers ?? []).length) {
        feature.damageModifiers = [{ damageType: code, relation: 'resistant' }];
      }
    }

    if (feature.key === 'dwarf-dwarven-toughness' && !(feature.effects ?? []).length) {
      feature.effects = [{
        key: 'dwarf-dwarven-toughness-hp',
        name: feature.name,
        baseValue: 0,
        hpMaxPerLevel: 1,
      }];
    }

    // The API lists no spell for Otherworldly Presence, but the trait teaches
    // Thaumaturgy to every Tiefling.
    if (feature.key === 'tiefling-otherworldly-presence' && !(feature.grantedSpells ?? []).length) {
      feature.grantedSpells = [{ spell: 'thaumaturgy', grantLevel: 1, replaceable: false }];
    }

    const spellSlug = /-lineage-spell-(.+)$/.exec(feature.key ?? '');
    if (spellSlug && !(feature.grantedSpells ?? []).length) {
      feature.grantedSpells = [{ spell: spellSlug[1], grantLevel: null, replaceable: false }];
    }
  };

  for (const species of pack.species ?? []) {
    visit(species.features, speciesFeature);
    for (const variant of species.variants ?? []) visit(variant.features, speciesFeature);
  }

  const abilityNames = /(fuerza|strength|destreza|dexterity|constitución|constitution|inteligencia|intelligence|sabiduría|wisdom|carisma|charisma)/gi;
  for (const feat of pack.feats ?? []) {
    // Alert adds the proficiency bonus to Initiative, so the roll counts as
    // proficient and a half-proficiency row (Jack of All Trades) must not
    // stack on top of it. The effect takes the feat's name in each pack, so a
    // translated copy of this row is replaced rather than kept.
    if (feat.key === 'alert') {
      feat.effects = [{
        key: 'alert-initiative-proficiency',
        name: feat.name,
        baseValue: 0,
        rollModifiers: [{ scope: 'initiative', kind: 'proficiency' }],
      }];
      continue;
    }
    if ((feat.effects ?? []).length) continue;
    const text = feat.description ?? '';
    const clause =
      /(?:aumenta (?:en 1|1 punto)|increase [^.]*?by 1)[^.]*\./i.exec(text)?.[0] ?? text;
    const found = [...new Set([...clause.matchAll(abilityNames)].map((m) => ABILITIES.get(m[1].toLowerCase())))];
    if (found.length !== 1) continue;
    feat.effects = [{
      key: `${feat.key}-ability-increase`,
      name: feat.name,
      baseValue: 0,
      modifiers: [{ ability: found[0], amount: 1, maxScore: 20 }],
    }];
  }

  for (const spell of pack.spells ?? []) {
    if (NO_OWN_DAMAGE.has(spell.key)) {
      delete spell.damage;
      delete spell.damageTypes;
      delete spell.scaling;
      continue;
    }
    const text = spell.description ?? '';
    const choice = CHOICE_DAMAGE[spell.key];
    if (choice) {
      spell.damageTypes = choice.types.map((type) => ({
        damageType: type,
        selection: 'choice',
        delivery: choice.delivery,
      }));
      if (!(spell.damage ?? []).length) {
        spell.damage = [{ dice: choice.dice, type: choice.types[0] }];
      }
    }
    if (!(spell.damage ?? []).length) {
      const dice = [...text.matchAll(/(\d+d\d+)[^.]{0,40}?\b([a-záéíóúñ]+)\b/gi)]
        .map((entry) => ({ dice: entry[1], type: DAMAGE.get(entry[2].toLowerCase()) }))
        .filter((entry) => entry.type);
      const types = [...new Set(dice.map((entry) => entry.type))];
      const values = [...new Set(dice.map((entry) => entry.dice))];
      if (types.length === 1 && values.length === 1) {
        spell.damage = [{ dice: values[0], type: types[0] }];
      }
    }
  }

  addClassRules(pack);
  addEquipmentThePackLeavesOut(pack);
  addFontOfInspirationRecovery(pack);
  addFeatureUses(pack, locale);
  addSpeciesUses(pack);
  applySrdRules(pack, locale);
  applySrdSheetRules(pack, locale);
  return pack;
}

const MUSICAL_INSTRUMENTS = [
  'bagpipes', 'drum', 'dulcimer', 'flute', 'horn', 'lute', 'lyre', 'pan-flute', 'shawm', 'viol',
];

/** The API drops the instrument the Bard starts with and the tool or
 *  instrument the Monk starts with, so the packages would hand out the gold
 *  but not the item. The SRD names both, so the choice is added after the
 *  daggers. A package that already carries a choice is left alone. */
function addEquipmentThePackLeavesOut(pack) {
  const artisan = (pack.tools ?? []).filter((tool) => tool.isArtisan).map((tool) => tool.key);
  const pools = {
    bard: MUSICAL_INSTRUMENTS,
    monk: [...artisan, ...MUSICAL_INSTRUMENTS],
  };
  for (const [key, from] of Object.entries(pools)) {
    const owner = (pack.classes ?? []).find((entry) => entry.key === key);
    const entries = owner?.startingEquipment?.[0]?.entries;
    if (!entries || entries.some((entry) => entry.choose !== undefined)) continue;
    const daggers = entries.findIndex((entry) => entry.item === 'dagger');
    entries.splice(daggers + 1, 0, { choose: 1, from });
  }
}

/** Font of Inspiration (Bard level 5) lets Bardic Inspiration come back on a
 *  Short Rest as well as a Long Rest. The pool carries the later recovery. */
function addFontOfInspirationRecovery(pack) {
  const bard = (pack.classes ?? []).find((entry) => entry.key === 'bard');
  const feature = (bard?.features ?? []).find((entry) => entry.key === 'bard-bardic-inspiration');
  const pool = feature?.resources?.[0];
  if (!pool || pool.recovery.some((entry) => entry.event === 'short_rest')) return;
  pool.recovery.push({ event: 'short_rest', fromLevel: 5 });
}

function makeTables(s) {
  return {
    effects: buildEffects(s),
    actions: buildActions(s),
    riders: buildRiders(s),
    resources: buildResources(s),
    monkFocus: [
      { key: 'monk-monks-focus-flurry-of-blows', name: s.flurry[0], description: s.flurry[1] },
      { key: 'monk-monks-focus-patient-defense', name: s.patient[0], description: s.patient[1] },
      { key: 'monk-monks-focus-step-of-the-wind', name: s.step[0], description: s.step[1] },
    ],
    metamagics: Object.entries(s.metamagics).map(([key, [name, note]]) => ({ key, name, note })),
    topLevelEffects: buildTopLevel(s),
  };
}

function buildEffects(s) {
  return {
    'barbarian-unarmored-defense': [{
      key: 'barbarian-unarmored-defense-ac',
      name: s.unarmoredDefense,
      baseValue: 10,
      armourClass: { kind: 'formula', base: 10, abilities: ['DEX', 'CON'], requiresNoArmour: true, requiresNoShield: false },
    }],
    'monk-unarmored-defense': [{
      key: 'monk-unarmored-defense-ac',
      name: s.unarmoredDefense,
      baseValue: 10,
      armourClass: { kind: 'formula', base: 10, abilities: ['DEX', 'WIS'], requiresNoArmour: true, requiresNoShield: true },
    }],
    'draconic-sorcery-draconic-resilience': [{
      key: 'draconic-sorcery-draconic-resilience-ac',
      name: s.draconicResilience,
      baseValue: 10,
      armourClass: { kind: 'formula', base: 10, abilities: ['DEX', 'CHA'], requiresNoArmour: true, requiresNoShield: false },
      hpMaxPerLevel: 1,
    }],
    'bard-jack-of-all-trades': [{
      key: 'bard-jack-of-all-trades-half-proficiency',
      name: s.jackOfAllTrades,
      baseValue: 0,
      rollModifiers: [{ scope: 'skill_check', kind: 'proficiency', multiplier: { numerator: 1, denominator: 2 }, when: { kind: 'not_proficient' } }],
    }],
    'barbarian-fast-movement': [{ key: 'barbarian-fast-movement-speed', name: s.fastMovement, baseValue: 0, speed: SPEED(10) }],
    'monk-unarmored-movement': [{
      key: 'monk-unarmored-movement-speed',
      name: s.unarmoredMovement,
      baseValue: 0,
      speed: SPEED(10, [
        { level: 2, speedDelta: 10 }, { level: 6, speedDelta: 15 },
        { level: 10, speedDelta: 20 }, { level: 14, speedDelta: 25 },
      ]),
    }],
    'rogue-cunning-action': [{
      key: 'rogue-cunning-action-economy',
      name: s.cunningAction,
      baseValue: 0,
      actionOverrides: [
        { action: 'dash', activation: 'bonus_action' },
        { action: 'disengage', activation: 'bonus_action' },
        { action: 'hide', activation: 'bonus_action' },
      ],
    }],
    'thief-fast-hands': [{
      key: 'thief-fast-hands-economy',
      name: s.fastHands,
      baseValue: 0,
      actionOverrides: [{ action: 'utilize', activation: 'bonus_action' }],
    }],
    'champion-improved-critical': [{ key: 'champion-improved-critical-threshold', name: s.improvedCritical, baseValue: 0, crit: { threshold: 19 } }],
    'champion-superior-critical': [{ key: 'champion-superior-critical-threshold', name: s.superiorCritical, baseValue: 0, crit: { threshold: 18 } }],
  };
}

function buildActions(s) {
  return {
    'barbarian-rage': [{
      key: 'barbarian-rage-use', name: s.rage, activation: 'bonus_action',
      costs: [{ kind: 'resource', resource: 'rage', amount: 1 }],
      steps: [{ kind: 'apply_effect', name: s.rage, effect: 'rage', duration: { kind: 'minutes', amount: 1, expiresOn: 'turn_end' } }],
    }],
    'fighter-action-surge': [{
      key: 'fighter-action-surge-use', name: s.actionSurge, activation: 'free',
      costs: [{ kind: 'resource', resource: 'action-surge', amount: 1 }],
      steps: [{ kind: 'apply_effect', name: s.actionSurge, effect: 'action-surge', duration: { kind: 'rounds', amount: 1, expiresOn: 'turn_end' } }],
    }],
    'fighter-indomitable': [{
      key: 'fighter-indomitable-reroll', name: s.indomitable, activation: 'reaction',
      costs: [{ kind: 'resource', resource: 'indomitable', amount: 1 }],
      reroll: { trigger: 'save_failed', bonusKind: 'class_level', class: 'fighter' },
    }],
    'druid-wild-companion': [
      {
        key: 'druid-wild-companion-shape', name: s.wildCompanionShape, activation: 'action',
        note: s.wildCompanionNote,
        costs: [{ kind: 'resource', resource: 'wild-shape', amount: 1 }],
      },
      {
        key: 'druid-wild-companion-slot', name: s.wildCompanionSlot, activation: 'action',
        note: s.wildCompanionNote,
        costs: [{ kind: 'spell_slot', level: 1, amount: 1 }],
      },
    ],
    'monk-deflect-attacks': [{
      key: 'monk-deflect-attacks-reaction', name: s.deflectAttacks, activation: 'reaction',
      mitigation: { trigger: 'hit', operation: 'reduce', dice: '1d10', ability: 'DEX', class: 'monk' },
    }],
    'monk-slow-fall': [{
      key: 'monk-slow-fall-reaction', name: s.slowFall, activation: 'reaction',
      mitigation: { trigger: 'fall', operation: 'reduce', class: 'monk', multiplier: 5 },
    }],
    'rogue-uncanny-dodge': [{
      key: 'rogue-uncanny-dodge-reaction', name: s.uncannyDodge, activation: 'reaction',
      mitigation: { trigger: 'hit', operation: 'half' },
    }],
  };
}

function buildRiders(s) {
  return {
    'barbarian-danger-sense': {
      name: s.dangerSense,
      rollModifiers: [{ scope: 'save', kind: 'advantage', ability: 'DEX', triggerText: s.triggerIncapacitated }],
    },
    'barbarian-feral-instinct': { name: s.feralInstinct, rollModifiers: [{ scope: 'initiative', kind: 'advantage' }] },
    'champion-remarkable-athlete': { name: s.remarkableAthlete, rollModifiers: [{ scope: 'initiative', kind: 'advantage' }] },
    'paladin-aura-of-protection': {
      name: s.auraOfProtection,
      rollModifiers: [{ scope: 'save', kind: 'ability', basis: 'CHA', triggerText: s.triggerAura }],
    },
    'ranger-precise-hunter': {
      name: s.preciseHunter,
      rollModifiers: [{ scope: 'attack_roll', kind: 'advantage', triggerText: s.triggerMark }],
    },
    'ranger-roving': {
      name: s.roving,
      speeds: [{ kind: 'climb', speedDelta: 0 }, { kind: 'swim', speedDelta: 0 }],
    },
  };
}

function buildResources(s) {
  return {
    'fighter-indomitable': [{
      key: 'indomitable',
      name: s.indomitable,
      max: [],
      maxByLevel: [{ level: 9, max: 1 }, { level: 13, max: 2 }, { level: 17, max: 3 }],
      recovery: [{ event: 'long_rest' }],
    }],
  };
}

function buildTopLevel(s) {
  return [
    { key: 'action-surge', name: s.actionSurge, baseValue: 0, extraActions: 1 },
    {
      key: 'rage',
      name: s.rage,
      baseValue: 0,
      damageModifiers: [
        { damageType: 'bludgeoning', relation: 'resistant' },
        { damageType: 'piercing', relation: 'resistant' },
        { damageType: 'slashing', relation: 'resistant' },
      ],
      rollModifiers: [{
        scope: 'weapon_damage', kind: 'flat', amount: 2,
        byLevel: [{ level: 1, amount: 2 }, { level: 9, amount: 3 }, { level: 16, amount: 4 }],
        triggerText: s.triggerStrength,
      }],
    },
  ];
}
