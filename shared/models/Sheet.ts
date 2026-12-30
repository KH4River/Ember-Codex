import type { RollPreferences } from './Advantage';
import type { MessageKey } from '../i18n/en';
import type { DisplayText } from '../i18n/messages';

import type {
  AbilityCode,
  ArmourType,
  AttackProficiency,
  CastingProgression,
  ChoiceChange,
  PreparedChange,
  DamageRelation,
  MasteryProperty,
  PackAbilityDamage,
  PackCantripRange,
  PackDuration,
  PackEffectTrait,
  PackMetamagicEffect,
  PackRollCondition,
  PackSpellFilter,
  PackWeaponStyle,
  Ref,
  SenseKind,
  SpeedKind,
  WeaponCategory,
  WeaponProperty,
} from './ContentPack';
export type { AttackProficiency, PackAbilityDamage, SenseKind, SpeedKind } from './ContentPack';
import type {
  ArmourChoice,
  Character,
  CharacterCondition,
  CharacterEffectUses,
  CharacterRollLogEntry,
  CharacterSpellSlotSpend,
  ContentChoice,
  PickChange,
} from './Character';
import type { SheetShortcuts } from './SheetSection';

export type ResourceTermKind =
  | 'constant'
  | 'class_level'
  | 'character_level'
  | 'ability_modifier'
  | 'proficiency_bonus'
  | 'half_level';

export interface PackResourceTerm {
  kind: ResourceTermKind;
  amount?: number;
  multiplier?: number;
  ability?: AbilityCode;
  class?: Ref;
  note?: string;
}

export type ResourceRecoveryEvent =
  | 'short_rest'
  | 'long_rest'
  | 'turn_start'
  | 'initiative'
  | 'manual';

export interface PackResourceRecovery {
  event: ResourceRecoveryEvent;
  /** The owner level this recovery applies from. Omitted means every level. */
  fromLevel?: number;
  /** Omitted means all. Ignored when `terms` is present. */
  amount?: number;
  /** Uses come back until this many are left, not beyond it. */
  upTo?: number;
  /** A term sum: Sorcerous Restoration is half the Sorcerer level. */
  terms?: PackResourceTerm[];
  /** Dice for the number of long rests the use waits for after it is spent:
   *  `1d4`, or `2d4`. Only a `long_rest` recovery carries it. */
  restDice?: string;
}

export type RestTrigger = 'short_rest' | 'long_rest' | 'initiative';
export type RestUse = 'short_rest' | 'long_rest';

/** The amount a `spend` or `regain` step moves: a constant or a term. */
export type PackStepAmountKind =
  | 'constant'
  | 'class_level'
  | 'character_level'
  | 'half_level'
  | 'ability_modifier'
  | 'proficiency_bonus';

/** A value added to a heal or damage step, beside its dice. */
export interface PackStepBonus {
  kind: PackStepAmountKind;
  amount?: number;
  ability?: AbilityCode;
  class?: Ref;
  /** Omitted means 1. */
  multiplier?: number;
  /** An ability modifier added on top. */
  plusAbility?: AbilityCode;
}

/** The dice a step rolls from an owner level on. */
export interface PackStepDice {
  level: number;
  dice: string;
}

export interface PackResource {
  key: string;
  name: string;
  class?: Ref;
  feature?: Ref;
  max: PackResourceTerm[];
  /** The uses a class or feature level prints, highest reached wins. When
   *  present this table replaces `max`; it exists because the term sum cannot
   *  express the SRD's breakpoints. */
  maxByLevel?: { level: number; max: number }[];
  /** A floor after the table or the term sum: Bardic Inspiration is the
   *  Charisma modifier "minimum of once". */
  minimum?: number;
  /** The dice a use rolls, when the use is a roll. */
  useDice?: string;
  recovery: PackResourceRecovery[];
}

export type PackAbilityCost =
  | { kind: 'resource'; resource: Ref; amount: number }
  /** A pact slot is spent at the level the Warlock has reached. */
  | { kind: 'spell_slot'; level: number; amount?: number; pool?: 'pact' }
  | { kind: 'use'; amount?: number };

export type PackHealTarget = 'self' | 'other';

export type PackAbilityStep =
  | {
      kind: 'attack';
      ability: AbilityCode;
      /** The pre-023 flag; `proficiency` supersedes it when both are set. */
      proficient?: boolean;
      proficiency?: AttackProficiency;
      bonus?: number;
      damage: PackAbilityDamage[];
      label?: string;
    }
  | { kind: 'save'; ability: AbilityCode; dc?: number; dcAbility?: AbilityCode; label?: string }
  | {
      kind: 'check';
      ability: AbilityCode;
      skill?: Ref;
      dc?: number;
      label?: string;
    }
  | {
      kind: 'apply_effect';
      /** Omitted, the effect goes by its action's name. */
      name?: string;
      /** The content effect whose modifiers apply while this window is open. */
      effect?: Ref;
      duration?: PackDuration;
      condition?: Ref;
      concentration?: boolean;
      note?: string;
    }
  | {
      kind: 'damage';
      dice: string;
      /** Omitted means the type of the weapon that hit. */
      type?: Ref;
      /** In place of `type`: the player picks one of these on each roll. */
      types?: Ref[];
      label?: string;
      bonus?: PackStepBonus;
      byLevel?: PackStepDice[];
      /** The dice are rolled once per point of this modifier, at least once. */
      diceAbility?: AbilityCode;
    }
  | {
      kind: 'heal';
      /** `HIT_DIE` spends one of the character's Hit Point Dice. */
      dice: string;
      label?: string;
      bonus?: PackStepBonus;
      byLevel?: PackStepDice[];
      /** The step grants temporary hit points. */
      temporary?: boolean;
      /** Who the hit points always go to. Omitted, the player is asked. */
      target?: PackHealTarget;
    }
  | { kind: 'spend'; resource: Ref; amount: number }
  | {
      kind: 'regain';
      resource: Ref;
      /** A constant, or omitted when `amountKind` names a term. */
      amount?: number;
      amountKind?: PackStepAmountKind;
      amountAbility?: AbilityCode;
      amountClass?: Ref;
    }
  /** With dice, the number the player adds or subtracts at the table. */
  | { kind: 'note'; text: string; dice?: string; byLevel?: PackStepDice[] };

/** A save the character makes; a success gives what the first step says. */
export interface PackOwnSave {
  ability: AbilityCode;
  dc: number;
  /** Added for each use already spent from the pool the action costs. */
  dcPerUse?: number;
}

export interface PackAbilityAction {
  key: string;
  name: string;
  activation: 'action' | 'bonus_action' | 'reaction' | 'free' | 'manual';
  /** The rest boundary that runs this action, if any. */
  trigger?: RestTrigger;
  /** Its own uses, tracked with the same counters a resource uses. */
  oncePer?: RestUse;
  /** The owner's level that opens the action, when later than the owner's. */
  minLevel?: number;
  /** The last owner level the action is offered at. */
  maxLevel?: number;
  /** Only a character with this invocation has the action. */
  invocation?: Ref;
  /** Usable only while this effect is open. */
  whileActive?: Ref;
  /** Usable only at 0 hit points. */
  whenDown?: boolean;
  /** The costs are paid only when the roll it helped succeeds. */
  spendOnSuccess?: boolean;
  ownSave?: PackOwnSave;
  /** A rest action that gives spell slots back instead of rolling. */
  slotRestore?: PackActionSlotRestore;
  /** A reaction that halves or reduces incoming damage. */
  mitigation?: PackActionMitigation;
  /** A reaction that rerolls a failed save with a bonus. */
  reroll?: PackActionReroll;
  note?: string;
  costs?: PackAbilityCost[];
  steps?: PackAbilityStep[];
}

/** When the reduction applies: a hit, any damage, or a fall. */
export type MitigationTrigger = 'hit' | 'damage' | 'fall';

/** `half` halves the incoming damage; `reduce` subtracts the dice and value. */
export type MitigationOperation = 'half' | 'reduce';

export interface PackActionMitigation {
  trigger: MitigationTrigger;
  operation: MitigationOperation;
  /** The dice the reduction rolls, as written (Deflect Attacks: `1d10`). */
  dice?: string;
  /** The ability modifier the reduction adds (Deflect Attacks: DEX). */
  ability?: AbilityCode;
  /** The class whose level the reduction adds. */
  class?: Ref;
  /** Scales the class level; Slow Fall is 5 × the Monk level. Omitted means 1. */
  multiplier?: number;
}

/** The base a reroll's bonus is read from. Mirrors `PackStepAmountKind`. */
export type RerollBonusKind =
  | 'constant'
  | 'class_level'
  | 'character_level'
  | 'half_level'
  | 'ability_modifier'
  | 'proficiency_bonus';

export interface PackActionReroll {
  trigger: 'save_failed';
  bonusKind: RerollBonusKind;
  /** `constant` only. */
  amount?: number;
  /** `ability_modifier` only. */
  ability?: AbilityCode;
  /** `class_level` and `half_level`. */
  class?: Ref;
}

export interface PackActionSlotRestore {
  pool: 'spellcasting' | 'pact';
  /** `half_level` reads `class`; `half_max` halves the pool's maximum;
   *  `all` restores the whole pool. */
  budgetKind: 'half_level' | 'half_max' | 'all';
  class?: Ref;
  /** Omitted means down. */
  rounding?: 'down' | 'up';
  /** The highest slot level the action can recover. */
  maxSlotLevel?: number;
}

// ---- Character state ----

export interface CharacterResource {
  resource: Ref;
  spent: number;
  maxOverride: number | null;
  shortRestGeneration: number;
  longRestGeneration: number;
  restsLeft?: number | null;
}

/** A feature action's own uses, on the same generation counters as a resource. */
export interface CharacterActionUse {
  action: Ref;
  shortRestGeneration: number;
  longRestGeneration: number;
}

export interface ActiveEffect {
  id: number;
  spell: Ref | null;
  feature: Ref | null;
  item: Ref | null;
  /** The content effect whose rows apply while this window is open. */
  effect: Ref | null;
  name: string;
  durationKind: PackDuration['kind'];
  durationAmount: number | null;
  remaining: number | null;
  expiresOn: 'turn_start' | 'turn_end';
  concentration: boolean;
  note: string | null;
  startedRound: number;
}

export interface ConcentrationState {
  spell: Ref | null;
  feature: Ref | null;
  item: Ref | null;
  name: string;
  startedRound: number;
  durationKind: PackDuration['kind'];
  remaining: number | null;
  note: string | null;
}

export interface CombatState {
  round: number;
  turn: number;
  active: boolean;
  deathSaveSuccesses: number;
  deathSaveFailures: number;
}

// ---- Read model ----

export interface ResourceDetail extends ContentChoice {
  classRef: Ref | null;
  featureRef: Ref | null;
  /** The feat that grants the pool, when no class or feature does. */
  featRef?: Ref;
  /** The invocation that grants the pool. */
  invocationRef?: Ref;
  /** The dice a use rolls. */
  useDice?: string;
  terms: PackResourceTerm[];
  /** The content's uses table, empty when the max comes from the terms. */
  maxByLevel: { level: number; max: number }[];
  /** The floor after the table or the term sum. */
  minimum: number;
  recovery: PackResourceRecovery[];
}

export interface SheetResource extends ResourceDetail {
  /** The owner level the table is read at: class level for a class feature,
   *  character level for a species or background feature. */
  level: number;
  spent: number;
  maxOverride: number | null;
  shortRestGeneration: number;
  longRestGeneration: number;
  /** The long rests a spent use still waits for; null until the roll is made. */
  restsLeft?: number | null;
}

export interface ActionCost {
  kind: PackAbilityCost['kind'];
  label: DisplayText;
  resource: Ref | null;
  level: number | null;
  amount: number;
  /** A spell slot names its pool: a Warlock spends a pact slot for the same
   *  spell a Wizard spends a spellcasting slot on. */
  pool: 'spellcasting' | 'pact' | null;
}

export type ActionSource = 'core' | 'weapon' | 'unarmed' | 'spell' | 'content';

export type ActionGroup = 'standard' | 'attack' | 'magic' | 'feature' | 'item';

export interface ActionStep {
  /** A heal step that grants temporary hit points instead. */
  temporary?: boolean;
  /** A heal step whose roll goes onto this sheet's hit points. */
  healsSelf?: boolean;
  kind: PackAbilityStep['kind'];
  label: DisplayText;
  ability: AbilityCode | null;
  /** What adds the proficiency bonus: weapon training, the spellcasting class
   *  or nothing. A weapon the character is untrained with reads 'none'. */
  proficiency: AttackProficiency;
  /** A weapon attack's kind of weapon, for the bonuses only one kind gets. */
  weaponRange?: 'melee' | 'ranged';
  /** The weapon is held in two hands for this attack. */
  twoHanded?: boolean;
  bonus: number;
  /** A flat added to each damage roll: the ability modifier and the weapon's
   *  own bonus. Content steps carry 0 and roll their dice as written. */
  damageBonus: number;
  dc: number | null;
  damage: PackAbilityDamage[];
  /** The types the player picks from before the damage is rolled. */
  damageTypes?: string[];
  dice: string | null;
  note: string | null;
  duration: PackDuration | null;
  condition: Ref | null;
  /** The content effect an `apply_effect` step starts. */
  effect: Ref | null;
  /** The effect could land on someone else, so the player says where. */
  askOnSelf?: boolean;
  concentration: boolean;
  resource: Ref | null;
  amount: number | null;
  /** The skill a `check` step names, whose training the roll adds. */
  skill?: Ref | null;
  /** A `regain` step's term, when it is not a constant. */
  amountKind?: PackStepAmountKind | null;
  amountAbility?: AbilityCode | null;
  amountClass?: Ref | null;
  /** A heal or damage step's added value, beside its dice. */
  valueBonus?: PackStepBonus | null;
  /** The dice are not rolled: each counts as its highest number. */
  maximumDice?: boolean;
  /** A heal the caster gives to someone else. */
  healsOther?: boolean;
}

/** An action that gives spell slots back at a rest. */
export interface SheetSlotRestore {
  pool: 'spellcasting' | 'pact';
  budgetKind: 'half_level' | 'half_max' | 'all';
  classRef: Ref | null;
  rounding: 'down' | 'up';
  maxSlotLevel: number | null;
}

/** A reaction that halves or reduces incoming damage. */
export interface SheetActionMitigation {
  trigger: MitigationTrigger;
  operation: MitigationOperation;
  dice: string | null;
  ability: AbilityCode | null;
  classRef: Ref | null;
  /** The class level multiplier; Slow Fall is 5. */
  multiplier: number;
}

/** A reaction that rerolls a failed save, with the bonus the roll adds. */
export interface SheetActionReroll {
  trigger: 'save_failed';
  bonusKind: RerollBonusKind;
  amount: number | null;
  ability: AbilityCode | null;
  classRef: Ref | null;
}

export interface ActionDetail {
  ref: Ref;
  key: string;
  name: DisplayText;
  source: ActionSource;
  group: ActionGroup;
  activation: PackAbilityAction['activation'];
  note: DisplayText | null;
  ownerKind: 'feature' | 'spell' | 'item' | 'character';
  owner: Ref;
  costs: ActionCost[];
  steps: ActionStep[];
  /** A spell's damage rolled by hand, outside the cast. */
  separateDamage?: ActionStep;
  /** A spell that heals its caster half the damage it deals. */
  healsHalf?: boolean;
  /** The rest boundary this action runs at, if any. */
  trigger?: RestTrigger | null;
  /** Its own uses, tracked with the same counters a resource uses. */
  oncePer?: RestUse | null;
  /** An action that restores slots instead of rolling. */
  slotRestore?: SheetSlotRestore | null;
  whileActive?: Ref;
  whenDown?: boolean;
  spendOnSuccess?: boolean;
  ownSave?: PackOwnSave;
  /** An action that halves or reduces incoming damage. */
  mitigation?: SheetActionMitigation | null;
  /** The Metamagic options a spell action may use, when the character knows
   *  the feature. */
  metamagics?: SheetMetamagicContent[];
  /** The option chosen for this cast; a copy, not content. */
  metamagic?: SheetMetamagicContent | null;
  /** An action that rerolls a failed save. */
  reroll?: SheetActionReroll | null;
  /** Weapon and unarmed rows: the reach or the normal/long pair, in feet. */
  range?: ActionRange | null;
  /** Spell rows: the pack's own words ("120 feet", "Self"), because a spell's
   *  range is prose rather than a pair of numbers. */
  rangeText?: string | null;
  /** Weapon attacks only: attacks the Attack action grants. */
  attacks?: number;
  /** Spells only: the slot level the cast uses, 0 for a cantrip. */
  slotLevel?: number;
  /** Spells only: the slot the cast costs once its free uses are spent. */
  slotCost?: ActionCost;
  /** Spells only: the slot pool the cast spends from. Null when no slot is
   *  spent (a cantrip or a free cast). */
  slotPool?: 'spellcasting' | 'pact' | null;
  /** Spells only: the rows a higher slot level selects. A cantrip's rows are
   *  keyed by character level and are already applied to its base damage. */
  scaling?: SheetSpellScaling[];
  /** A weapon that fires ammunition: the sheet spends one per attack. */
  ammunition?: Ref | null;
}

/** The closed scope vocabulary `effect_roll_modifier` joins on. */
export type EffectRollScope =
  | 'initiative'
  | 'ability_check'
  | 'skill_check'
  | 'save'
  | 'attack_roll'
  | 'weapon_attack'
  | 'spell_attack'
  | 'weapon_damage'
  | 'spell_damage'
  | 'spell_save_dc'
  | 'damage_taken'
  | 'death_save'
  | 'all_attacks'
  | 'exhaustion_save';

export type EffectRollKind =
  | 'advantage'
  | 'disadvantage'
  | 'flat'
  | 'dice'
  | 'reroll_higher'
  | 'reroll_lower'
  | 'auto_fail'
  | 'proficiency'
  | 'ability'
  | 'level';

export interface SheetEffectAbilityModifier {
  ability: AbilityCode;
  /** Added to the ability's modifier, per the schema's contract. */
  amount: number;
  maxScore: number;
  maxDelta: number | null;
  setsToPersonalMax: boolean;
}

/** A base AC formula or a flat AC bonus, as the sheet reads it. */
export interface SheetEffectArmourClass {
  kind: 'formula' | 'bonus' | 'minimum';
  base: number;
  /** The abilities a formula adds; empty for a bonus. */
  abilities: AbilityCode[];
  requiresNoArmour: boolean;
  requiresNoShield: boolean;
  /** Skips medium and heavy armour but allows light armour (Bladesong). */
  requiresNoHeavyArmour: boolean;
  /** Applies only while Light, Medium or Heavy armour is worn. */
  requiresArmour?: boolean;
}

export interface SheetEffectRollModifier {
  /** The content row, used to remember a limited rider's spent state. */
  id: number;
  scope: EffectRollScope;
  /** The row's own ability filter; null means any ability. */
  ability: AbilityCode | null;
  kind: EffectRollKind;
  amount: number;
  dice: string | null;
  damageType: Ref | null;
  trigger: string | null;
  /** `ability` only: the ability whose modifier the row scales. */
  basis: AbilityCode | null;
  multiplier: { numerator: number; denominator: number };
  /** Null means always; the bases are skipped without a context otherwise. */
  when: PackRollCondition | null;
  /** A rider that fires once per turn or once per rest. */
  limit: 'none' | 'turn' | 'rest';
  /** Only attacks with weapons of this range; absent means any. */
  weaponRange?: 'melee' | 'ranged';
  /** Only the damage of these spells; absent means any. */
  spell?: PackSpellFilter;
  /** Only checks with this skill, by slug; absent means any roll. */
  skill?: string;
  /** The least an `ability`, `level` or `proficiency` row adds. */
  minAmount?: number;
}

export type EffectConditionRelation = 'resistant' | 'immune' | 'vulnerable';

export interface SheetEffectConditionModifier {
  condition: Ref;
  relation: EffectConditionRelation;
}

export interface SheetEffectDamageModifier {
  damageType: Ref;
  relation: DamageRelation;
}

export interface SheetEffectRecharge {
  interval: 'short_rest' | 'long_rest' | 'permanent';
  max: number;
  shortRestReturns: number | null;
}

/** One movement mode an effect adds, as a delta from the creature's Speed. */
export interface SheetEffectSpeed {
  kind: SpeedKind;
  delta: number;
  multiplier?: number;
  fixed?: number;
}

/** One sense and its range in feet. */
export interface SheetSense {
  kind: SenseKind;
  rangeFeet: number;
}

/** A standard action this effect moves to another activation. */
export interface SheetActionOverride {
  action: string;
  activation: 'action' | 'bonus_action' | 'reaction' | 'free';
}

/** One effect a character owns, flattened whatever the owner was. An effect
 *  attached to an invocation, a feat, an item, a feature, a species, a variant
 *  or a background arrives in this one shape. */
export interface SheetEffect {
  ref: Ref;
  /** The content row that carries the effect. */
  source: Ref;
  name: string;
  /** The catalogue's name, for an effect the app itself states. */
  nameKey?: MessageKey;
  speeds: SheetEffectSpeed[];
  senses: SheetSense[];
  abilityModifiers: SheetEffectAbilityModifier[];
  armourClass: SheetEffectArmourClass | null;
  rollModifiers: SheetEffectRollModifier[];
  /** True when only an open active row makes this effect apply: a timed
   *  feature's effect must not stay on after its window closes. */
  requiresActive: boolean;
  critThreshold: number | null;
  weaponProperties: WeaponProperty[];
  conditionModifiers: SheetEffectConditionModifier[];
  damageModifiers: SheetEffectDamageModifier[];
  saveProficiencies: AbilityCode[];
  /** Standard actions the effect takes with a different activation. */
  actionOverrides: SheetActionOverride[];
  /** Actions the window adds on top of the turn's own. */
  extraActions: number;
  /** What this effect adds to the hit point maximum at the owner's level now. */
  hpMaxBonus: number;
  weaponStyle?: PackWeaponStyle;
  /** Present once the owner's level opens it, with the feet it adds there. */
  cantripRange?: Pick<PackCantripRange, 'class' | 'minRange' | 'bonusRange' | 'picked'>;
  /** The spells picked for the invocation that carries the effect. */
  pickedSpells?: Ref[];
  traits?: PackEffectTrait[];
  /** The effect applies only while this other one is open. */
  whileActive?: Ref;
  recharge: SheetEffectRecharge | null;
}

/** A condition row as the sheet reads it: the name to show and the text that
 *  explains what it does. Pack-owned conditions carry their own. */
export interface SheetConditionInfo {
  ref: Ref;
  name: string;
  description: string | null;
}

export interface SheetData {
  character: Character;
  resources: SheetResource[];
  actions: ActionDetail[];
  activeEffects: ActiveEffect[];
  concentration: ConcentrationState | null;
  combat: CombatState;
  conditions: CharacterCondition[];
  /** The text behind each condition name, for the sheet's explanation. */
  conditionContent: SheetConditionInfo[];
  uses: CharacterEffectUses[];
  /** A feature action's once-per-rest uses. */
  actionUses: CharacterActionUse[];
  spellSlots: CharacterSpellSlotSpend[];
  rollLog: CharacterRollLogEntry[];
  /** Content the derived panel needs: the ability behind each skill, the
   *  casting ability of each class, the carried items' armour and the
   *  species speed. The character stores refs; these are the definitions. */
  skills: SheetSkillContent[];
  classes: SheetClassContent[];
  items: SheetItemContent[];
  spells: SheetSpellContent[];
  features: SheetFeatureContent[];
  metamagics?: SheetMetamagicContent[];
  invocations?: SheetInvocationContent[];
  spellFreeCasts?: SheetSpellFreeCast[];
  effects: SheetEffect[];
  training: SheetTraining;
  speed: number | null;
  useDetails: SheetUseDetail[];
  spellSlotMax: SheetSlotMax[];
}

export interface SheetUseDetail {
  ref: Ref;
  name: string;
  max: number;
}

export interface SheetSlotMax {
  pool: 'spellcasting' | 'pact';
  level: number;
  max: number;
}

/** Feet. The reach of a melee weapon, or the normal and long range of a ranged
 *  one; `long` is null when the weapon prints only one number. */
export interface ActionRange {
  normal: number;
  long: number | null;
}

/** The weapon half of an item, as the sheet reads it. */
export interface SheetWeaponContent {
  category: WeaponCategory;
  damageDice: string;
  damageType: Ref;
  versatileDice: string | null;
  masteryProperty: MasteryProperty | null;
  properties: WeaponProperty[];
  attackBonus: number;
  damageBonus: number;
  /** The ammunition item this weapon fires, when the pack names one. */
  ammunition: Ref | null;
  /** The thrown use's ranges; null when the weapon cannot be thrown. */
  thrownRange: ActionRange | null;
  range: ActionRange | null;
}

export interface SheetItemContent {
  ref: Ref;
  name: string;
  /** Pounds, from the item; quantity lives on the character. */
  weight: number;
  /** Copper. The inventory orders by it, so it has to survive the read. */
  costCp: number;
  requiresAttunement: boolean;
  /** Declared by the pack; the inventory puts magic first. */
  isMagicalItem: boolean;
  /** The item carries an effect, so it can change a stat or a roll. */
  hasEffects: boolean;
  /** The pack's prose, or the description a player typed. */
  description: string | null;
  armour: ArmourChoice | null;
  weapon: SheetWeaponContent | null;
}

export interface SheetSpellDamage {
  dice: string;
  type: Ref;
  /** Rolled by hand, apart from the cast. */
  separate?: boolean;
  /** Its own saving throw, when not the spell's. */
  save?: AbilityCode;
}

export interface SheetSpellScaling {
  /** Slot level, or character level for a cantrip. */
  level: number;
  damage: SheetSpellDamage[];
  heal: string | null;
  note: string | null;
}

/** One spell the character holds, with the class that granted it. A species,
 *  feat or feature grant has no class, so its casting ability is read from the
 *  spell or from the character's highest. */
export interface SheetSpellContent {
  ref: Ref;
  name: string;
  level: number;
  school: string;
  ritual: boolean;
  concentration: boolean;
  castingTime: string;
  range: string;
  duration: string;
  /** The rounds the duration ticks; null when the effect never ticks. */
  durationRounds: number | null;
  /** "V, S, M" in that order; empty when the spell needs no component. */
  components: string;
  description: string | null;
  classRef: Ref | null;
  prepared: boolean;
  inSpellbook: boolean;
  granted: boolean;
  /** The feat whose pick gave the spell, whose casting ability it uses. */
  grantedBy?: Ref;
  attack: { ability: AbilityCode | null; bonus: number } | null;
  save: { ability: AbilityCode } | null;
  damage: SheetSpellDamage[];
  /** Types the caster may pick at cast time (Chromatic Orb, Dragon's Breath). */
  damageTypeChoices?: string[];
  heal: string | null;
  scaling: SheetSpellScaling[];
}

/** Whose feature text the sheet shows. */
export type FeatureOwnerKind =
  | 'class'
  | 'subclass'
  | 'species'
  | 'variant'
  | 'background'
  | 'feat';

export interface SheetFeatureContent {
  ref: Ref;
  name: string;
  description: string | null;
  ownerKind: FeatureOwnerKind;
  owner: Ref;
  ownerName: string;
  /** The feature's own level; null for a species, variant or background one. */
  level: number | null;
  /** The spells this feature's picks cast without a slot, if any. */
  freeCast?: 'at_will' | 'short_rest' | 'long_rest' | null;
  /** The pool that tracks a once-per-rest free cast; null for at-will. */
  freeCastResource?: Ref | null;
  /** The feature offers a Metamagic option choice. */
  metamagic?: boolean;
  /** The class feature this subclass feature adds to; both stay on the sheet. */
  expands?: { ref: Ref; name: string };
  /** When something the feature gave may be replaced. Absent means never. */
  changes?: ChoiceChange[];
}

/** An invocation the character has, and the picks one copy of it opens. */
export interface SheetInvocationContent {
  ref: Ref;
  name: string;
  description: string;
  opens: { key: string; choose: number; change: PickChange | null }[];
}

/** A Metamagic option the character can apply to a spell. `resource` is the
 *  pool its `cost` is spent from; null means the sheet only prints the cost. */
export interface SheetMetamagicContent {
  ref: Ref;
  name: string;
  description: string | null;
  cost: number;
  resource: Ref | null;
  effect?: PackMetamagicEffect | null;
}

/** A fixed spell a feature casts without a slot at a rest boundary. */
export interface SheetSpellFreeCast {
  /** What grants the cast: a feature, or the feat or invocation `held` says. */
  feature: Ref;
  /** The cast belongs to a feat or invocation the character already holds. */
  held?: true;
  spell: Ref;
  interval: 'at_will' | 'short_rest' | 'long_rest';
  /** The dice are not rolled: each counts as its highest number. */
  maximumDice?: boolean;
  /** The one-use pool; null for an at-will free cast. */
  resource?: Ref | null;
}

/** A category the character is trained in only for weapons that have at least
 *  one of `properties`: the Monk's Light, the Rogue's Finesse or Light. */
export interface SheetWeaponLimit {
  category: WeaponCategory;
  properties: WeaponProperty[];
}

export interface SheetTraining {
  armourTypes: ArmourType[];
  /** Categories the character is trained in whatever the weapon's properties. */
  weaponCategories: WeaponCategory[];
  weaponLimits: SheetWeaponLimit[];
  /** The tools and languages the character is trained in. They travel as refs
   *  as well as names so the view can name the standard ones in its own
   *  language and keep a pack's own wording otherwise. */
  tools: SheetTool[];
  languages: ContentChoice[];
}

export interface SheetTool extends ContentChoice {
  /** Null where the pack states none: the tool cannot be rolled. */
  ability: AbilityCode | null;
}

export interface SheetSkillContent {
  ref: Ref;
  name: string;
  ability: AbilityCode;
}

export interface SheetClassContent {
  ref: Ref;
  name: string;
  level: number;
  /** The die a short rest spends for this class. */
  hitDie: number;
  /** The unarmed damage die this class substitutes, at the reached level. */
  martialDie?: number | null;
  spellcastingAbility: AbilityCode | null;
  castingProgression: CastingProgression;
  preparedChange?: PreparedChange | null;
  cantripChange?: 'level_up' | 'long_rest_one' | null;
  /** When the picks of the class's grant slots may be replaced. */
  grantChanges?: PreparedChange[];
}

/** What the sheet computes from the character and the content. */
export interface SheetDerived {
  proficiencyBonus: number;
  armourClass: number;
  /** Before a manual override: the sheet prints both so the source is never
   *  hidden. */
  armourClassBase: number;
  initiative: number;
  speed: number | null;
  speedBase: number | null;
  /** Every mode the character has: walk, plus each mode an effect names. */
  speeds: SheetSpeed[];
  /** The highest range for each sense the character has. */
  senses: SheetSense[];
  saves: SavingThrowSummary[];
  skills: SkillSummary[];
  passives: PassiveSummary[];
  spellcasting: SpellcastingSummary[];
  /** Whether the initiative roll already adds a proficiency bonus (Alert). */
  initiativeProficient: boolean;
}

/** One movement mode as the derived panel prints it. */
export interface SheetSpeed {
  kind: SpeedKind;
  value: number;
}

export interface SavingThrowSummary {
  ability: AbilityCode;
  proficient: boolean;
  modifier: number;
}

export interface SkillSummary {
  ref: Ref;
  name: string;
  ability: AbilityCode;
  proficient: boolean;
  expertise: boolean;
  modifier: number;
}

export interface PassiveSummary {
  ref: Ref;
  name: string;
  value: number;
}

export interface SpellcastingSummary {
  class: Ref;
  className: string;
  ability: AbilityCode;
  saveDc: number;
  attackBonus: number;
}

export interface SheetCombatSave {
  hp: Character['hp'];
  /** Null for milestone levelling. */
  experiencePoints: Character['experiencePoints'];
  inspiration: boolean;
  rests: Character['rests'];
  /** The carried rows, replaced as a set: the sheet's AC reads them. */
  items: Character['items'];
  goldCp: number;
  coins?: Character['coins'];
  resources: CharacterResource[];
  activeEffects: ActiveEffect[];
  concentration: ConcentrationState | null;
  combat: CombatState;
  conditions: CharacterCondition[];
  uses: CharacterEffectUses[];
  /** A feature action's once-per-rest uses. */
  actionUses: CharacterActionUse[];
  spellSlots: CharacterSpellSlotSpend[];
  rollLog: CharacterRollLogEntry[];
  armourClassOverride: number | null;
  speedOverride: number | null;
  rollPreferences?: RollPreferences;
  shortcuts?: SheetShortcuts;
}

/** The tracker's own vocabulary, kept separate from the content model. */
export type ArmourTraining = ArmourType;
