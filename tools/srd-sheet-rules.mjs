// What the sheet does with the SRD features during play: the rules it applies
// to a roll, a rest or the character's senses without being asked, and the
// buttons that roll the dice and pay the cost when the player says so. Every
// value here is written over the stored one, so a corrected rule reaches both
// packs. An action takes its feature's name unless it is one of several.

import { eachFeature, passive, setRules } from './srd-rules.mjs';

const STRINGS = {
  en: {
    divineSpark: 'Divine Spark',
    divineSparkNote: 'Necrotic or Radiant, your choice. Half as much on a success.',
    divineSparkHeal: 'Divine Spark (healing)',
    divineSparkHealNote: 'Another creature within 30 feet regains the Hit Points.',
    turnUndead: 'Turn Undead',
    turnUndeadNote: 'On a failure: Frightened and Incapacitated for 1 minute or until it takes damage.',
    flurry: 'Flurry of Blows',
    flurryText: (strikes) => `Make ${strikes} Unarmed Strikes.`,
    patient: 'Patient Defense',
    patientText: 'Take the Disengage and the Dodge actions.',
    step: 'Step of the Wind',
    stepText: 'Take the Disengage and the Dash actions; your jump distance is doubled for the turn.',
    stepWithAlly: 'Take the Disengage and the Dash actions; your jump distance is doubled for the turn. You can move a willing creature within 5 feet with you.',
    stunNote: 'On a failure: Stunned until the start of your next turn. On a success: half Speed, and the next attack roll against it has Advantage.',
    palmSet: 'Quivering Palm (set)',
    palmSetText: 'The vibrations last a number of days equal to your Monk level.',
    palmEnd: 'Quivering Palm (end)',
    palmEndNote: 'Half as much on a success.',
    brutalNote: 'Give up the Advantage on that attack roll.',
    frenzyNote: 'The first target you hit on your turn with a Strength-based attack, after a Reckless Attack.',
    onceNote: 'Once per turn.',
    smiteNote: 'Once per turn, on a hit with your pact weapon. The target can also fall Prone if it is Huge or smaller.',
    drinkerNote: 'Once per turn, on a hit with your pact weapon. Necrotic, Psychic or Radiant, your choice.',
    drinkerHeal: 'Lifedrinker (healing)',
    drinkerHealNote: 'Spends one of your largest Hit Point Dice.',
    preserveText: 'Divide the Hit Points among Bloodied creatures within 30 feet, none above half its maximum.',
    searNote: 'Each Undead that fails its save against Turn Undead.',
    abjureNote: 'On a failure: Frightened for 1 minute or until it takes damage.',
    sacredTrigger: 'With the imbued weapon',
    landNote: 'Half as much on a success.',
    landHeal: "Land's Aid (healing)",
    landHealNote: 'One creature in the area.',
    rushNote: 'Take the Dash action.',
    addText: 'Add the number to the roll.',
    subtractText: "Subtract the number from the creature's roll.",
  },
  es: {
    divineSpark: 'Chispa divina',
    divineSparkNote: 'Necrótico o radiante, a tu elección. La mitad si supera la salvación.',
    divineSparkHeal: 'Chispa divina (curación)',
    divineSparkHealNote: 'Otra criatura a 9 m o menos recupera los puntos de golpe.',
    turnUndead: 'Expulsar muertos vivientes',
    turnUndeadNote: 'Si falla: asustado e incapacitado durante 1 minuto o hasta que sufra daño.',
    flurry: 'Ráfaga de golpes',
    flurryText: (strikes) => `Haz ${strikes} golpes sin arma.`,
    patient: 'Defensa paciente',
    patientText: 'Realizas las acciones de Destrabarse y Esquivar.',
    step: 'Paso del viento',
    stepText: 'Realizas las acciones de Destrabarse y Correr; tu distancia de salto se duplica durante el turno.',
    stepWithAlly: 'Realizas las acciones de Destrabarse y Correr; tu distancia de salto se duplica durante el turno. Puedes mover contigo a una criatura voluntaria a 1,5 m o menos.',
    stunNote: 'Si falla: aturdido hasta el inicio de tu siguiente turno. Si la supera: velocidad a la mitad, y la siguiente tirada de ataque contra el objetivo tiene ventaja.',
    palmSet: 'Palma estremecedora (iniciar)',
    palmSetText: 'Las vibraciones duran tantos días como tu nivel de monje.',
    palmEnd: 'Palma estremecedora (terminar)',
    palmEndNote: 'La mitad si supera la salvación.',
    brutalNote: 'Renuncias a la ventaja en esa tirada de ataque.',
    frenzyNote: 'El primer objetivo al que aciertes en tu turno con un ataque basado en Fuerza, tras un ataque temerario.',
    onceNote: 'Una vez por turno.',
    smiteNote: 'Una vez por turno, al acertar con tu arma de pacto. El objetivo también puede quedar derribado si es Enorme o más pequeño.',
    drinkerNote: 'Una vez por turno, al acertar con tu arma de pacto. Necrótico, psíquico o radiante, a tu elección.',
    drinkerHeal: 'Devorador de vida (curación)',
    drinkerHealNote: 'Gasta uno de tus dados de puntos de golpe más grandes.',
    preserveText: 'Reparte los puntos de golpe entre criaturas maltrechas a 9 m o menos, sin pasar de la mitad de su máximo.',
    searNote: 'Cada muerto viviente que falle su salvación contra Expulsar muertos vivientes.',
    abjureNote: 'Si falla: asustado durante 1 minuto o hasta que sufra daño.',
    sacredTrigger: 'Con el arma imbuida',
    landNote: 'La mitad si supera la salvación.',
    landHeal: 'Ayuda de la tierra (curación)',
    landHealNote: 'Una criatura de la zona.',
    rushNote: 'Realizas la acción de Correr.',
    addText: 'Suma el número a la tirada.',
    subtractText: 'Resta el número de la tirada de la criatura.',
  },
};

const DAMAGE_TYPES = [
  'acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing',
  'poison', 'psychic', 'radiant', 'slashing', 'thunder',
];

const trait = (kind, fields = {}) => ({ traits: [{ kind, ...fields }] });

/** One always-on effect of a feature, named after it. */
const always = (key, fields) => ({ effects: [passive(key, null, fields)] });

const spends = (resource, amount = 1) => [{ kind: 'resource', resource, amount }];

/** The rows of a table: `growing({ 1: '1d6', 3: '2d6' })`. */
const growing = (byLevel) => ({
  dice: Object.values(byLevel)[0],
  byLevel: Object.entries(byLevel).map(([level, dice]) => ({ level: Number(level), dice })),
});

const everyLevel = (from, dice) =>
  Object.fromEntries(
    Array.from({ length: 21 - from }, (_, index) => [from + index, dice(from + index)]),
  );

const note = (text, dice = {}) => ({ kind: 'note', text, ...dice });

const targetSave = (ability, dcAbility) => ({ kind: 'save', ability, dcAbility });

const minutes = (effect, amount) => ({
  kind: 'apply_effect',
  effect,
  duration: { kind: 'minutes', amount, expiresOn: 'turn_end' },
});

const ownTempHp = (bonus, dice = { dice: '0' }) => ({
  kind: 'heal',
  ...dice,
  temporary: true,
  target: 'self',
  ...(bonus === undefined ? {} : { bonus }),
});

const SNEAK_ATTACK = Object.fromEntries(
  Array.from({ length: 10 }, (_, index) => [index * 2 + 1, `${index + 1}d6`]),
);
const bardicDie = (from) =>
  growing(
    Object.fromEntries(
      Object.entries({ 1: '1d6', 5: '1d8', 10: '1d10', 15: '1d12' })
        .filter(([level], index, all) => Number(all[index + 1]?.[0] ?? 21) > from)
        .map(([level, dice]) => [Math.max(from, Number(level)), dice]),
    ),
  );

function barbarian(s) {
  return {
    'barbarian-reckless-attack': {
      actions: [
        {
          key: 'reckless-attack',
          activation: 'free',
          steps: [
            {
              kind: 'apply_effect',
              effect: 'reckless-attack',
              duration: { kind: 'rounds', amount: 1, expiresOn: 'turn_start' },
            },
          ],
        },
      ],
    },
    'barbarian-brutal-strike': {
      actions: [
        {
          key: 'brutal-strike',
          activation: 'free',
          whileActive: 'reckless-attack',
          note: s.brutalNote,
          steps: [{ kind: 'damage', ...growing({ 9: '1d10', 17: '2d10' }) }],
        },
      ],
    },
    'barbarian-relentless-rage': {
      resources: [
        {
          key: 'relentless-rage',
          max: [{ kind: 'constant', amount: 5 }],
          recovery: [{ event: 'short_rest' }, { event: 'long_rest' }],
        },
      ],
      actions: [
        {
          key: 'relentless-rage',
          activation: 'free',
          whileActive: 'rage',
          whenDown: true,
          ownSave: { ability: 'CON', dc: 10, dcPerUse: 5 },
          costs: spends('relentless-rage'),
          steps: [
            {
              kind: 'heal',
              dice: '0',
              target: 'self',
              bonus: { kind: 'class_level', class: 'barbarian', multiplier: 2 },
            },
          ],
        },
      ],
    },
    'barbarian-indomitable-might': always(
      'indomitable-might',
      trait('score_floor', { ability: 'STR' }),
    ),
    'path-of-the-berserker-frenzy': {
      actions: [
        {
          key: 'frenzy',
          activation: 'free',
          whileActive: 'rage',
          note: s.frenzyNote,
          steps: [{ kind: 'damage', ...growing({ 3: '2d6', 9: '3d6', 16: '4d6' }) }],
        },
      ],
    },
    'path-of-the-berserker-mindless-rage': always('mindless-rage', {
      whileActive: 'rage',
      conditionModifiers: [
        { condition: 'charmed', relation: 'immune' },
        { condition: 'frightened', relation: 'immune' },
      ],
    }),
  };
}

function bard(s) {
  return {
    'college-of-lore-cutting-words': {
      actions: [
        {
          key: 'cutting-words',
          activation: 'reaction',
          costs: spends('bardic-inspiration'),
          steps: [note(s.subtractText, bardicDie(3))],
        },
      ],
    },
    'college-of-lore-peerless-skill': {
      actions: [
        {
          key: 'peerless-skill',
          activation: 'free',
          spendOnSuccess: true,
          costs: spends('bardic-inspiration'),
          steps: [note(s.addText, bardicDie(14))],
        },
      ],
    },
  };
}

function cleric(s) {
  const spark = growing({ 2: '1d8', 7: '2d8', 13: '3d8', 18: '4d8' });
  const wisdom = { kind: 'ability_modifier', ability: 'WIS' };
  return {
    'cleric-channel-divinity': {
      actions: [
        {
          key: 'divine-spark',
          name: s.divineSpark,
          activation: 'action',
          note: s.divineSparkNote,
          costs: spends('channel-divinity'),
          steps: [
            targetSave('CON', 'WIS'),
            { kind: 'damage', types: ['necrotic', 'radiant'], bonus: wisdom, ...spark },
          ],
        },
        {
          key: 'divine-spark-healing',
          name: s.divineSparkHeal,
          activation: 'action',
          note: s.divineSparkHealNote,
          costs: spends('channel-divinity'),
          steps: [{ kind: 'heal', target: 'other', bonus: wisdom, ...spark }],
        },
        {
          key: 'turn-undead',
          name: s.turnUndead,
          activation: 'action',
          note: s.turnUndeadNote,
          costs: spends('channel-divinity'),
          steps: [targetSave('WIS', 'WIS')],
        },
      ],
    },
    'cleric-sear-undead': {
      actions: [
        {
          key: 'sear-undead',
          activation: 'free',
          note: s.searNote,
          steps: [{ kind: 'damage', dice: '1d8', type: 'radiant', diceAbility: 'WIS' }],
        },
      ],
    },
    'life-domain-disciple-of-life': always(
      'disciple-of-life',
      trait('heal_slot_bonus', { amount: 2 }),
    ),
    'life-domain-preserve-life': {
      actions: [
        {
          key: 'preserve-life',
          activation: 'action',
          costs: spends('channel-divinity'),
          steps: [note(s.preserveText, growing(everyLevel(3, (level) => `${level * 5}`)))],
        },
      ],
    },
    'life-domain-blessed-healer': always(
      'blessed-healer',
      trait('heal_caster_bonus', { amount: 2 }),
    ),
    'life-domain-supreme-healing': always(
      'supreme-healing',
      trait('heal_maximum', { resource: 'channel-divinity' }),
    ),
  };
}

function druid(s) {
  const dice = growing({ 3: '2d6', 10: '3d6', 14: '4d6' });
  return {
    'circle-of-the-land-land-s-aid': {
      actions: [
        {
          key: 'lands-aid',
          activation: 'action',
          note: s.landNote,
          costs: spends('wild-shape'),
          steps: [targetSave('CON', 'WIS'), { kind: 'damage', type: 'necrotic', ...dice }],
        },
        {
          key: 'lands-aid-healing',
          name: s.landHeal,
          activation: 'free',
          note: s.landHealNote,
          steps: [{ kind: 'heal', ...dice }],
        },
      ],
    },
  };
}

function fighter(s) {
  return {
    'fighter-tactical-mind': {
      actions: [
        {
          key: 'tactical-mind',
          activation: 'free',
          spendOnSuccess: true,
          costs: spends('second-wind'),
          steps: [note(s.addText, { dice: '1d10' })],
        },
      ],
    },
    'champion-survivor': always('survivor', {
      rollModifiers: [{ scope: 'death_save', kind: 'advantage' }],
      ...trait('death_save_twenty', { amount: 18 }),
    }),
  };
}

function monk(s) {
  const focus = (key, name, text, levels) => ({
    key,
    name,
    activation: 'bonus_action',
    costs: spends('focus-points'),
    steps: [note(text)],
    ...levels,
  });
  return {
    'monk-monks-focus': {
      actions: [
        focus('flurry-of-blows', s.flurry, s.flurryText(2), { maxLevel: 9 }),
        focus('flurry-of-blows-heightened', s.flurry, s.flurryText(3), { minLevel: 10 }),
        focus('patient-defense', s.patient, s.patientText, { maxLevel: 9 }),
        {
          key: 'patient-defense-heightened',
          name: s.patient,
          activation: 'bonus_action',
          minLevel: 10,
          note: s.patientText,
          costs: spends('focus-points'),
          steps: [ownTempHp(undefined, growing({ 10: '2d8', 11: '2d10', 17: '2d12' }))],
        },
        focus('step-of-the-wind', s.step, s.stepText, { maxLevel: 9 }),
        focus('step-of-the-wind-heightened', s.step, s.stepWithAlly, { minLevel: 10 }),
      ],
    },
    'monk-stunning-strike': {
      actions: [
        {
          key: 'stunning-strike',
          activation: 'free',
          note: `${s.onceNote} ${s.stunNote}`,
          costs: spends('focus-points'),
          steps: [targetSave('CON', 'WIS')],
        },
      ],
    },
    'monk-superior-defense': {
      actions: [
        {
          key: 'superior-defense',
          activation: 'free',
          costs: spends('focus-points', 3),
          steps: [minutes('superior-defense', 1)],
        },
      ],
    },
    'warrior-of-the-open-hand-wholeness-of-body': {
      actions: [
        {
          key: 'wholeness-of-body',
          activation: 'bonus_action',
          costs: spends('wholeness-of-body'),
          steps: [
            {
              kind: 'heal',
              target: 'self',
              bonus: { kind: 'ability_modifier', ability: 'WIS' },
              ...growing({ 6: '1d8', 11: '1d10', 17: '1d12' }),
            },
          ],
        },
      ],
    },
    'warrior-of-the-open-hand-quivering-palm': {
      actions: [
        {
          key: 'quivering-palm-set',
          name: s.palmSet,
          activation: 'free',
          costs: spends('focus-points', 4),
          steps: [note(s.palmSetText)],
        },
        {
          key: 'quivering-palm-end',
          name: s.palmEnd,
          activation: 'action',
          note: s.palmEndNote,
          steps: [
            targetSave('CON', 'WIS'),
            { kind: 'damage', dice: '10d12', type: 'force' },
          ],
        },
      ],
    },
  };
}

function paladin(s) {
  return {
    'paladin-abjure-foes': {
      actions: [
        {
          key: 'abjure-foes',
          activation: 'action',
          note: s.abjureNote,
          costs: spends('paladin-channel-divinity'),
          steps: [targetSave('WIS', 'CHA')],
        },
      ],
    },
    'paladin-radiant-strikes': always('radiant-strikes', {
      rollModifiers: [
        {
          scope: 'weapon_damage',
          kind: 'dice',
          dice: '1d8',
          damageType: 'radiant',
          weaponRange: 'melee',
        },
      ],
    }),
    'oath-of-devotion-sacred-weapon': {
      actions: [
        {
          key: 'sacred-weapon',
          activation: 'free',
          costs: spends('paladin-channel-divinity'),
          steps: [minutes('sacred-weapon', 10)],
        },
      ],
    },
  };
}

function rogueAndRanger(s) {
  return {
    'rogue-sneak-attack': {
      actions: [
        {
          key: 'sneak-attack',
          activation: 'free',
          note: s.onceNote,
          steps: [{ kind: 'damage', ...growing(SNEAK_ATTACK) }],
        },
      ],
    },
    'rogue-reliable-talent': always(
      'reliable-talent',
      trait('proficient_check_minimum', { amount: 10 }),
    ),
    'ranger-foe-slayer': always(
      'foe-slayer',
      trait('spell_die', { amount: 10, spell: 'hunters-mark' }),
    ),
  };
}

function warlock(s) {
  return {
    'warlock-eldritch-invocations': {
      actions: [
        {
          key: 'eldritch-smite',
          name: null,
          invocation: 'eldritch-smite',
          activation: 'free',
          note: s.smiteNote,
          costs: [{ kind: 'spell_slot', level: 1, pool: 'pact' }],
          steps: [{ kind: 'damage', type: 'force', ...growing({ 5: '4d8', 7: '5d8', 9: '6d8' }) }],
        },
        {
          key: 'lifedrinker',
          name: null,
          invocation: 'lifedrinker',
          activation: 'free',
          note: s.drinkerNote,
          steps: [{ kind: 'damage', dice: '1d6', types: ['necrotic', 'psychic', 'radiant'] }],
        },
        {
          key: 'lifedrinker-healing',
          name: s.drinkerHeal,
          invocation: 'lifedrinker',
          activation: 'free',
          note: s.drinkerHealNote,
          steps: [
            {
              kind: 'heal',
              dice: 'HIT_DIE',
              target: 'self',
              bonus: { kind: 'ability_modifier', ability: 'CON' },
            },
          ],
        },
      ],
    },
    'fiend-patron-dark-one-s-blessing': {
      actions: [
        {
          key: 'dark-ones-blessing',
          activation: 'free',
          steps: [ownTempHp({ kind: 'class_level', class: 'warlock', plusAbility: 'CHA' })],
        },
      ],
    },
  };
}

function species(s) {
  const window = (key, activation, amount = 10) => ({
    level: 5,
    actions: [{ key, activation, costs: spends(key), steps: [minutes(key, amount)] }],
  });
  return {
    'gnome-gnomish-cunning': always('gnomish-cunning', {
      rollModifiers: ['INT', 'WIS', 'CHA'].map((ability) => ({
        scope: 'save',
        kind: 'advantage',
        ability,
      })),
    }),
    'halfling-luck': always('halfling-luck', trait('reroll_ones')),
    'human-resourceful': always('resourceful', trait('long_rest_inspiration')),
    'dragonborn-draconic-flight': window('dragonborn-draconic-flight', 'bonus_action'),
    'goliath-large-form': window('goliath-large-form', 'bonus_action'),
    'dwarf-stonecunning': {
      ...window('dwarf-stonecunning', 'bonus_action'),
      level: null,
    },
    'orc-adrenaline-rush': {
      actions: [
        {
          key: 'orc-adrenaline-rush',
          activation: 'bonus_action',
          note: s.rushNote,
          costs: spends('orc-adrenaline-rush'),
          steps: [ownTempHp({ kind: 'proficiency_bonus' })],
        },
      ],
    },
    'orc-relentless-endurance': {
      actions: [
        {
          key: 'orc-relentless-endurance',
          activation: 'free',
          whenDown: true,
          costs: spends('orc-relentless-endurance'),
          steps: [{ kind: 'heal', dice: '1', target: 'self' }],
        },
      ],
    },
  };
}

function featureRules(s) {
  return {
    ...barbarian(s),
    ...bard(s),
    ...cleric(s),
    ...druid(s),
    ...fighter(s),
    ...monk(s),
    ...paladin(s),
    ...rogueAndRanger(s),
    ...warlock(s),
    ...species(s),
  };
}

const FEAT_RULES = {
  'savage-attacker': always('savage-attacker', {
    rollModifiers: [{ scope: 'weapon_damage', kind: 'reroll_higher', limit: 'turn' }],
  }),
  'boon-of-spell-recall': always('spell-recall', trait('spell_recall')),
  'boon-of-fate': {
    resources: [
      {
        key: 'boon-of-fate',
        max: [{ kind: 'constant', amount: 1 }],
        useDice: '2d4',
        recovery: [{ event: 'initiative' }, { event: 'short_rest' }, { event: 'long_rest' }],
      },
    ],
  },
};

const sense = (kind, rangeFeet) => ({ senses: [{ kind, rangeFeet }] });
const castsFree = (spell, more = {}) => ({ freeSpells: [{ spell, interval: 'at_will', ...more }] });

const INVOCATION_RULES = {
  'armor-of-shadows': castsFree('mage-armor'),
  'ascendant-step': castsFree('levitate'),
  'devils-sight': always('devils-sight', sense('magical_darkness', 120)),
  'devouring-blade': always('devouring-blade', trait('pact_weapon_attacks', { amount: 3 })),
  'eldritch-mind': always('eldritch-mind', trait('concentration_advantage')),
  'fiendish-vigor': castsFree('false-life', { maximumDice: true }),
  'gift-of-the-depths': {
    ...always('gift-of-the-depths', { speeds: [{ kind: 'swim', speedDelta: 0 }] }),
    resources: [
      {
        key: 'gift-of-the-depths',
        max: [{ kind: 'constant', amount: 1 }],
        recovery: [{ event: 'long_rest' }],
      },
    ],
    freeSpells: [
      { spell: 'water-breathing', interval: 'long_rest', resource: 'gift-of-the-depths' },
    ],
  },
  'mask-of-many-faces': castsFree('disguise-self'),
  'master-of-myriad-forms': castsFree('alter-self'),
  'misty-visions': castsFree('silent-image'),
  'one-with-shadows': castsFree('invisibility'),
  'otherworldly-leap': castsFree('jump'),
  'pact-of-the-blade': always('pact-of-the-blade', trait('pact_weapon')),
  'thirsting-blade': always('thirsting-blade', trait('pact_weapon_attacks', { amount: 2 })),
  'visions-of-distant-realms': castsFree('arcane-eye'),
  'whispers-of-the-grave': castsFree('speak-with-dead'),
  'witch-sight': always('witch-sight', sense('truesight', 30)),
};

/** Pools that come back when Initiative is rolled, up to a number of uses. */
const INITIATIVE = {
  'bard-bardic-inspiration': { event: 'initiative', fromLevel: 18, upTo: 2 },
  'monk-monks-focus': { event: 'initiative', fromLevel: 15, upTo: 4 },
  'druid-wild-shape': { event: 'initiative', fromLevel: 20, upTo: 1 },
};

/** The effects a button opens for a while, under the name of its feature. */
const WINDOWS = {
  'barbarian-reckless-attack': passive('reckless-attack', null, {
    rollModifiers: [{ scope: 'weapon_attack', kind: 'advantage', ability: 'STR' }],
  }),
  'monk-superior-defense': passive('superior-defense', null, {
    damageModifiers: DAMAGE_TYPES.filter((type) => type !== 'force').map((damageType) => ({
      damageType,
      relation: 'resistant',
    })),
  }),
  'oath-of-devotion-sacred-weapon': passive('sacred-weapon', null, {
    rollModifiers: [
      { scope: 'weapon_attack', kind: 'ability', basis: 'CHA', minAmount: 1, weaponRange: 'melee' },
    ],
  }),
  'oath-of-devotion-holy-nimbus': passive('holy-nimbus', null, {}),
  'dragonborn-draconic-flight': passive('dragonborn-draconic-flight', null, {
    speeds: [{ kind: 'fly', speedDelta: 0 }],
  }),
  'goliath-large-form': passive('goliath-large-form', null, {
    rollModifiers: [{ scope: 'ability_check', kind: 'advantage', ability: 'STR' }],
    speed: { speedDelta: 10 },
  }),
  'dwarf-stonecunning': passive('dwarf-stonecunning', null, sense('tremorsense', 60)),
};

/** Fills in the owner's name wherever a row was written without one. */
function nameAfter(owner) {
  for (const row of [...(owner.actions ?? []), ...(owner.resources ?? [])]) row.name ??= owner.name;
}

function openWindow(pack, feature, s) {
  const window = WINDOWS[feature.key];
  if (window === undefined) return;
  const effect = { ...structuredClone(window), name: feature.name };
  if (effect.key === 'sacred-weapon') effect.rollModifiers[0].triggerText = s.sacredTrigger;
  pack.effects = [...pack.effects.filter((entry) => entry.key !== effect.key), effect];
}

function addInitiativeRecovery(feature) {
  const recovery = INITIATIVE[feature.key];
  if (recovery === undefined) return;
  const [pool] = feature.resources;
  pool.recovery = [...pool.recovery.filter((entry) => entry.event !== 'initiative'), recovery];
}

/** Rows added beside the ones a feature already ships. */
function extendActions(feature) {
  if (feature.key === 'fighter-second-wind') feature.actions[0].steps[0].target = 'self';
  if (feature.key === 'fiend-patron-dark-one-s-own-luck') feature.resources[0].useDice = '1d10';
  if (feature.key === 'fiend-patron-hurl-through-hell') {
    const [restore] = feature.actions;
    restore.costs = [{ kind: 'spell_slot', level: 1, pool: 'pact' }];
    restore.steps = [{ kind: 'regain', resource: 'hurl-through-hell', amount: 1 }];
  }
  if (feature.key === 'warlock-magical-cunning') {
    const [half] = feature.actions;
    half.maxLevel = 19;
    const all = {
      ...half,
      key: 'magical-cunning-all',
      minLevel: 20,
      slotRestore: { pool: 'pact', budgetKind: 'all' },
    };
    delete all.maxLevel;
    feature.actions = [half, all];
  }
  if (feature.key === 'oath-of-devotion-holy-nimbus') {
    const use = {
      key: 'holy-nimbus',
      name: feature.name,
      activation: 'bonus_action',
      costs: spends('holy-nimbus'),
      steps: [minutes('holy-nimbus', 10)],
    };
    feature.actions = [use, ...feature.actions.filter((action) => action.key !== use.key)];
  }
}

function applyInvocations(pack) {
  const names = new Map(pack.invocations.map((invocation) => [invocation.key, invocation.name]));
  for (const invocation of pack.invocations) {
    setRules(invocation, structuredClone(INVOCATION_RULES[invocation.key]));
    nameAfter(invocation);
  }
  return names;
}

export function applySrdSheetRules(pack, locale) {
  const s = STRINGS[locale] ?? STRINGS.en;
  const invocationNames = applyInvocations(pack);
  const rules = featureRules(s);
  eachFeature(pack, (feature) => {
    setRules(feature, rules[feature.key]);
    for (const action of feature.actions ?? []) {
      if (action.invocation) action.name ??= invocationNames.get(action.invocation);
    }
    extendActions(feature);
    nameAfter(feature);
    openWindow(pack, feature, s);
    addInitiativeRecovery(feature);
  });
  for (const feat of pack.feats) {
    setRules(feat, structuredClone(FEAT_RULES[feat.key]));
    nameAfter(feat);
  }
}
