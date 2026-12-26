// The SRD rules a pack states in fields rather than prose: what a fighting
// style changes, the spells a subclass always has prepared, the options a
// feature asks the player to pick, and what armour and components ask for.
// Every value here is written over the stored one, so a corrected rule reaches
// both packs. Names are per locale; keys are shared.

const STRINGS = {
  en: {
    initiate: { cleric: 'Magic Initiate (Cleric)', druid: 'Magic Initiate (Druid)', wizard: 'Magic Initiate (Wizard)' },
    size: 'Size',
    sizeText: 'Choose Medium or Small when you select this species.',
    medium: ['Medium', 'You are a Medium creature.'],
    small: ['Small', 'You are a Small creature.'],
    dragonWings: 'Dragon Wings',
    colossusSlayer: [
      'Colossus Slayer',
      "When you hit a creature with a weapon, the weapon deals an extra 1d8 damage to the target if it's missing any of its Hit Points. You can deal this extra damage only once per turn.",
      "Once per turn, against a target that is missing any of its Hit Points. The damage is of the weapon's type.",
    ],
    hordeBreaker: [
      'Horde Breaker',
      "Once on each of your turns when you make an attack with a weapon, you can make another attack with the same weapon against a different creature that is within 5 feet of the original target, that is within the weapon's range, and that you haven't attacked this turn.",
    ],
    escapeTheHorde: ['Escape the Horde', 'Opportunity Attacks have Disadvantage against you.'],
    multiattackDefense: [
      'Multiattack Defense',
      'When a creature hits you with an attack roll, that creature has Disadvantage on all other attack rolls against you this turn.',
    ],
    divineStrike: [
      'Divine Strike',
      'Once on each of your turns when you hit a creature with an attack roll using a weapon, you can cause the target to take an extra 1d8 Necrotic or Radiant damage (your choice). The extra damage is 2d8 from level 14.',
      'Necrotic or Radiant, your choice',
    ],
    primalStrike: [
      'Primal Strike',
      "Once on each of your turns when you hit a creature with an attack roll using a weapon or a Beast form's attack in Wild Shape, you can cause the target to take an extra 1d8 Cold, Fire, Lightning, or Thunder damage (choose when you hit). The extra damage is 2d8 from level 15.",
      'Cold, Fire, Lightning or Thunder, chosen when you hit',
    ],
    potentCleric: ['Potent Spellcasting', 'Add your Wisdom modifier to the damage you deal with any Cleric cantrip. From level 14, when you deal damage to a creature with a Cleric cantrip, you can give yourself or another creature within 60 feet Temporary Hit Points equal to twice your Wisdom modifier.'],
    potentDruid: ['Potent Spellcasting', 'Add your Wisdom modifier to the damage you deal with any Druid cantrip. From level 15, a Druid cantrip with a range of 10 feet or greater reaches 300 feet further.'],
    vitality: 'Vitality',
    vitalityNote: 'After you deal damage to a creature with a Cleric cantrip: you or a creature within 60 feet',
    thaumaturge: 'You know one extra cantrip from the Cleric spell list. You also add your Wisdom modifier (minimum of +1) to your Intelligence (Arcana or Religion) checks.',
    magician: 'You know one extra cantrip from the Druid spell list. You also add your Wisdom modifier (minimum of +1) to your Intelligence (Arcana or Nature) checks.',
    blessedWarrior: ['Blessed Warrior', 'You learn two Cleric cantrips of your choice. They count as Paladin spells for you, and Charisma is your spellcasting ability for them. Whenever you gain a Paladin level, you can replace one of these cantrips with another Cleric cantrip.'],
    druidicWarrior: ['Druidic Warrior', 'You learn two Druid cantrips of your choice. They count as Ranger spells for you, and Wisdom is your spellcasting ability for them. Whenever you gain a Ranger level, you can replace one of these cantrips with another Druid cantrip.'],
    damage: {
      acid: 'Acid', bludgeoning: 'Bludgeoning', cold: 'Cold', fire: 'Fire', lightning: 'Lightning',
      necrotic: 'Necrotic', piercing: 'Piercing', poison: 'Poison', psychic: 'Psychic',
      radiant: 'Radiant', slashing: 'Slashing', thunder: 'Thunder',
    },
    resistText: (type) => `You have Resistance to ${type} damage until you choose a different type.`,
    oneRoll: 'Added to one damage roll of the spell',
    affinity: {
      acid: 'Acid', cold: 'Cold', fire: 'Fire', lightning: 'Lightning', poison: 'Poison',
    },
    affinityText: (type) =>
      `You have Resistance to ${type} damage, and when you cast a spell that deals ${type} damage, you can add your Charisma modifier to one damage roll of that spell.`,
    lands: { arid: 'Arid Land', polar: 'Polar Land', temperate: 'Temperate Land', tropical: 'Tropical Land' },
    landText: 'You have the Circle Spells of this land prepared.',
    wardText: (type) => `While this is your land, you have Resistance to ${type} damage.`,
  },
  es: {
    initiate: { cleric: 'Iniciado en la magia (clérigo)', druid: 'Iniciado en la magia (druida)', wizard: 'Iniciado en la magia (mago)' },
    size: 'Tamaño',
    sizeText: 'Elige Mediano o Pequeño al seleccionar esta especie.',
    medium: ['Mediano', 'Eres una criatura Mediana.'],
    small: ['Pequeño', 'Eres una criatura Pequeña.'],
    dragonWings: 'Alas de dragón',
    colossusSlayer: [
      'Azote de colosos',
      'Cuando aciertes a una criatura con un arma, esta inflige 1d8 de daño adicional si el objetivo no tiene todos sus puntos de golpe. Solo puedes infligir este daño adicional una vez por turno.',
      'Una vez por turno, contra un objetivo que no tenga todos sus puntos de golpe. El daño es del tipo del arma.',
    ],
    hordeBreaker: [
      'Destructor de hordas',
      'Una vez en cada uno de tus turnos, cuando hagas un ataque con un arma, puedes realizar otro con la misma arma contra una criatura distinta que se encuentre a 1,5 m o menos del objetivo original si no la has atacado este turno y está dentro del alcance del arma.',
    ],
    escapeTheHorde: ['Escapar de la horda', 'Los ataques de oportunidad tienen desventaja contra ti.'],
    multiattackDefense: [
      'Defensa contra ataques múltiples',
      'Cuando una criatura te acierte con una tirada de ataque, esa criatura tendrá desventaja en todas las demás tiradas de ataque contra ti este turno.',
    ],
    divineStrike: [
      'Golpe divino',
      'Una vez en cada uno de tus turnos, cuando aciertes a una criatura con una tirada de ataque usando un arma, podrás hacer que el objetivo sufra 1d8 de daño necrótico o radiante adicional (a tu elección). El daño adicional es 2d8 a partir del nivel 14.',
      'Necrótico o radiante, a tu elección',
    ],
    primalStrike: [
      'Golpe primordial',
      'Una vez en cada uno de tus turnos, cuando aciertes a una criatura con una tirada de ataque usando un arma o un ataque de una bestia en Forma salvaje, podrás hacer que el objetivo sufra 1d8 de daño de frío, fuego, relámpago o trueno adicional (elígelo cuando aciertes). El daño adicional es 2d8 a partir del nivel 15.',
      'Frío, fuego, relámpago o trueno, elegido al acertar',
    ],
    potentCleric: ['Lanzamiento potente', 'Sumas tu modificador por Sabiduría al daño que causas con cualquier truco de clérigo. A partir del nivel 14, cuando causes daño a una criatura con un truco de clérigo, podrás conceder a ti o a otra criatura que esté a 18 m o menos una cantidad de puntos de golpe temporales igual al doble de tu modificador por Sabiduría.'],
    potentDruid: ['Lanzamiento potente', 'Sumas tu modificador por Sabiduría al daño que causas con cualquier truco de druida. A partir del nivel 15, el alcance de un truco de druida con un alcance de 3 m o más aumenta en 90 m.'],
    vitality: 'Vitalidad',
    vitalityNote: 'Tras causar daño a una criatura con un truco de clérigo: tú o una criatura que esté a 18 m o menos',
    thaumaturge: 'Conoces un truco adicional de la lista de conjuros de clérigo. Además, sumas tu modificador por Sabiduría (mínimo de +1) a tus pruebas de Inteligencia (Conocimiento arcano o Religión).',
    magician: 'Conoces un truco adicional de la lista de conjuros de druida. Además, sumas tu modificador por Sabiduría (mínimo de +1) a tus pruebas de Inteligencia (Conocimiento arcano o Naturaleza).',
    blessedWarrior: ['Guerrero bendito', 'Aprendes dos trucos de clérigo de tu elección. Cuentan como conjuros de paladín para ti y el Carisma es tu aptitud mágica para lanzarlos. Cada vez que subas un nivel de paladín, puedes sustituir uno de estos trucos por otro truco de clérigo.'],
    druidicWarrior: ['Guerrero druídico', 'Aprendes dos trucos de druida de tu elección. Cuentan como conjuros de explorador para ti y la Sabiduría es tu aptitud mágica para lanzarlos. Cada vez que subas un nivel de explorador, puedes sustituir uno de estos trucos por otro truco de druida.'],
    damage: {
      acid: 'Ácido', bludgeoning: 'Contundente', cold: 'Frío', fire: 'Fuego', lightning: 'Relámpago',
      necrotic: 'Necrótico', piercing: 'Perforante', poison: 'Veneno', psychic: 'Psíquico',
      radiant: 'Radiante', slashing: 'Cortante', thunder: 'Trueno',
    },
    resistText: (type) =>
      `Tienes resistencia a este tipo de daño hasta que elijas otro: ${type.toLowerCase()}.`,
    oneRoll: 'Se suma a una tirada de daño del conjuro',
    affinity: {
      acid: 'Ácido', cold: 'Frío', fire: 'Fuego', lightning: 'Relámpago', poison: 'Veneno',
    },
    affinityText: (type) =>
      `Tienes resistencia al daño de ${type.toLowerCase()} y, cuando lances un conjuro que inflija daño de ese tipo, puedes sumar tu modificador por Carisma a una tirada de daño del conjuro.`,
    lands: { arid: 'Terreno árido', polar: 'Terreno polar', temperate: 'Terreno templado', tropical: 'Terreno tropical' },
    landText: 'Tienes preparados los conjuros de círculo de este terreno.',
    wardText: (type) => `Mientras este sea tu terreno, tienes resistencia al daño de ${type.toLowerCase()}.`,
  },
};

const FIGHTING_STYLES = ['archery', 'defense', 'great-weapon-fighting', 'two-weapon-fighting'];

const LANDS = {
  arid: {
    resistance: 'fire',
    spells: { 3: ['blur', 'burning-hands', 'fire-bolt'], 5: ['fireball'], 7: ['blight'], 9: ['wall-of-stone'] },
  },
  polar: {
    resistance: 'cold',
    spells: { 3: ['fog-cloud', 'hold-person', 'ray-of-frost'], 5: ['sleet-storm'], 7: ['ice-storm'], 9: ['cone-of-cold'] },
  },
  temperate: {
    resistance: 'lightning',
    spells: { 3: ['misty-step', 'shocking-grasp', 'sleep'], 5: ['lightning-bolt'], 7: ['freedom-of-movement'], 9: ['tree-stride'] },
  },
  tropical: {
    resistance: 'poison',
    spells: { 3: ['acid-splash', 'ray-of-sickness', 'web'], 5: ['stinking-cloud'], 7: ['polymorph'], 9: ['insect-plague'] },
  },
};

const ARMOUR = {
  'hide-armor': { armourType: 'medium' },
  'chain-mail': { strength: 13 },
  'splint-armor': { strength: 15 },
  'plate-armor': { strength: 15 },
};

const always = (byLevel) =>
  Object.entries(byLevel).flatMap(([level, spells]) =>
    spells.map((spell) => ({ spell, grantLevel: Number(level), replaceable: false })),
  );

export const passive = (key, name, fields) => ({ key, name, baseValue: 0, ...fields });

const resists = (damageType) => ({ damageModifiers: [{ damageType, relation: 'resistant' }] });

const pickOne = (key, options) => [
  { key, kind: 'feature_option', choose: 1, options: options.map((feature) => ({ feature })) },
];

const skillOptions = (pack) => pack.skills.map(({ key }) => ({ skill: key }));

/** The extra cantrip of a Cleric's or a Druid's scholarly order, and the
 *  Wisdom it adds to two Intelligence skills. */
const scholar = (key, description, skills) => ({
  description,
  choices: [{ key: 'cantrip', kind: 'spell', choose: 1, minSpellLevel: 0, maxSpellLevel: 0 }],
  effects: [
    passive(key, null, {
      rollModifiers: skills.map((skill) => ({
        scope: 'ability_check',
        kind: 'ability',
        ability: 'INT',
        basis: 'WIS',
        skill,
        minAmount: 1,
      })),
    }),
  ],
});

/** When a class lets its player replace something it already chose. */
const CLASS_CHANGES = {
  barbarian: { grantChanges: [{ kind: 'weapon_mastery', change: 'long_rest_one' }] },
  bard: { cantripChange: 'level_up' },
  cleric: { cantripChange: 'level_up' },
  druid: { cantripChange: 'level_up' },
  fighter: {
    grantChanges: [
      { kind: 'fighting_style', change: 'level_up' },
      { kind: 'weapon_mastery', change: 'long_rest_one' },
    ],
  },
  paladin: { grantChanges: [{ kind: 'weapon_mastery', change: 'long_rest_any' }] },
  ranger: { grantChanges: [{ kind: 'weapon_mastery', change: 'long_rest_any' }] },
  rogue: { grantChanges: [{ kind: 'weapon_mastery', change: 'long_rest_any' }] },
  sorcerer: { cantripChange: 'level_up' },
  warlock: { cantripChange: 'level_up' },
  wizard: { cantripChange: 'long_rest_one' },
};

/** The features whose own picks can be replaced later. */
const CHOICE_CHANGES = {
  'sorcerer-metamagic': 'level_up',
  'warlock-eldritch-invocations': 'level_up',
  'warlock-mystic-arcanum': 'level_up',
  'college-of-lore-magical-discoveries': 'level_up',
  'wizard-spell-mastery': 'long_rest_one',
  'circle-of-the-land-circle-of-the-land-spells': 'long_rest_any',
  'hunter-hunter-s-prey': 'short_rest_one',
  'hunter-defensive-tactics': 'short_rest_one',
  'fiend-patron-fiendish-resilience': 'short_rest_one',
};

/** Per feature key, the fields the rule sets. */
function featureRules(s, pack) {
  return {
    'cleric-divine-order-thaumaturge': scholar('thaumaturge', s.thaumaturge, ['arcana', 'religion']),
    'druid-primal-order-magician': scholar('magician', s.magician, ['arcana', 'nature']),
    'elven-lineage-high-elf-high-elf-cantrip-versatility': {
      grantedSpells: [
        { spell: 'prestidigitation', grantLevel: 1, replaceable: true, swapClass: 'wizard' },
      ],
    },
    'wizard-memorize-spell': { preparedChange: 'short_rest_one' },
    'fiend-patron-fiendish-resilience': resilienceRule(s),
    'life-domain-life-domain-spells': {
      grantedSpells: always({
        3: ['aid', 'bless', 'cure-wounds', 'lesser-restoration'],
        5: ['mass-healing-word', 'revivify'],
        7: ['aura-of-life', 'death-ward'],
        9: ['greater-restoration', 'mass-cure-wounds'],
      }),
    },
    'oath-of-devotion-oath-of-devotion-spells': {
      grantedSpells: always({
        3: ['protection-from-evil-and-good', 'shield-of-faith'],
        5: ['aid', 'zone-of-truth'],
        9: ['beacon-of-hope', 'dispel-magic'],
        13: ['freedom-of-movement', 'guardian-of-faith'],
        17: ['commune', 'flame-strike'],
      }),
    },
    'fiend-patron-fiend-spells': {
      grantedSpells: always({
        3: ['burning-hands', 'command', 'scorching-ray', 'suggestion'],
        5: ['fireball', 'stinking-cloud'],
        7: ['fire-shield', 'wall-of-fire'],
        9: ['geas', 'insect-plague'],
      }),
    },
    'circle-of-the-land-circle-of-the-land-spells': landRule(s),
    'circle-of-the-land-nature-s-ward': {
      effects: [
        passive('nature-s-ward', null, {
          conditionModifiers: [{ condition: 'poisoned', relation: 'immune' }],
        }),
      ],
    },
    'druid-druidic': {
      grantedSpells: always({ 1: ['speak-with-animals'] }),
      effects: [passive('druidic-language', null, { languages: ['druidic'] })],
    },
    'bard-words-of-creation': {
      grantedSpells: always({ 20: ['power-word-heal', 'power-word-kill'] }),
    },
    'college-of-lore-bonus-proficiencies': {
      choices: [{ key: 'skills', kind: 'skill', choose: 3, options: skillOptions(pack) }],
    },
    'college-of-lore-magical-discoveries': {
      choices: [
        {
          key: 'spells',
          kind: 'spell',
          choose: 2,
          spellClasses: ['cleric', 'druid', 'wizard'],
          minSpellLevel: 0,
        },
      ],
    },
    'champion-additional-fighting-style': {
      choices: [
        {
          key: 'fighting-style',
          kind: 'fighting_style',
          choose: 1,
          options: FIGHTING_STYLES.map((feat) => ({ feat })),
        },
      ],
    },
    'evoker-evocation-savant': { choices: savantChoices() },
    'evoker-empowered-evocation': {
      effects: [
        passive('empowered-evocation', null, {
          rollModifiers: [
            {
              scope: 'spell_damage',
              kind: 'ability',
              basis: 'INT',
              spell: { class: 'wizard', school: 'evocation' },
              triggerText: s.oneRoll,
            },
          ],
        }),
      ],
    },
    'hunter-hunter-s-prey': {
      choices: pickOne('prey', ['colossus-slayer', 'horde-breaker']),
      options: [
        {
          ...option('colossus-slayer', s.colossusSlayer, 3),
          actions: [
            {
              key: 'colossus-slayer',
              name: s.colossusSlayer[0],
              activation: 'free',
              note: s.colossusSlayer[2],
              steps: [{ kind: 'damage', dice: '1d8', type: 'piercing' }],
            },
          ],
        },
        option('horde-breaker', s.hordeBreaker, 3),
      ],
    },
    'hunter-defensive-tactics': {
      choices: pickOne('tactic', ['escape-the-horde', 'multiattack-defense']),
      options: [
        option('escape-the-horde', s.escapeTheHorde, 7),
        option('multiattack-defense', s.multiattackDefense, 7),
      ],
    },
    'draconic-sorcery-elemental-affinity': affinityRule(s),
    'cleric-blessed-strikes': {
      choices: pickOne('strike', ['divine-strike', 'cleric-potent-spellcasting']),
      options: [
        strike('divine-strike', s.divineStrike, 14),
        { ...potent('cleric-potent-spellcasting', s.potentCleric, 'cleric'), actions: [vitality(s)] },
      ],
    },
    'druid-elemental-fury': {
      choices: pickOne('fury', ['druid-potent-spellcasting', 'primal-strike']),
      options: [
        potent('druid-potent-spellcasting', s.potentDruid, 'druid', {
          cantripRange: { class: 'druid', ownerLevel: 15, minRange: 10, bonusRange: 300 },
        }),
        strike('primal-strike', s.primalStrike, 15),
      ],
    },
    // The amount adds to the ability's modifier: 2 is four points of score.
    'barbarian-primal-champion': {
      effects: [capstone('primal-champion', ['STR', 'CON'])],
    },
    'monk-body-and-mind': {
      effects: [capstone('body-and-mind', ['DEX', 'WIS'])],
    },
    'thief-second-story-work': {
      effects: [passive('second-story-climb', null, { speeds: [{ kind: 'climb', speedDelta: 0 }] })],
    },
    'thief-use-magic-device': {
      effects: [passive('use-magic-device', null, { attunementMax: 4 })],
    },
    'dwarf-dwarven-resilience': {
      effects: [passive('dwarven-resilience', null, resists('poison'))],
    },
    'human-versatile': {
      choices: [
        {
          key: 'origin-feat',
          kind: 'origin_feat',
          choose: 1,
          options: ['alert', ...INITIATES.map(initiateKey), 'savage-attacker', 'skilled'].map(
            (feat) => ({ feat }),
          ),
        },
      ],
    },
  };
}

const option = (key, [name, description], level) => ({ key, name, description, level });

function strike(key, words, doubledAt) {
  return {
    ...option(key, words, 7),
    effects: [
      passive(key, words[0], {
        rollModifiers: [
          {
            scope: 'weapon_damage',
            kind: 'dice',
            dice: '1d8',
            byLevel: [
              { level: 7, dice: '1d8' },
              { level: doubledAt, dice: '2d8' },
            ],
            limit: 'turn',
            triggerText: words[2],
          },
        ],
      }),
    ],
  };
}

function potent(key, words, spellClass, more = {}) {
  return {
    ...option(key, words, 7),
    effects: [
      passive(key, words[0], {
        rollModifiers: [
          {
            scope: 'spell_damage',
            kind: 'ability',
            basis: 'WIS',
            spell: { cantrip: true, class: spellClass },
          },
        ],
        ...more,
      }),
    ],
  };
}

/** Temporary hit points the caster gives after a cantrip deals damage. */
const vitality = (s) => ({
  key: 'blessed-strikes-vitality',
  name: s.vitality,
  activation: 'free',
  minLevel: 14,
  note: s.vitalityNote,
  steps: [
    {
      kind: 'heal',
      name: s.vitality,
      dice: '0',
      temporary: true,
      bonus: { kind: 'ability_modifier', ability: 'WIS', multiplier: 2 },
    },
  ],
});

function resilienceRule(s) {
  const types = Object.keys(s.damage);
  const key = (type) => `fiendish-resilience-${type}`;
  return {
    choices: pickOne('damage-type', types.map(key)),
    options: types.map((type) => ({
      ...option(key(type), [s.damage[type], s.resistText(s.damage[type])], 10),
      effects: [passive(key(type), s.damage[type], resists(type))],
    })),
  };
}

const capstone = (key, abilities) =>
  passive(key, null, {
    modifiers: abilities.map((ability) => ({ ability, amount: 2, maxScore: 25 })),
  });

function affinityRule(s) {
  const types = Object.keys(s.affinity);
  return {
    choices: pickOne('element', types.map((type) => `elemental-affinity-${type}`)),
    options: types.map((type) => ({
      ...option(`elemental-affinity-${type}`, [s.affinity[type], s.affinityText(s.affinity[type])], 6),
      effects: [
        passive(`elemental-affinity-${type}`, s.affinity[type], {
          ...resists(type),
          rollModifiers: [
            {
              scope: 'spell_damage',
              kind: 'ability',
              basis: 'CHA',
              spell: { damageType: type },
              triggerText: s.oneRoll,
            },
          ],
        }),
      ],
    })),
  };
}

function landRule(s) {
  const lands = Object.keys(LANDS);
  return {
    choices: pickOne('land', lands.map((land) => `circle-land-${land}`)),
    options: lands.map((land) => {
      const { resistance, spells } = LANDS[land];
      const name = s.lands[land];
      return {
        ...option(`circle-land-${land}`, [name, s.landText], 3),
        grantedSpells: always(spells),
        options: [
          {
            ...option(`circle-land-${land}-ward`, [name, s.wardText(s.affinity[resistance])], 10),
            effects: [passive(`circle-land-${land}-ward`, name, resists(resistance))],
          },
        ],
      };
    }),
  };
}

/** Two spells when the subclass starts, then one for each new slot level. */
function savantChoices() {
  const evocation = { kind: 'spellbook', spellClass: 'wizard', spellSchool: 'evocation', minSpellLevel: 1 };
  const gained = { 1: 0, 5: 1, 7: 2, 9: 3, 11: 4, 13: 5, 15: 6, 17: 7 };
  return [
    { ...evocation, key: 'savant', choose: 2, maxSpellLevel: 2 },
    {
      ...evocation,
      key: 'savant-slots',
      choose: 1,
      counts: Object.entries(gained).map(([level, count]) => ({ level: Number(level), count })),
    },
  ];
}

const INITIATES = ['cleric', 'druid', 'wizard'];
const initiateKey = (spellClass) => `magic-initiate-${spellClass}`;

const initiateSpells = (key, spellClass, level, choose) => ({
  key,
  kind: 'spell',
  choose,
  spellClass,
  minSpellLevel: level,
  maxSpellLevel: level,
  change: 'level_up',
});

/** A Fighting Style that teaches two cantrips of another class. */
function warriorFeat(key, [name, description], owner, spellClass) {
  return {
    key,
    name,
    description,
    category: 'fighting_style',
    featurePrereqs: [{ choose: 1, from: [`${owner}-fighting-style`] }],
    choices: [
      {
        key: 'cantrips',
        kind: 'spell',
        choose: 2,
        spellClass,
        minSpellLevel: 0,
        maxSpellLevel: 0,
        change: 'level_up',
      },
    ],
  };
}

/** The Paladin and the Ranger each have a style only they can take. */
function addWarriorFeats(pack, s) {
  const added = [
    warriorFeat('blessed-warrior', s.blessedWarrior, 'paladin', 'cleric'),
    warriorFeat('druidic-warrior', s.druidicWarrior, 'ranger', 'druid'),
  ];
  const keys = new Set(added.map((feat) => feat.key));
  pack.feats = [...pack.feats.filter((feat) => !keys.has(feat.key)), ...added];
}

/** One feat per spell list: the feat can be taken again only with another. */
function initiateFeat(base, spellClass, name) {
  const key = initiateKey(spellClass);
  return {
    key,
    name,
    description: base.description,
    category: 'origin',
    choices: [
      initiateSpells('cantrips', spellClass, 0, 2),
      initiateSpells('spell', spellClass, 1, 1),
      {
        key: 'casting-ability',
        kind: 'ability',
        choose: 1,
        options: ['INT', 'WIS', 'CHA'].map((ability) => ({ ability })),
      },
    ],
    resources: [
      {
        key,
        name,
        max: [{ kind: 'constant', amount: 1 }],
        recovery: [{ event: 'long_rest' }],
      },
    ],
    freeCast: 'long_rest',
    freeCastResource: key,
  };
}

const raises = (max, abilities) => [
  {
    key: 'ability',
    kind: 'ability',
    choose: 1,
    abilityBonus: 1,
    abilityMax: max,
    options: abilities.map((ability) => ({ ability })),
  },
];

function featRules(pack) {
  const anySkillOrTool = [
    ...skillOptions(pack),
    ...pack.tools.map(({ key }) => ({ tool: key })),
  ];
  return {
    archery: {
      effects: [
        passive('archery', null, {
          rollModifiers: [
            { scope: 'weapon_attack', kind: 'flat', amount: 2, weaponRange: 'ranged' },
          ],
        }),
      ],
    },
    defense: {
      effects: [
        passive('defense', null, {
          armourClass: { kind: 'bonus', base: 1, requiresArmour: true },
        }),
      ],
    },
    'great-weapon-fighting': {
      effects: [passive('great-weapon-fighting', null, { weaponStyle: { twoHandedMinimum: 3 } })],
    },
    'two-weapon-fighting': {
      effects: [passive('two-weapon-fighting', null, { weaponStyle: { offHandModifier: true } })],
    },
    skilled: {
      choices: [
        { key: 'proficiencies', kind: 'skill_or_tool', choose: 3, options: anySkillOrTool },
      ],
    },
    grappler: {
      abilityPrereqs: [
        { ability: 'STR', minScore: 13 },
        { ability: 'DEX', minScore: 13 },
      ],
      abilityPrereqMode: 'any',
    },
    'boon-of-irresistible-offense': { choices: raises(30, ['STR', 'DEX']) },
    'boon-of-spell-recall': { choices: raises(30, ['INT', 'WIS', 'CHA']) },
    'boon-of-truesight': {
      effects: [passive('truesight', null, { senses: [{ kind: 'truesight', rangeFeet: 60 }] })],
    },
  };
}

/** An effect written without a name takes the one its owner prints. */
export function setRules(owner, rules) {
  if (rules === undefined) return;
  Object.assign(owner, rules);
  for (const effect of owner.effects ?? []) effect.name ??= owner.name;
}

export function eachFeature(pack, onFeature) {
  const walk = (features) => {
    for (const feature of features ?? []) {
      onFeature(feature);
      walk(feature.options);
    }
  };
  for (const cls of pack.classes) {
    walk(cls.features);
    for (const subclass of cls.subclasses ?? []) walk(subclass.features);
  }
  for (const species of pack.species) {
    walk(species.features);
    for (const variant of species.variants ?? []) walk(variant.features);
  }
}

function splitMagicInitiate(pack, s) {
  for (const feat of pack.feats) {
    if (!feat.key.startsWith('magic-initiate-')) continue;
    for (const choice of feat.choices) {
      if (choice.kind === 'spell') choice.change = 'level_up';
    }
  }
  const base = pack.feats.find((feat) => feat.key === 'magic-initiate');
  if (base !== undefined) {
    const feats = INITIATES.map((spellClass) => initiateFeat(base, spellClass, s.initiate[spellClass]));
    pack.feats = pack.feats.flatMap((feat) => (feat === base ? feats : [feat]));
  }
  const taught = { acolyte: 'cleric', sage: 'wizard' };
  for (const background of pack.backgrounds) {
    const spellClass = taught[background.key];
    if (spellClass !== undefined) background.originFeats = [initiateKey(spellClass)];
  }
}

/** Dragon Wings are a window the player opens, not a speed always there. */
function openDragonWings(pack, s) {
  const wings = passive('dragon-wings', s.dragonWings, {
    speeds: [{ kind: 'fly', speedDelta: 0, fixed: 60 }],
  });
  pack.effects = [...pack.effects.filter((effect) => effect.key !== wings.key), wings];
  eachFeature(pack, (feature) => {
    if (feature.key !== 'draconic-sorcery-dragon-wings') return;
    delete feature.effects;
    feature.actions = [
      {
        key: 'dragon-wings',
        name: s.dragonWings,
        activation: 'bonus_action',
        costs: [{ kind: 'resource', resource: 'dragon-wings', amount: 1 }],
        steps: [
          {
            kind: 'apply_effect',
            name: s.dragonWings,
            effect: 'dragon-wings',
            duration: { kind: 'hours', amount: 1 },
          },
        ],
      },
      ...feature.actions.filter((action) => action.key !== 'dragon-wings'),
    ];
  });
}

/** "Finish a Short or Long Rest" brings the two free casts back. */
function restoreSignatureSpells(feature) {
  if (feature.key !== 'wizard-signature-spells') return;
  for (const resource of feature.resources) {
    resource.recovery = [{ event: 'short_rest' }, { event: 'long_rest' }];
  }
}

/** The picks an invocation asks for. Those that improve a cantrip name one the
 *  Warlock knows; Pact of the Tome names spells of any class, chosen again each
 *  time the book is conjured. */
const TOME = { unpreparedOnly: true, everyRest: true };
const INVOCATION_CHOICES = [
  {
    key: 'agonizing-blast',
    kind: 'known_cantrip',
    choose: 1,
    invocation: { ref: 'agonizing-blast', cantripNeeds: 'damage' },
  },
  {
    key: 'eldritch-spear',
    kind: 'known_cantrip',
    choose: 1,
    invocation: { ref: 'eldritch-spear', cantripNeeds: 'ranged_damage' },
  },
  {
    key: 'repelling-blast',
    kind: 'known_cantrip',
    choose: 1,
    invocation: { ref: 'repelling-blast', cantripNeeds: 'attack_damage' },
  },
  {
    key: 'lessons-of-the-first-ones',
    kind: 'origin_feat',
    choose: 1,
    invocation: { ref: 'lessons-of-the-first-ones' },
  },
  {
    key: 'tome-cantrips',
    kind: 'spell',
    choose: 3,
    pool: 'any_class',
    minSpellLevel: 0,
    maxSpellLevel: 0,
    invocation: { ref: 'pact-of-the-tome', ...TOME },
  },
  {
    key: 'tome-rituals',
    kind: 'spell',
    choose: 2,
    pool: 'any_class',
    minSpellLevel: 1,
    maxSpellLevel: 1,
    ritualOnly: true,
    invocation: { ref: 'pact-of-the-tome', ...TOME },
  },
];

const INVOCATION_EFFECTS = {
  'agonizing-blast': {
    rollModifiers: [
      { scope: 'spell_damage', kind: 'ability', basis: 'CHA', spell: { picked: true } },
    ],
  },
  'eldritch-spear': {
    cantripRange: {
      class: 'warlock',
      ownerLevel: 1,
      minRange: 10,
      bonusRange: 30,
      perLevel: true,
      picked: true,
    },
  },
};

function openInvocationPicks(pack) {
  eachFeature(pack, (feature) => {
    if (feature.key !== 'warlock-eldritch-invocations') return;
    feature.choices = [
      ...feature.choices.filter((choice) => choice.kind === 'invocation'),
      ...INVOCATION_CHOICES,
    ];
  });
  for (const invocation of pack.invocations) {
    const fields = INVOCATION_EFFECTS[invocation.key];
    if (fields === undefined) continue;
    invocation.effects = [passive(invocation.key, invocation.name, fields)];
  }
}

function addSizeChoice(pack, s) {
  for (const key of ['human', 'tiefling']) {
    const species = pack.species.find((entry) => entry.key === key);
    const size = `${key}-size`;
    species.features = [
      ...species.features.filter((feature) => feature.key !== size),
      {
        key: size,
        name: s.size,
        description: s.sizeText,
        level: null,
        choices: pickOne('size', [`${size}-medium`, `${size}-small`]),
        options: [
          option(`${size}-medium`, s.medium, null),
          option(`${size}-small`, s.small, null),
        ],
      },
    ];
  }
}

/** The prices are printed the same way in the English descriptions only, so
 *  they are listed rather than read. Gold pieces; several parts are summed. */
const COMPONENT_COST_GP = {
  'arcane-lock': 25, 'arcane-sword': 250, 'astral-projection': 1100, augury: 25, awaken: 1000,
  bless: 5, 'chromatic-orb': 50, 'circle-of-death': 500, clairvoyance: 100, clone: 3000,
  contingency: 1500, 'continual-flame': 50, divination: 25, 'find-familiar': 10,
  'find-the-path': 100, forbiddance: 1000, forcecage: 1500, gate: 5000, 'glyph-of-warding': 200,
  'greater-restoration': 100, 'guards-and-wards': 10, hallow: 1000, 'heroes-feast': 1000,
  'holy-aura': 1000, identify: 100, 'illusory-script': 10, imprisonment: 5000,
  'instant-summons': 1000, 'legend-lore': 450, 'magic-circle': 100, 'magic-jar': 500,
  'magic-mouth': 10, 'magnificent-mansion': 15, nondetection: 25, 'planar-binding': 1000,
  'plane-shift': 250, 'programmed-illusion': 25, 'project-image': 5,
  'protection-from-evil-and-good': 25, 'raise-dead': 500, reincarnate: 1000, resurrection: 1000,
  revivify: 300, scrying: 1000, 'secret-chest': 5050, sequester: 5000, shapechange: 1500,
  simulacrum: 1500, stoneskin: 100, 'summon-dragon': 500, symbol: 1000,
  'teleportation-circle': 50, 'true-resurrection': 25000, 'true-seeing': 25, 'warding-bond': 100,
};

function priceComponents(pack) {
  for (const spell of pack.spells) {
    const cost = COMPONENT_COST_GP[spell.key];
    if (cost !== undefined) spell.materialCostCp = cost * 100;
    // "A weapon ... worth 1+ CP".
    if (spell.key === 'true-strike') spell.materialCostCp = 1;
  }
}

export function applySrdRules(pack, locale) {
  const s = STRINGS[locale] ?? STRINGS.en;
  for (const item of pack.items) {
    if (ARMOUR[item.key] !== undefined) Object.assign(item.armour, ARMOUR[item.key]);
  }
  splitMagicInitiate(pack, s);
  addWarriorFeats(pack, s);
  const feats = featRules(pack);
  for (const feat of pack.feats) setRules(feat, feats[feat.key]);
  const features = featureRules(s, pack);
  eachFeature(pack, (feature) => {
    setRules(feature, features[feature.key]);
    restoreSignatureSpells(feature);
    const change = CHOICE_CHANGES[feature.key];
    if (change === undefined) return;
    for (const choice of feature.choices) choice.change = change;
  });
  for (const cls of pack.classes) Object.assign(cls, CLASS_CHANGES[cls.key]);
  openInvocationPicks(pack);
  openDragonWings(pack, s);
  addSizeChoice(pack, s);
  priceComponents(pack);
}
