// Mechanical automation for the shipped SRD pack: the API text alone leaves
// formulas, resistances and actions in prose. Applied by both generators and
// by a one-off patch of the committed JSON.
const SPEED = (speedDelta, byLevel) => ({ speedDelta, ...(byLevel ? { byLevel } : {}) });

const EFFECTS = {
  'barbarian-unarmored-defense': [{
    key: 'barbarian-unarmored-defense-ac',
    name: 'Unarmored Defense',
    baseValue: 10,
    armourClass: {
      kind: 'formula',
      base: 10,
      abilities: ['DEX', 'CON'],
      requiresNoArmour: true,
      requiresNoShield: false,
    },
  }],
  'monk-unarmored-defense': [{
    key: 'monk-unarmored-defense-ac',
    name: 'Unarmored Defense',
    baseValue: 10,
    armourClass: {
      kind: 'formula',
      base: 10,
      abilities: ['DEX', 'WIS'],
      requiresNoArmour: true,
      requiresNoShield: true,
    },
  }],
  'bard-jack-of-all-trades': [{
    key: 'bard-jack-of-all-trades-half-proficiency',
    name: 'Jack of All Trades',
    baseValue: 0,
    rollModifiers: [{
      scope: 'ability_check',
      kind: 'proficiency',
      multiplier: { numerator: 1, denominator: 2 },
      when: { kind: 'not_proficient' },
    }],
  }],
  'barbarian-fast-movement': [{
    key: 'barbarian-fast-movement-speed',
    name: 'Fast Movement',
    baseValue: 0,
    speed: SPEED(10),
  }],
  'monk-unarmored-movement': [{
    key: 'monk-unarmored-movement-speed',
    name: 'Unarmored Movement',
    baseValue: 0,
    speed: SPEED(10, [
      { level: 2, speedDelta: 10 },
      { level: 6, speedDelta: 15 },
      { level: 10, speedDelta: 20 },
      { level: 14, speedDelta: 25 },
    ]),
  }],
  'rogue-cunning-action': [{
    key: 'rogue-cunning-action-economy',
    name: 'Cunning Action',
    baseValue: 0,
    actionOverrides: [
      { action: 'dash', activation: 'bonus_action' },
      { action: 'disengage', activation: 'bonus_action' },
      { action: 'hide', activation: 'bonus_action' },
    ],
  }],
  'thief-fast-hands': [{
    key: 'thief-fast-hands-economy',
    name: 'Fast Hands',
    baseValue: 0,
    actionOverrides: [{ action: 'utilize', activation: 'bonus_action' }],
  }],
  'champion-improved-critical': [{
    key: 'champion-improved-critical-threshold',
    name: 'Improved Critical',
    baseValue: 0,
    crit: { threshold: 19 },
  }],
  'champion-superior-critical': [{
    key: 'champion-superior-critical-threshold',
    name: 'Superior Critical',
    baseValue: 0,
    crit: { threshold: 18 },
  }],
};

const ACTIONS = {
  'barbarian-rage': [{
    key: 'barbarian-rage-use',
    name: 'Rage',
    activation: 'bonus_action',
    costs: [{ kind: 'resource', resource: 'rage', amount: 1 }],
    steps: [{
      kind: 'apply_effect',
      name: 'Rage',
      effect: 'rage',
      duration: { kind: 'minutes', amount: 1, expiresOn: 'turn_end' },
    }],
  }],
  'fighter-action-surge': [{
    key: 'fighter-action-surge-use',
    name: 'Action Surge',
    activation: 'free',
    costs: [{ kind: 'resource', resource: 'action-surge', amount: 1 }],
    steps: [{
      kind: 'apply_effect',
      name: 'Action Surge',
      effect: 'action-surge',
      duration: { kind: 'rounds', amount: 1, expiresOn: 'turn_end' },
    }],
  }],
  'fighter-indomitable': [{
    key: 'fighter-indomitable-reroll',
    name: 'Indomitable',
    activation: 'reaction',
    costs: [{ kind: 'resource', resource: 'indomitable', amount: 1 }],
    reroll: { trigger: 'save_failed', bonusKind: 'class_level', class: 'fighter' },
  }],
  'monk-deflect-attacks': [{
    key: 'monk-deflect-attacks-reaction',
    name: 'Deflect Attacks',
    activation: 'reaction',
    mitigation: { trigger: 'hit', operation: 'reduce', dice: '1d10', ability: 'DEX', class: 'monk' },
  }],
  'monk-slow-fall': [{
    key: 'monk-slow-fall-reaction',
    name: 'Slow Fall',
    activation: 'reaction',
    mitigation: { trigger: 'fall', operation: 'reduce', class: 'monk', multiplier: 5 },
  }],
  'rogue-uncanny-dodge': [{
    key: 'rogue-uncanny-dodge-reaction',
    name: 'Uncanny Dodge',
    activation: 'reaction',
    mitigation: { trigger: 'hit', operation: 'half' },
  }],
};

const RESOURCES = {
  'fighter-indomitable': [{
    key: 'indomitable',
    name: 'Indomitable',
    max: [],
    maxByLevel: [
      { level: 9, max: 1 },
      { level: 13, max: 2 },
      { level: 17, max: 3 },
    ],
    recovery: [{ event: 'long_rest' }],
  }],
};

const MONK_FOCUS_OPTIONS = [
  { key: 'monk-monks-focus-flurry-of-blows', name: 'Flurry of Blows', description: 'Spend 1 Focus Point to make two Unarmed Strikes as a Bonus Action.' },
  { key: 'monk-monks-focus-patient-defense', name: 'Patient Defense', description: 'Take the Disengage action as a Bonus Action; spend 1 Focus Point to also take Dodge.' },
  { key: 'monk-monks-focus-step-of-the-wind', name: 'Step of the Wind', description: 'Take the Dash action as a Bonus Action; spend 1 Focus Point to also Disengage and double your jump distance.' },
];

const TOP_LEVEL_EFFECTS = [
  {
    key: 'action-surge',
    name: 'Action Surge',
    baseValue: 0,
    extraActions: 1,
  },
  {
    key: 'rage',
    name: 'Rage',
    baseValue: 0,
    damageModifiers: [
      { damageType: 'bludgeoning', relation: 'resistant' },
      { damageType: 'piercing', relation: 'resistant' },
      { damageType: 'slashing', relation: 'resistant' },
    ],
    rollModifiers: [{
      scope: 'weapon_damage',
      kind: 'flat',
      amount: 2,
      byLevel: [
        { level: 1, amount: 2 },
        { level: 9, amount: 3 },
        { level: 16, amount: 4 },
      ],
      triggerText: 'Strength-based attacks only',
    }],
  },
];

function visit(features, onFeature) {
  for (const feature of features ?? []) {
    onFeature(feature);
    visit(feature.options, onFeature);
  }
}

export function applySrdAutomation(pack) {
  const effectKeys = new Set((pack.effects ?? []).map((effect) => effect.key));
  for (const effect of TOP_LEVEL_EFFECTS) {
    if (!effectKeys.has(effect.key)) {
      pack.effects = [...(pack.effects ?? []), effect];
      effectKeys.add(effect.key);
    }
  }

  const handle = (feature) => {
    const effects = EFFECTS[feature.key];
    if (effects && !(feature.effects ?? []).length) feature.effects = effects;
    const actions = ACTIONS[feature.key];
    if (actions && !(feature.actions ?? []).length) feature.actions = actions;
    const resources = RESOURCES[feature.key];
    if (resources && !(feature.resources ?? []).length) feature.resources = resources;
    if (feature.key === 'monk-monks-focus' && !(feature.options ?? []).length) {
      feature.options = MONK_FOCUS_OPTIONS.map((option) => ({
        ...option,
        level: feature.level ?? 2,
      }));
    }
  };

  for (const cls of pack.classes ?? []) {
    visit(cls.features, handle);
    for (const sub of cls.subclasses ?? []) visit(sub.features, handle);
  }
  return pack;
}
