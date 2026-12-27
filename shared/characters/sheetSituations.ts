import type { AbilityCode, ArmourType, Ref } from '../models/ContentPack';
import type { ArmourChoice } from '../models/Character';
import type {
  EffectRollScope,
  SheetData,
  SheetEffect,
  SheetEffectRollModifier,
} from '../models/Sheet';
import { CONDITION_NAMES, codeOf } from './sheetText';

type SituationRoll = Pick<SheetEffectRollModifier, 'scope' | 'kind'> &
  Partial<Pick<SheetEffectRollModifier, 'ability' | 'skill'>>;

/** What each condition does to the character's own rolls. Attacks against the
 *  character are the other side's to roll. */
const CONDITION_ROLLS: Readonly<Record<string, readonly SituationRoll[] | undefined>> = {
  blinded: [{ scope: 'attack_roll', kind: 'disadvantage' }],
  frightened: [
    { scope: 'ability_check', kind: 'disadvantage' },
    { scope: 'attack_roll', kind: 'disadvantage' },
  ],
  grappled: [{ scope: 'attack_roll', kind: 'disadvantage' }],
  incapacitated: [{ scope: 'initiative', kind: 'disadvantage' }],
  invisible: [
    { scope: 'initiative', kind: 'advantage' },
    { scope: 'attack_roll', kind: 'advantage' },
  ],
  paralyzed: helpless(),
  petrified: helpless(),
  poisoned: [
    { scope: 'ability_check', kind: 'disadvantage' },
    { scope: 'attack_roll', kind: 'disadvantage' },
  ],
  prone: [{ scope: 'attack_roll', kind: 'disadvantage' }],
  restrained: [
    { scope: 'attack_roll', kind: 'disadvantage' },
    { scope: 'save', ability: 'DEX', kind: 'disadvantage' },
  ],
  stunned: helpless(),
  unconscious: [...helpless(), { scope: 'attack_roll', kind: 'disadvantage' }],
};

/** Conditions whose text reads "Your Speed is 0 and can't increase." */
const SPEED_ZERO = new Set([
  'grappled',
  'paralyzed',
  'petrified',
  'restrained',
  'unconscious',
]);

/** Heavy armour slows a wearer below its Strength score by this much. */
const ARMOUR_SPEED_LOSS = 10;

/** An Incapacitated condition that also fails Strength and Dexterity saves. */
function helpless(): SituationRoll[] {
  return [
    { scope: 'initiative', kind: 'disadvantage' },
    { scope: 'save', ability: 'STR', kind: 'auto_fail' },
    { scope: 'save', ability: 'DEX', kind: 'auto_fail' },
  ];
}

/** What worn armour and current conditions do, stated as effects, so every
 *  roll, prompt and tile reads them the way it reads any other effect. */
export function situationEffects(sheet: SheetData): SheetEffect[] {
  return [...conditionEffects(sheet), ...armourEffects(sheet)];
}

export function speedIsZero(sheet: SheetData): boolean {
  return sheet.conditions.some((entry) => SPEED_ZERO.has(codeOf(entry.condition)));
}

/** The feet lost to armour the wearer is not strong enough for. */
export function armourSpeedPenalty(sheet: SheetData, strength: number): number {
  const tooHeavy = wornArmour(sheet).some(({ armour }) => strength < (armour.strength ?? 0));
  if (tooHeavy) return ARMOUR_SPEED_LOSS;
  return 0;
}

function conditionEffects(sheet: SheetData): SheetEffect[] {
  const effects: SheetEffect[] = [];
  for (const { condition } of sheet.conditions) {
    const code = codeOf(condition);
    const rolls = CONDITION_ROLLS[code];
    if (rolls === undefined) continue;
    effects.push({
      ...situation(condition, code, rolls),
      nameKey: CONDITION_NAMES[code],
    });
  }
  return effects;
}

function armourEffects(sheet: SheetData): SheetEffect[] {
  const trained = new Set<ArmourType>(sheet.training.armourTypes);
  const effects: SheetEffect[] = [];
  for (const { ref, name, armour } of wornArmour(sheet)) {
    const rolls: SituationRoll[] = [];
    if (armour.stealthDisadvantage) {
      rolls.push({
        scope: 'skill_check',
        ability: 'DEX',
        skill: 'stealth',
        kind: 'disadvantage',
      });
    }
    if (!trained.has(armour.type)) rolls.push(...untrainedRolls());
    if (rolls.length > 0) effects.push(situation(ref, name, rolls));
  }
  return effects;
}

/** Armour without training: Disadvantage on every D20 Test that involves
 *  Strength or Dexterity. */
function untrainedRolls(): SituationRoll[] {
  const scopes: EffectRollScope[] = ['ability_check', 'save', 'attack_roll'];
  const abilities: AbilityCode[] = ['STR', 'DEX'];
  return scopes.flatMap((scope) =>
    abilities.map((ability): SituationRoll => ({ scope, ability, kind: 'disadvantage' })),
  );
}

/** The Light, Medium and Heavy armour the character has on. */
function wornArmour(sheet: SheetData): { ref: Ref; name: string; armour: ArmourChoice }[] {
  const worn: { ref: Ref; name: string; armour: ArmourChoice }[] = [];
  for (const carried of sheet.character.items) {
    if (!carried.equipped) continue;
    const item = sheet.items.find((entry) => entry.ref === carried.item);
    const armour = item?.armour;
    if (item === undefined || armour === null || armour === undefined) continue;
    if (armour.type === 'shield') continue;
    worn.push({ ref: item.ref, name: item.name, armour });
  }
  return worn;
}

function situation(ref: Ref, name: string, rolls: readonly SituationRoll[]): SheetEffect {
  return {
    ref: `situation:${ref}`,
    source: ref,
    name,
    speeds: [],
    senses: [],
    abilityModifiers: [],
    armourClass: null,
    rollModifiers: rolls.map((roll) => ({
      id: 0,
      scope: roll.scope,
      ability: roll.ability ?? null,
      kind: roll.kind,
      amount: 0,
      dice: null,
      damageType: null,
      trigger: null,
      basis: null,
      multiplier: { numerator: 1, denominator: 1 },
      when: null,
      limit: 'none',
      ...(roll.skill === undefined ? {} : { skill: roll.skill }),
    })),
    requiresActive: false,
    critThreshold: null,
    weaponProperties: [],
    conditionModifiers: [],
    damageModifiers: [],
    saveProficiencies: [],
    actionOverrides: [],
    extraActions: 0,
    hpMaxBonus: 0,
    recharge: null,
  };
}
