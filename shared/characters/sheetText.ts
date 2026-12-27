import type { MessageKey } from '../i18n/en';
import type { DisplayText } from '../i18n/messages';
import type { DeathSaveCode } from './combat';
import type { Pip } from './sheetResources';
import type { Translate } from '../packs/diagnostics';
import type { AbilityCode, ArmourType, EffectTraitKind, WeaponCategory } from '../models/ContentPack';
import type {
  ActionDetail,
  ActionStep,
  ActiveEffect,
  ResourceRecoveryEvent,
  SenseKind,
  SheetData,
  SheetEffect,
  SheetDerived,
  SheetEffectRollModifier,
  SpeedKind,
} from '../models/Sheet';
import type { CharacterCondition } from '../models/Character';
import { EXHAUSTION, exhaustionLevel } from './sheetExhaustion';

export const ABILITY_NAMES: Record<AbilityCode, MessageKey> = {
  STR: 'ability.STR',
  DEX: 'ability.DEX',
  CON: 'ability.CON',
  INT: 'ability.INT',
  WIS: 'ability.WIS',
  CHA: 'ability.CHA',
};

/** Closed vocabulary and global seed rows travel as codes, never as words, so
 *  the catalogue names them. A code it does not know keeps its own slug: a
 *  homebrew damage type or condition still reads as something. */
export const DAMAGE_NAMES: Readonly<Record<string, MessageKey | undefined>> = {
  acid: 'damage.acid',
  bludgeoning: 'damage.bludgeoning',
  cold: 'damage.cold',
  fire: 'damage.fire',
  force: 'damage.force',
  lightning: 'damage.lightning',
  necrotic: 'damage.necrotic',
  piercing: 'damage.piercing',
  poison: 'damage.poison',
  psychic: 'damage.psychic',
  radiant: 'damage.radiant',
  slashing: 'damage.slashing',
  thunder: 'damage.thunder',
  weapon: 'damage.weapon',
};

/** The type of damage added to a hit that takes the type of the weapon. */
export const WEAPON_DAMAGE = 'weapon';

export const CONDITION_NAMES: Readonly<Record<string, MessageKey | undefined>> = {
  blinded: 'condition.blinded',
  charmed: 'condition.charmed',
  deafened: 'condition.deafened',
  exhaustion: 'condition.exhaustion',
  frightened: 'condition.frightened',
  grappled: 'condition.grappled',
  incapacitated: 'condition.incapacitated',
  invisible: 'condition.invisible',
  paralyzed: 'condition.paralyzed',
  petrified: 'condition.petrified',
  poisoned: 'condition.poisoned',
  prone: 'condition.prone',
  restrained: 'condition.restrained',
  stunned: 'condition.stunned',
  unconscious: 'condition.unconscious',
};

export const WEAPON_PROPERTY_NAMES: Readonly<Record<string, MessageKey | undefined>> = {
  finesse: 'weaponProperty.finesse',
  versatile: 'weaponProperty.versatile',
  heavy: 'weaponProperty.heavy',
  light: 'weaponProperty.light',
  loading: 'weaponProperty.loading',
  reach: 'weaponProperty.reach',
  thrown: 'weaponProperty.thrown',
  two_handed: 'weaponProperty.two_handed',
  ammunition: 'weaponProperty.ammunition',
  improvised: 'weaponProperty.improvised',
};

export function damageLabel(type: string, t: Translate): string {
  const key = DAMAGE_NAMES[type];
  if (key === undefined) return shortRef(type);
  return t({ key });
}

/** The app's words for a standard condition, else the name the pack gave it. */
export function conditionName(sheet: SheetData, ref: string, t: Translate): string {
  const key = CONDITION_NAMES[codeOf(ref)];
  if (ref === EXHAUSTION && key !== undefined) {
    return `${t({ key })} ${exhaustionLevel(sheet.conditions)}`;
  }
  if (key !== undefined) return t({ key });
  const installed = sheet.conditionContent.find((entry) => entry.ref === ref);
  return installed?.name ?? shortRef(ref);
}

export function weaponPropertyLabel(code: string, t: Translate): string {
  const key = WEAPON_PROPERTY_NAMES[code];
  if (key === undefined) return shortRef(code);
  return t({ key });
}

export const RECOVERY_LABELS: Record<ResourceRecoveryEvent, MessageKey> = {
  short_rest: 'sheet.recovery.shortRest',
  long_rest: 'sheet.recovery.longRest',
  turn_start: 'sheet.recovery.turnStart',
  initiative: 'sheet.recovery.initiative',
  manual: 'sheet.recovery.manual',
};

export const ARMOUR_LABELS: Record<ArmourType, MessageKey> = {
  light: 'armour.light',
  medium: 'armour.medium',
  heavy: 'armour.heavy',
  shield: 'armour.shield',
};

export const WEAPON_LABELS: Record<WeaponCategory, MessageKey> = {
  simple_melee: 'weapon.simpleMelee',
  simple_ranged: 'weapon.simpleRanged',
  martial_melee: 'weapon.martialMelee',
  martial_ranged: 'weapon.martialRanged',
};

/** The passive scores a table asks for by name, in that order. */
export const PASSIVE_SPOTLIGHT = ['perception', 'investigation', 'insight'];

export const SOURCE_LABELS: Record<ActionDetail['source'], MessageKey> = {
  core: 'sheet.source.core',
  weapon: 'sheet.source.weapon',
  unarmed: 'sheet.source.unarmed',
  spell: 'sheet.source.spell',
  content: 'sheet.source.content',
};

export const ACTIVATION_LABELS: Record<ActionDetail['activation'], MessageKey> = {
  action: 'sheet.activation.action',
  bonus_action: 'sheet.activation.bonus',
  reaction: 'sheet.activation.reaction',
  free: 'sheet.activation.free',
  manual: 'sheet.activation.manual',
};

export const SPEED_LABELS: Record<SpeedKind, MessageKey> = {
  walk: 'sheet.speed.walk',
  fly: 'sheet.speed.fly',
  climb: 'sheet.speed.climb',
  swim: 'sheet.speed.swim',
  hover: 'sheet.speed.hover',
};

export const SENSE_LABELS: Record<SenseKind, MessageKey> = {
  darkvision: 'sheet.sense.darkvision',
  blindsight: 'sheet.sense.blindsight',
  tremorsense: 'sheet.sense.tremorsense',
  truesight: 'sheet.sense.truesight',
  magical_darkness: 'sheet.sense.magicalDarkness',
};

/** A closed outcome code, named here so the rules code holds no English. */
export const DEATH_SAVE_KEYS: Record<DeathSaveCode, MessageKey> = {
  natural20: 'sheet.deathSave.natural20',
  natural1: 'sheet.deathSave.natural1',
  success: 'sheet.deathSave.success',
  stable: 'sheet.deathSave.stable',
  failure: 'sheet.deathSave.failure',
  dead: 'sheet.deathSave.dead',
};

export const DURATION_LABELS: Record<ActiveEffect['durationKind'], MessageKey> = {
  rounds: 'sheet.duration.rounds',
  minutes: 'sheet.duration.minutes',
  hours: 'sheet.duration.hours',
  until_rest: 'sheet.duration.untilRest',
  until_save: 'sheet.duration.untilSave',
  until_dispelled: 'sheet.duration.untilDispelled',
  permanent: 'sheet.duration.permanent',
  manual: 'sheet.duration.manual',
};

export const EXPIRY_LABELS: Record<ActiveEffect['expiresOn'], MessageKey> = {
  turn_start: 'sheet.expiry.turnStart',
  turn_end: 'sheet.expiry.turnEnd',
};

export function roundsText(rounds: number, t: Translate): string {
  if (rounds === 1) return t({ key: 'sheet.roundsOne' });
  return t({ key: 'sheet.roundsMany', values: { count: rounds } });
}

/** What an open effect has left, or the kind of duration when nothing counts it. */
export function effectTiming(
  effect: Pick<ActiveEffect, 'remaining' | 'durationKind' | 'expiresOn'>,
  t: Translate,
): string {
  if (effect.remaining === null) return t({ key: DURATION_LABELS[effect.durationKind] });
  const when = t({ key: EXPIRY_LABELS[effect.expiresOn] });
  return join(roundsText(effect.remaining, t), t({ key: 'sheet.endsAt', values: { when } }));
}

export function conditionTiming(
  condition: Pick<CharacterCondition, 'remainingRounds'>,
  t: Translate,
): string {
  if (condition.remainingRounds === null) return t({ key: 'sheet.noDuration' });
  const value = roundsText(condition.remainingRounds, t);
  return t({ key: 'sheet.turnsLeft', values: { value } });
}

/** The range a row prints: the pack's words, or its feet. Null when it has none. */
export function rangeText(
  action: Pick<ActionDetail, 'range' | 'rangeText'>,
  t: Translate,
): string | null {
  if (action.rangeText) return action.rangeText;
  const range = action.range ?? null;
  if (range === null) return null;
  if (range.long === null) return t({ key: 'sheet.rangeFeet', values: { value: range.normal } });
  return t({ key: 'sheet.rangePair', values: { normal: range.normal, long: range.long } });
}

export const RELATION_LABELS: Record<
  SheetEffect['conditionModifiers'][number]['relation'],
  MessageKey
> = {
  immune: 'sheet.relation.immune',
  resistant: 'sheet.relation.resistant',
  vulnerable: 'sheet.relation.vulnerable',
};

export const INTERVAL_LABELS: Record<
  NonNullable<SheetEffect['recharge']>['interval'],
  MessageKey
> = {
  short_rest: 'sheet.interval.shortRest',
  long_rest: 'sheet.interval.longRest',
  permanent: 'sheet.interval.permanent',
};

export const SCOPE_LABELS: Record<SheetEffectRollModifier['scope'], MessageKey> = {
  initiative: 'sheet.scope.initiative',
  ability_check: 'sheet.scope.abilityCheck',
  skill_check: 'sheet.scope.skillCheck',
  save: 'sheet.scope.save',
  attack_roll: 'sheet.scope.attackRoll',
  weapon_attack: 'sheet.scope.weaponAttack',
  spell_attack: 'sheet.scope.spellAttack',
  weapon_damage: 'sheet.scope.weaponDamage',
  spell_damage: 'sheet.scope.spellDamage',
  spell_save_dc: 'sheet.scope.spellSaveDc',
  damage_taken: 'sheet.scope.damageTaken',
  death_save: 'sheet.scope.deathSave',
  all_attacks: 'sheet.scope.allAttacks',
  exhaustion_save: 'sheet.scope.exhaustionSave',
};

export const TRAIT_LABELS: Record<EffectTraitKind, MessageKey> = {
  reroll_ones: 'sheet.trait.rerollOnes',
  proficient_check_minimum: 'sheet.trait.proficientCheckMinimum',
  score_floor: 'sheet.trait.scoreFloor',
  concentration_advantage: 'sheet.trait.concentrationAdvantage',
  death_save_twenty: 'sheet.trait.deathSaveTwenty',
  heal_slot_bonus: 'sheet.trait.healSlotBonus',
  heal_maximum: 'sheet.trait.healMaximum',
  heal_caster_bonus: 'sheet.trait.healCasterBonus',
  long_rest_inspiration: 'sheet.trait.longRestInspiration',
  spell_recall: 'sheet.trait.spellRecall',
  spell_die: 'sheet.trait.spellDie',
  pact_weapon: 'sheet.trait.pactWeapon',
  pact_weapon_attacks: 'sheet.trait.pactWeaponAttacks',
};

export const ROLL_KIND_LABELS: Record<SheetEffectRollModifier['kind'], MessageKey> = {
  advantage: 'sheet.rollKind.advantage',
  disadvantage: 'sheet.rollKind.disadvantage',
  flat: 'sheet.rollKind.flat',
  dice: 'sheet.rollKind.dice',
  reroll_higher: 'sheet.rollKind.rerollHigher',
  reroll_lower: 'sheet.rollKind.rerollLower',
  proficiency: 'sheet.rollKind.proficiency',
  ability: 'sheet.rollKind.ability',
  level: 'sheet.rollKind.level',
  auto_fail: 'sheet.rollKind.autoFail',
};

export function resourcePipLabel(name: string, pip: Pip, t: Translate): string {
  if (pip.used) return t({ key: 'sheet.resource.regainOne', values: { name } });
  return t({ key: 'sheet.resource.spendOne', values: { name } });
}

export function restsLeftLabel(count: number, t: Translate): string {
  return t({ key: 'sheet.restsLeft', values: { count } });
}

export function slotPipLabel(level: number, pip: Pip, t: Translate): string {
  if (pip.used) return t({ key: 'sheet.slot.regain', values: { level } });
  return t({ key: 'sheet.slot.spend', values: { level } });
}

export type RenderText = (value: DisplayText) => string;

/** The last path segment of a ref: `srd-5.2.1/poisoned` -> `poisoned`. */
export function codeOf(ref: string): string {
  const slash = ref.lastIndexOf('/');
  if (slash === -1) return ref;
  return ref.slice(slash + 1);
}

export function shortRef(ref: string): string {
  return codeOf(ref).replaceAll('-', ' ');
}

export function join(...parts: (string | null | undefined)[]): string {
  return parts
    .filter((part) => part !== null && part !== undefined && part !== '')
    .join(' · ');
}

/** The movement modes beyond walking; '' when walking is all there is. A
 *  mode's row is a delta from Speed, so Roving reads as 30 ft. */
export function extraSpeedText(derived: SheetDerived, t: Translate): string {
  const speeds = derived.speeds
    .filter((entry) => entry.kind !== 'walk')
    .map((entry) => {
      const kind = t({ key: SPEED_LABELS[entry.kind] });
      const value = t({ key: 'sheet.speedFeet', values: { value: entry.value } });
      return `${kind} ${value}`;
    });
  return join(...speeds);
}

export function senseText(derived: SheetDerived, t: Translate): string {
  const senses = derived.senses.map((entry) => {
    const kind = t({ key: SENSE_LABELS[entry.kind] });
    return t({ key: 'sheet.effect.sense', values: { kind, range: entry.rangeFeet } });
  });
  return join(...senses);
}

export function coinText(cp: number, t: Translate): string {
  const gp = Math.floor(cp / 100);
  const sp = Math.floor((cp % 100) / 10);
  const copper = cp % 10;
  const parts: string[] = [];
  if (gp > 0) parts.push(t({ key: 'sheet.coins.gp', values: { count: gp } }));
  if (sp > 0) parts.push(t({ key: 'sheet.coins.sp', values: { count: sp } }));
  if (copper > 0) parts.push(t({ key: 'sheet.coins.cp', values: { count: copper } }));
  if (parts.length === 0) return t({ key: 'sheet.coins.none' });
  return parts.join(' ');
}

/** A typed number, floored; null when blank, negative or not a number. */
export function optionalNumber(value: string): number | null {
  if (value.trim() === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) return null;
  return Math.floor(number);
}
