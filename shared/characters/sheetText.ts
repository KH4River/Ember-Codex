import type { MessageKey } from '../i18n/en';
import type { DisplayText } from '../i18n/messages';
import type { DeathSaveCode } from './combat';
import type { Translate } from '../packs/diagnostics';
import type { AbilityCode, ArmourType, WeaponCategory } from '../models/ContentPack';
import type {
  ActionDetail,
  ActionStep,
  ActiveEffect,
  ResourceRecoveryEvent,
  SenseKind,
  SheetEffect,
  SheetEffectRollModifier,
  SpeedKind,
} from '../models/Sheet';
import type { CharacterCondition } from '../models/Character';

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
};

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

export function conditionLabel(ref: string, t: Translate): string {
  const key = CONDITION_NAMES[codeOf(ref)];
  if (key === undefined) return shortRef(ref);
  return t({ key });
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
};

export type RenderText = (value: DisplayText) => string;

export const STEP_LABELS: Record<
  ActionStep['kind'],
  (step: ActionStep, t: Translate, render: RenderText) => string
> = {
  attack: (step, t, render) =>
    join(
      t({ key: 'sheet.step.attack' }),
      render(step.label),
      damageText(step.damage, t) + bonusText(step.damageBonus),
    ),
  damage: (step, t, render) =>
    join(t({ key: 'sheet.step.damage' }), render(step.label), step.dice || damageText(step.damage, t)),
  heal: (step, t, render) => join(t({ key: 'sheet.step.heal' }), render(step.label), step.dice),
  save: (step, t, render) =>
    withDcLine(
      join(t({ key: 'sheet.step.save' }), abilityText(step.ability, t), render(step.label)),
      step.dc,
      t,
    ),
  check: (step, t, render) =>
    withDcLine(
      join(t({ key: 'sheet.step.check' }), abilityText(step.ability, t), render(step.label)),
      step.dc,
      t,
    ),
  apply_effect: (step, t, render) =>
    join(
      t({ key: 'sheet.step.apply' }),
      step.label.length > 0 ? render(step.label) : t({ key: 'sheet.step.effect' }),
    ),
  spend: (_step, t) => t({ key: 'sheet.step.spend' }),
  regain: (_step, t) => t({ key: 'sheet.step.regain' }),
  note: (_step, t) => t({ key: 'sheet.step.note' }),
};

export function abilityText(ability: AbilityCode | null, t: Translate): string | null {
  if (ability === null) return null;
  return t({ key: ABILITY_NAMES[ability] });
}

export function damageText(damage: ActionStep['damage'], t: Translate): string {
  return damage.map((entry) => `${entry.dice} ${damageLabel(entry.type, t)}`).join(' + ');
}

export function bonusText(bonus: number): string {
  if (bonus === 0) return '';
  if (bonus > 0) return ` +${bonus}`;
  return ` ${bonus}`;
}

export function withDcLine(line: string, dc: number | null, t: Translate): string {
  if (dc === null) return line;
  return t({ key: 'sheet.step.withDc', values: { line, dc } });
}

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
