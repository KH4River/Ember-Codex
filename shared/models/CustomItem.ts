import type {
  AbilityCode,
  ArmourType,
  AttackProficiency,
  DamageRelation,
  MasteryProperty,
  PackActionOverride,
  PackDuration,
  PackEffectArmourClass,
  PackItem,
  PackRollModifier,
  RechargeInterval,
  RollModifierKind,
  SenseKind,
  SpeciesSize,
  SpeedKind,
  WeaponCategory,
  WeaponProperty,
} from './ContentPack';
import type {
  MitigationOperation,
  MitigationTrigger,
  PackAbilityAction,
  PackAbilityCost,
  PackAbilityStep,
  PackActionSlotRestore,
  PackStepAmountKind,
  RerollBonusKind,
  RestTrigger,
  RestUse,
} from './Sheet';
import type { ContentChoice } from './Character';
import type { Ref } from './ContentPack';

/** The pack the app writes a player's own items into. It is an ordinary pack:
 *  the Packs page lists it, export writes it to a file, and removal follows the
 *  same usage rules as any other. Migration 059 seeds it so the first item has
 *  a home; `createCustomItem` recreates it if the player removed the pack and
 *  then wrote another item. */
export const CUSTOM_SOURCE_SLUG = 'ember-custom';

/** The item a player writes, in the shape a pack file uses. One vocabulary for
 *  the form, the writer and the importer: anything a pack can declare for an
 *  item is authorable here, and the importer's own validator is what refuses
 *  it. The row's slug is chosen by the writer, so `key` is the one field the
 *  author does not set.
 *
 *  The effect and action keys are local: the form makes one when a row is
 *  added, an `apply_effect` step names it, and the writer stores it as the
 *  row's slug. */
export type CustomItemInput = Omit<PackItem, 'key'>;

/** What the form offers: the closed vocabulary read from the seeded tables,
 *  and the pack-extensible rows an effect or an action may name. */
export interface ItemFormOptions {
  abilities: AbilityCode[];
  categories: WeaponCategory[];
  damageTypes: string[];
  masteries: MasteryProperty[];
  properties: WeaponProperty[];
  /** `roll_scope.code`, for an effect's roll modifiers. */
  rollScopes: string[];
  conditions: ContentChoice[];
  languages: ContentChoice[];
  classes: ContentChoice[];
  /** Every installed item marked as ammunition, so a weapon can name one. */
  ammunition: ContentChoice[];
}

// ---- The closed lists the form shows ----
// Enumerated from the pack's own unions rather than retyped, so a list and the
// type it fills cannot drift. None of them is read from the database: no
// content lives behind these.

export const ARMOUR_TYPES: readonly ArmourType[] = ['light', 'medium', 'heavy', 'shield'];
export const DAMAGE_RELATIONS: readonly DamageRelation[] = [
  'resistant',
  'immune',
  'vulnerable',
];
export const SPEED_KINDS: readonly SpeedKind[] = ['walk', 'fly', 'climb', 'swim', 'hover'];
export const SENSE_KINDS: readonly SenseKind[] = [
  'darkvision',
  'blindsight',
  'tremorsense',
  'truesight',
];
export const SIZES: readonly SpeciesSize[] = [
  'tiny',
  'small',
  'medium',
  'large',
  'huge',
  'gargantuan',
];
export const ARMOUR_CLASS_KINDS: readonly PackEffectArmourClass['kind'][] = ['formula', 'bonus'];
export const ROLL_KINDS: readonly RollModifierKind[] = [
  'advantage',
  'disadvantage',
  'flat',
  'dice',
  'reroll_higher',
  'reroll_lower',
  'proficiency',
  'ability',
  'level',
];
/** `always` is the absence of a condition, not a `RollCondition` member. */
export const ROLL_CONSTRAINTS: readonly RollConstraint[] = [
  'always',
  'proficient',
  'not_proficient',
  'ability_at_least',
];
type RollConstraint = 'always' | 'proficient' | 'not_proficient' | 'ability_at_least';
export const ROLL_LIMITS: readonly RollLimit[] = ['none', 'turn', 'rest'];
type RollLimit = NonNullable<PackRollModifier['limit']> | 'none';
export const RECHARGE_INTERVALS: readonly RechargeInterval[] = [
  'short_rest',
  'long_rest',
  'permanent',
];
export const ACTIVATIONS: readonly PackAbilityAction['activation'][] = [
  'action',
  'bonus_action',
  'reaction',
  'free',
  'manual',
];
export const STEP_KINDS: readonly PackAbilityStep['kind'][] = [
  'attack',
  'damage',
  'heal',
  'save',
  'check',
  'apply_effect',
  'spend',
  'regain',
  'note',
];
export const ATTACK_PROFICIENCIES: readonly AttackProficiency[] = ['weapon', 'spell', 'none'];
export const COST_KINDS: readonly PackAbilityCost['kind'][] = ['resource', 'spell_slot', 'use'];
export const AMOUNT_KINDS: readonly PackStepAmountKind[] = [
  'constant',
  'class_level',
  'character_level',
  'half_level',
  'ability_modifier',
  'proficiency_bonus',
];
export const MITIGATION_TRIGGERS: readonly MitigationTrigger[] = ['hit', 'damage', 'fall'];
export const MITIGATION_OPERATIONS: readonly MitigationOperation[] = ['half', 'reduce'];
export const REROLL_BONUS_KINDS: readonly RerollBonusKind[] = [
  'constant',
  'class_level',
  'character_level',
  'half_level',
  'ability_modifier',
  'proficiency_bonus',
];
export const REST_USES: readonly RestUse[] = ['short_rest', 'long_rest'];
export const REST_TRIGGERS: readonly RestTrigger[] = ['short_rest', 'long_rest', 'initiative'];
export const SLOT_POOLS: readonly PackActionSlotRestore['pool'][] = ['spellcasting', 'pact'];
export const SLOT_BUDGET_KINDS: readonly PackActionSlotRestore['budgetKind'][] = [
  'half_level',
  'half_max',
  'all',
];
export const DURATION_KINDS: readonly PackDuration['kind'][] = [
  'rounds',
  'minutes',
  'hours',
  'until_rest',
  'until_save',
  'until_dispelled',
  'permanent',
  'manual',
];
export const DURATION_EXPIRY: readonly DurationExpiry[] = ['turn_start', 'turn_end'];
type DurationExpiry = NonNullable<PackDuration['expiresOn']>;
export const OVERRIDE_ACTIVATIONS: readonly PackActionOverride['activation'][] = [
  'action',
  'bonus_action',
  'reaction',
  'free',
];
/** The core actions an effect may move (Cunning Action). */
export const OVERRIDE_ACTIONS: readonly string[] = [
  'dash',
  'disengage',
  'dodge',
  'hide',
  'help',
  'ready',
  'search',
  'study',
  'utilize',
  'influence',
  'opportunity',
];

/** What a host needs after a save: the ref to carry the item, and the input
 *  that made it, so the host can show the row before the next load. */
export interface CreatedItem {
  ref: Ref;
  input: CustomItemInput;
}
