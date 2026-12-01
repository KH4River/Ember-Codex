import type { Character } from '../models/Character';
import type { AbilityCode, MasteryProperty, Ref } from '../models/ContentPack';
import type {
  ActionCost,
  ActionDetail,
  ActionStep,
  AttackProficiency,
  SheetClassContent,
  SheetEffect,
  SheetItemContent,
  SheetSpellContent,
  SheetSpellDamage,
  SheetSpellScaling,
  SheetTraining,
  SheetWeaponContent,
} from '../models/Sheet';
import { abilityModifier, effectiveAbilityScore } from './derive';

/** What every character can do, derived from the rules and the equip list.
 *  Nothing here names a class, a weapon or a spell: a pack's weapon and a
 *  homebrew plasma rifle take the same path, and a class only supplies the
 *  attacks-per-action table. The sheet composes these with the pack actions
 *  `readActions` returns. */

export interface ClassAttackCount {
  class: Ref;
  level: number;
  attacks: number;
}

export interface ActionInput {
  character: Character;
  /** The content rows for the carried items. */
  items: readonly SheetItemContent[];
  /** The spells the character holds, one row per class that granted them. */
  spells: readonly SheetSpellContent[];
  /** The character's own classes, for the casting ability and slot pool. */
  classes: readonly SheetClassContent[];
  training: SheetTraining;
  attackCounts: readonly ClassAttackCount[];
  proficiencyBonus: number;
  /** The owned effects, so an ability modifier reaches the attack ability. */
  effects?: readonly SheetEffect[];
}

/** The character owns the core actions, not a pack. */
const CORE: Ref = 'core';

interface StandardDefinition {
  key: string;
  name: string;
  activation: ActionDetail['activation'];
  note: string;
}

const STANDARD_ACTIONS: readonly StandardDefinition[] = [
  {
    key: 'dash',
    name: 'Dash',
    activation: 'action',
    note: 'Gain extra movement equal to your Speed for this turn.',
  },
  {
    key: 'disengage',
    name: 'Disengage',
    activation: 'action',
    note: 'Your movement does not provoke Opportunity Attacks this turn.',
  },
  {
    key: 'dodge',
    name: 'Dodge',
    activation: 'action',
    note: 'Attacks against you have Disadvantage; you have Advantage on DEX saves.',
  },
  {
    key: 'help',
    name: 'Help',
    activation: 'action',
    note: 'Give an ally Advantage on a check or an attack roll.',
  },
  {
    key: 'hide',
    name: 'Hide',
    activation: 'action',
    note: 'Make a DC 15 DEX (Stealth) check to become Invisible.',
  },
  {
    key: 'influence',
    name: 'Influence',
    activation: 'action',
    note: 'Make a CHA check to change a creature’s attitude.',
  },
  {
    key: 'ready',
    name: 'Ready',
    activation: 'action',
    note: 'Prepare an action for a trigger; it costs your Reaction.',
  },
  {
    key: 'search',
    name: 'Search',
    activation: 'action',
    note: 'Make a WIS check to find something hidden.',
  },
  {
    key: 'study',
    name: 'Study',
    activation: 'action',
    note: 'Make an INT check to recall or deduce something.',
  },
  {
    key: 'utilize',
    name: 'Utilize',
    activation: 'action',
    note: 'Use an object; make a check if the outcome is uncertain.',
  },
  {
    key: 'opportunity',
    name: 'Opportunity Attack',
    activation: 'reaction',
    note: 'Make one melee attack when a creature leaves your reach.',
  },
];

const MASTERY_NAMES: Record<MasteryProperty, string> = {
  cleave: 'Cleave',
  graze: 'Graze',
  nick: 'Nick',
  push: 'Push',
  sap: 'Sap',
  slow: 'Slow',
  topple: 'Topple',
  vex: 'Vex',
};

const MASTERY_NOTES: Record<MasteryProperty, string> = {
  cleave: 'On a hit, a second creature within 5 feet takes the damage roll’s damage.',
  graze: 'On a miss, deal damage equal to your ability modifier.',
  nick: 'The extra Light attack is part of the Attack action, not a Bonus Action.',
  push: 'On a hit, push the target up to 10 feet away.',
  sap: 'On a hit, the target has Disadvantage on its next attack roll.',
  slow: 'On a hit, reduce the target’s Speed by 10 feet until your next turn.',
  topple: 'On a hit, the target saves (CON) or falls Prone.',
  vex: 'On a hit, your next attack against that target has Advantage.',
};

export function deriveActions(input: ActionInput): ActionDetail[] {
  return [
    ...standardActions(),
    ...unarmedActions(input),
    ...weaponActions(input),
    ...spellActions(input),
  ];
}

/** Steps that roll dice or put something on the table. A note is the only
 *  step that does neither, so a row of notes is a mention. */
const ROLLING_STEPS: ReadonlySet<ActionStep['kind']> = new Set([
  'attack',
  'damage',
  'heal',
  'save',
  'check',
  'apply_effect',
]);

export function actionProducesRoll(action: ActionDetail): boolean {
  return action.steps.some((step) => ROLLING_STEPS.has(step.kind));
}

/** An action earns its own row when it rolls something or spends something.
 *  Dash, Dodge and the other log-only standard actions do not: eleven rows of
 *  buttons that only write a note bury the two rows the player presses. */
export function actionNeedsRow(action: ActionDetail): boolean {
  if (actionProducesRoll(action)) return true;
  if (action.costs.length > 0) return true;
  return action.steps.some((step) => step.kind === 'spend' || step.kind === 'regain');
}

function standardActions(): ActionDetail[] {
  return STANDARD_ACTIONS.map((entry) => ({
    ref: `${CORE}/${entry.key}`,
    key: entry.key,
    name: entry.name,
    source: 'core',
    group: 'standard',
    activation: entry.activation,
    note: null,
    ownerKind: 'character',
    owner: CORE,
    costs: [],
    steps: [noteStep(entry.note)],
  }));
}

/** Always available, even with no items: the damage option, grapple and shove. */
function unarmedActions(input: ActionInput): ActionDetail[] {
  const strength = modifierOf(input.character, 'STR', input.effects ?? []);
  const dc = 8 + strength + input.proficiencyBonus;
  return [
    {
      ref: `${CORE}/unarmed-strike`,
      key: 'unarmed-strike',
      name: 'Unarmed Strike',
      source: 'unarmed',
      group: 'attack',
      activation: 'action',
      note: null,
      ownerKind: 'character',
      owner: CORE,
      costs: [],
      attacks: attacksPerAction(input),
      steps: [
        attackStep({
          ability: 'STR',
          proficiency: 'weapon',
          damageDice: '1',
          damageType: 'bludgeoning',
          damageBonus: strength,
          label: 'Damage',
        }),
        noteStep(`Grapple: the target makes a STR or DEX save against DC ${dc}.`),
        noteStep(`Shove: the target makes a STR or DEX save against DC ${dc}.`),
      ],
    },
  ];
}

function weaponActions(input: ActionInput): ActionDetail[] {
  const actions: ActionDetail[] = [];
  const light: { item: SheetItemContent; weapon: SheetWeaponContent }[] = [];
  for (const carried of input.character.items) {
    if (!carried.equipped) continue;
    const item = input.items.find((entry) => entry.ref === carried.item);
    if (item === undefined || item.weapon === null) continue;
    actions.push(weaponAction(input, item, item.weapon));
    if (item.weapon.properties.includes('light')) light.push({ item, weapon: item.weapon });
  }
  for (const entry of light.slice(1)) {
    actions.push(offHandAction(input, entry.item, entry.weapon));
  }
  return actions;
}

function weaponAction(
  input: ActionInput,
  item: SheetItemContent,
  weapon: SheetWeaponContent,
): ActionDetail {
  const ability = attackAbility(weapon, input.character, input.effects ?? []);
  const modifier = modifierOf(input.character, ability, input.effects ?? []);
  const trained = input.training.weaponCategories.includes(weapon.category);
  const steps = [
    attackStep({
      ability,
      proficiency: trained ? 'weapon' : 'none',
      bonus: weapon.attackBonus,
      damageDice: weapon.damageDice,
      damageType: weapon.damageType,
      damageBonus: modifier + weapon.damageBonus,
      label: 'Attack',
    }),
  ];
  if (weapon.versatileDice !== null) {
    steps.push(
      attackStep({
        ability,
        proficiency: trained ? 'weapon' : 'none',
        bonus: weapon.attackBonus,
        damageDice: weapon.versatileDice,
        damageType: weapon.damageType,
        damageBonus: modifier + weapon.damageBonus,
        label: 'Two-handed',
      }),
    );
  }
  return {
    ref: `weapon:${item.ref}`,
    key: item.ref,
    name: item.name,
    source: 'weapon',
    group: 'attack',
    activation: 'action',
    note: weaponNote(input, item, weapon, ability),
    ownerKind: 'item',
    owner: item.ref,
    costs: [],
    attacks: attacksPerAction(input),
    ammunition: weapon.ammunition,
    steps,
  };
}

/** Two light weapons give one Bonus Action attack that drops the ability
 *  modifier unless it is negative. */
function offHandAction(
  input: ActionInput,
  item: SheetItemContent,
  weapon: SheetWeaponContent,
): ActionDetail {
  const ability = attackAbility(weapon, input.character, input.effects ?? []);
  const modifier = modifierOf(input.character, ability, input.effects ?? []);
  const trained = input.training.weaponCategories.includes(weapon.category);
  return {
    ref: `offhand:${item.ref}`,
    key: item.ref,
    name: `${item.name} (off-hand)`,
    source: 'weapon',
    group: 'attack',
    activation: 'bonus_action',
    note: 'The off-hand attack adds no ability modifier to damage unless it is negative.',
    ownerKind: 'item',
    owner: item.ref,
    costs: [],
    steps: [
      attackStep({
        ability,
        proficiency: trained ? 'weapon' : 'none',
        bonus: weapon.attackBonus,
        damageDice: weapon.damageDice,
        damageType: weapon.damageType,
        damageBonus: Math.min(0, modifier) + weapon.damageBonus,
        label: 'Off-hand',
      }),
    ],
  };
}

/** A ranged weapon uses DEX; a finesse weapon the better of STR and DEX. A
 *  thrown melee weapon keeps its melee modifier. */
function attackAbility(
  weapon: SheetWeaponContent,
  character: Character,
  effects: readonly SheetEffect[],
): AbilityCode {
  if (weapon.category === 'simple_ranged' || weapon.category === 'martial_ranged') {
    return 'DEX';
  }
  if (weapon.properties.includes('finesse')) {
    if (modifierOf(character, 'DEX', effects) >= modifierOf(character, 'STR', effects)) {
      return 'DEX';
    }
    return 'STR';
  }
  return 'STR';
}

function modifierOf(
  character: Character,
  ability: AbilityCode,
  effects: readonly SheetEffect[],
): number {
  return abilityModifier(effectiveAbilityScore(character, ability, effects));
}

function weaponNote(
  input: ActionInput,
  item: SheetItemContent,
  weapon: SheetWeaponContent,
  ability: AbilityCode,
): string | null {
  const notes: string[] = [];
  if (
    weapon.properties.includes('heavy') &&
    effectiveAbilityScore(input.character, ability) < 13
  ) {
    notes.push('Heavy: Disadvantage while your score is below 13.');
  }
  if (weapon.properties.includes('loading')) {
    notes.push('Loading: one shot per action.');
  }
  if (weapon.ammunition !== null) {
    const ammo = input.character.items.find((entry) => entry.item === weapon.ammunition);
    if (ammo !== undefined) notes.push(`Ammunition: ${ammo.quantity} left.`);
  }
  const mastery = masteryNote(input, item, weapon);
  if (mastery !== null) notes.push(mastery);
  return notes.length === 0 ? null : notes.join(' ');
}

/** The mastery property applies only when the character picked this weapon in a
 *  weapon_mastery grant. The app shows the property; it does not apply it. */
function masteryNote(
  input: ActionInput,
  item: SheetItemContent,
  weapon: SheetWeaponContent,
): string | null {
  if (weapon.masteryProperty === null) return null;
  const chosen = input.character.grantPicks.some(
    (pick) => pick.kind === 'weapon_mastery' && pick.item === item.ref,
  );
  if (!chosen) return null;
  return `${MASTERY_NAMES[weapon.masteryProperty]}: ${MASTERY_NOTES[weapon.masteryProperty]}`;
}

/** Extra Attack does not stack across classes: the highest single-class value
 *  at the level the character holds that class. */
function attacksPerAction(input: ActionInput): number {
  let attacks = 1;
  for (const entry of input.character.classes) {
    for (const row of input.attackCounts) {
      if (row.class !== entry.class) continue;
      if (row.level > entry.level) continue;
      attacks = Math.max(attacks, row.attacks);
    }
  }
  return attacks;
}

interface AttackSpec {
  ability: AbilityCode;
  proficiency: AttackProficiency;
  bonus?: number;
  damageDice: string;
  damageType: Ref;
  damageBonus: number;
  label: string;
}

/** A spell cast is derived from its own rows: the attack and damage roll
 *  together, a save logs the DC, and a utility spell still has a Cast button
 *  that spends the slot. */
function spellActions(input: ActionInput): ActionDetail[] {
  return input.spells.map((spell) => spellAction(input, spell));
}

function spellAction(input: ActionInput, spell: SheetSpellContent): ActionDetail {
  const caster = input.classes.find((entry) => entry.ref === spell.classRef);
  const ability =
    spell.attack?.ability ??
    caster?.spellcastingAbility ??
    highestCastingAbility(input);
  const modifier = ability === null ? 0 : modifierOf(input.character, ability, input.effects ?? []);
  const dc = 8 + modifier + input.proficiencyBonus;
  const steps: ActionStep[] = [];

  if (spell.attack !== null && ability !== null) {
    const scaling = cantripScaling(spell, characterLevel(input.character));
    steps.push({
      kind: 'attack',
      label: 'Spell attack',
      ability,
      proficiency: 'spell',
      bonus: spell.attack.bonus,
      damageBonus: 0,
      dc: null,
      damage: scaling.damage.length > 0 ? scaling.damage : spell.damage,
      dice: null,
      note: null,
      duration: null,
      condition: null,
      concentration: false,
      resource: null,
      amount: null,
    });
  }
  if (spell.save !== null && ability !== null) {
    steps.push(noteStep(`Target’s ${spell.save.ability} save against DC ${dc}.`));
  }
  if (spell.attack === null) {
    for (const damage of spell.damage) {
      steps.push(damageStep(damage));
    }
  }
  if (spell.heal !== null) steps.push(healStep(spell.heal));
  if (spell.concentration) steps.push(concentrationStep(spell.name));
  if (steps.length === 0) steps.push(noteStep(`Cast ${spell.name}.`));

  const costs = spellCosts(spell, caster);
  return {
    ref: `spell:${spell.ref}:${spell.classRef ?? 'granted'}`,
    key: spell.ref,
    name: spell.name,
    source: 'spell',
    group: 'magic',
    activation: activationOf(spell.castingTime),
    note: spellNote(spell, caster, ability),
    ownerKind: 'spell',
    owner: spell.ref,
    costs,
    steps,
    slotLevel: spell.level,
    slotPool: slotPoolOf(costs),
    scaling: spell.scaling,
  };
}

function slotPoolOf(costs: readonly ActionCost[]): 'spellcasting' | 'pact' | null {
  const cost = costs.find((entry) => entry.kind === 'spell_slot');
  return cost?.pool ?? null;
}

/** The same spell cast from a chosen slot. The row keyed by that exact level
 *  replaces the damage and heal; a level the pack does not describe keeps the
 *  base effect. The log names the slot level so an upcast is visible. */
export function spellCastAt(action: ActionDetail, slotLevel: number): ActionDetail {
  if (action.source !== 'spell') return action;
  if (action.slotLevel === undefined) return action;
  if (action.slotLevel === 0) return action;

  const row = (action.scaling ?? []).find((entry) => entry.level === slotLevel);
  const steps = row === undefined ? action.steps : scaledSteps(action.steps, row);
  return {
    ...action,
    name: castName(action, slotLevel),
    costs: action.costs.map((cost) => slotCostAt(cost, slotLevel)),
    steps,
  };
}

function castName(action: ActionDetail, slotLevel: number): string {
  if (slotLevel === action.slotLevel) return action.name;
  return `${action.name} (slot level ${slotLevel})`;
}

function slotCostAt(cost: ActionCost, slotLevel: number): ActionCost {
  if (cost.kind !== 'spell_slot') return cost;
  if (cost.pool === 'pact') {
    return { ...cost, level: slotLevel, label: `Pact slot ${slotLevel}` };
  }
  return { ...cost, level: slotLevel, label: `Level ${slotLevel} slot` };
}

function scaledSteps(
  steps: readonly ActionStep[],
  row: SheetSpellScaling,
): ActionStep[] {
  let scaled = replaceDamage(steps, row.damage);
  scaled = replaceHeal(scaled, row.heal);
  if (row.note !== null) scaled.push(noteStep(row.note));
  return scaled;
}

/** An attack step carries its damage in place; a spell without an attack gets
 *  the row's damage entries as their own steps, replacing the base set. */
function replaceDamage(
  steps: readonly ActionStep[],
  damage: readonly SheetSpellDamage[],
): ActionStep[] {
  if (damage.length === 0) return [...steps];
  const hasAttack = steps.some((step) => step.kind === 'attack');
  if (hasAttack) {
    return steps.map((step) => {
      if (step.kind !== 'attack') return step;
      return { ...step, damage: [...damage] };
    });
  }
  const scaled: ActionStep[] = [];
  let inserted = false;
  for (const step of steps) {
    if (step.kind === 'damage') {
      if (inserted) continue;
      for (const entry of damage) scaled.push(damageStep(entry));
      inserted = true;
      continue;
    }
    scaled.push(step);
  }
  if (inserted) return scaled;
  for (const entry of damage) scaled.push(damageStep(entry));
  return scaled;
}

function replaceHeal(steps: ActionStep[], heal: string | null): ActionStep[] {
  if (heal === null) return steps;
  const index = steps.findIndex((step) => step.kind === 'heal');
  if (index === -1) return [...steps, healStep(heal)];
  return steps.map((step, position) => {
    if (position !== index) return step;
    return { ...step, dice: heal };
  });
}

function spellCosts(
  spell: SheetSpellContent,
  caster: SheetClassContent | undefined,
): ActionCost[] {
  if (spell.level === 0) return [];
  if (spell.granted || spell.ritual) return [];
  const pool = caster?.castingProgression === 'pact' ? 'pact' : 'spellcasting';
  const label = pool === 'pact' ? `Pact slot ${spell.level}` : `Level ${spell.level} slot`;
  return [
    {
      kind: 'spell_slot',
      label,
      resource: null,
      level: spell.level,
      amount: 1,
      pool,
    },
  ];
}

function spellNote(
  spell: SheetSpellContent,
  caster: SheetClassContent | undefined,
  ability: AbilityCode | null,
): string | null {
  const notes: string[] = [];
  if (spell.granted) notes.push('Granted: no slot is spent.');
  if (spell.ritual) notes.push('Ritual: 10 minutes, no slot.');
  if (caster === undefined && ability !== null) notes.push(`Cast with ${ability}.`);
  return notes.length === 0 ? null : notes.join(' ');
}

/** A cantrip's scaling is keyed by character level; take the highest row the
 *  character has reached. A leveled spell's scaling waits for a slot choice. */
function cantripScaling(spell: SheetSpellContent, level: number): SheetSpellScaling {
  if (spell.level !== 0) return { level: 0, damage: [], heal: null, note: null };
  let best: SheetSpellScaling | null = null;
  for (const row of spell.scaling) {
    if (row.level > level) continue;
    if (best === null || row.level > best.level) best = row;
  }
  return best ?? { level: 0, damage: [], heal: null, note: null };
}

function characterLevel(character: Character): number {
  return character.classes.reduce((sum, entry) => sum + entry.level, 0);
}

function highestCastingAbility(input: ActionInput): AbilityCode | null {
  let best: AbilityCode | null = null;
  for (const entry of input.classes) {
    if (entry.spellcastingAbility === null) continue;
    if (best === null) {
      best = entry.spellcastingAbility;
      continue;
    }
    if (
      modifierOf(input.character, entry.spellcastingAbility, input.effects ?? []) >
      modifierOf(input.character, best, input.effects ?? [])
    ) {
      best = entry.spellcastingAbility;
    }
  }
  return best;
}

function activationOf(castingTime: string): ActionDetail['activation'] {
  const text = castingTime.toLowerCase();
  if (text.includes('bonus action')) return 'bonus_action';
  if (text.includes('reaction')) return 'reaction';
  if (text.includes('action')) return 'action';
  return 'manual';
}

function damageStep(damage: SheetSpellDamage): ActionStep {
  return {
    kind: 'damage',
    label: '',
    ability: null,
    proficiency: 'none',
    bonus: 0,
    damageBonus: 0,
    dc: null,
    damage: [damage],
    dice: damage.dice,
    note: null,
    duration: null,
    condition: null,
    concentration: false,
    resource: null,
    amount: null,
  };
}

function healStep(dice: string): ActionStep {
  return {
    kind: 'heal',
    label: '',
    ability: null,
    proficiency: 'none',
    bonus: 0,
    damageBonus: 0,
    dc: null,
    damage: [],
    dice,
    note: null,
    duration: null,
    condition: null,
    concentration: false,
    resource: null,
    amount: null,
  };
}

function concentrationStep(name: string): ActionStep {
  return {
    kind: 'apply_effect',
    label: name,
    ability: null,
    proficiency: 'none',
    bonus: 0,
    damageBonus: 0,
    dc: null,
    damage: [],
    dice: null,
    note: 'Concentration',
    duration: null,
    condition: null,
    concentration: true,
    resource: null,
    amount: null,
  };
}

function attackStep(spec: AttackSpec): ActionStep {
  return {
    kind: 'attack',
    label: spec.label,
    ability: spec.ability,
    proficiency: spec.proficiency,
    bonus: spec.bonus ?? 0,
    damageBonus: spec.damageBonus,
    dc: null,
    damage: [{ dice: spec.damageDice, type: spec.damageType }],
    dice: null,
    note: null,
    duration: null,
    condition: null,
    concentration: false,
    resource: null,
    amount: null,
  };
}

function noteStep(text: string): ActionStep {
  return {
    kind: 'note',
    label: text,
    ability: null,
    proficiency: 'none',
    bonus: 0,
    damageBonus: 0,
    dc: null,
    damage: [],
    dice: null,
    note: null,
    duration: null,
    condition: null,
    concentration: false,
    resource: null,
    amount: null,
  };
}
