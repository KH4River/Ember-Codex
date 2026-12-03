import type { DisplayText } from '../i18n/messages';

import type {
  AbilityCode,
  ArmourType,
  AttackProficiency,
  CastingProgression,
  MasteryProperty,
  PackAbilityDamage,
  PackDuration,
  Ref,
  WeaponCategory,
  WeaponProperty,
} from './ContentPack';
export type { AttackProficiency, PackAbilityDamage } from './ContentPack';
import type {
  ArmourChoice,
  Character,
  CharacterCondition,
  CharacterEffectUses,
  CharacterRollLogEntry,
  CharacterSpellSlotSpend,
  ContentChoice,
} from './Character';

export type ResourceTermKind =
  | 'constant'
  | 'class_level'
  | 'character_level'
  | 'ability_modifier'
  | 'proficiency_bonus'
  | 'half_level'
  | 'manual';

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
  /** Omitted means all. */
  amount?: number;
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
  recovery: PackResourceRecovery[];
}

export type PackAbilityCost =
  | { kind: 'resource'; resource: Ref; amount: number }
  | { kind: 'spell_slot'; level: number; amount?: number }
  | { kind: 'use'; amount?: number };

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
  | { kind: 'damage'; dice: string; type: Ref; label?: string }
  | { kind: 'heal'; dice: string; label?: string }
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
      name: string;
      duration?: PackDuration;
      condition?: Ref;
      concentration?: boolean;
      note?: string;
    }
  | { kind: 'spend'; resource: Ref; amount: number }
  | { kind: 'regain'; resource: Ref; amount: number }
  | { kind: 'note'; text: string };

export interface PackAbilityAction {
  key: string;
  name: string;
  activation: 'action' | 'bonus_action' | 'reaction' | 'free' | 'manual';
  note?: string;
  costs?: PackAbilityCost[];
  steps?: PackAbilityStep[];
}

// ---- Character state ----

export interface CharacterResource {
  resource: Ref;
  spent: number;
  maxOverride: number | null;
  shortRestGeneration: number;
  longRestGeneration: number;
}

export interface ActiveEffect {
  id: number;
  spell: Ref | null;
  feature: Ref | null;
  item: Ref | null;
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
  terms: PackResourceTerm[];
  /** The content's uses table, empty when the max comes from the terms. */
  maxByLevel: { level: number; max: number }[];
  /** The floor after the table or the term sum. */
  minimum: number;
  recovery: PackResourceRecovery[];
  manual: boolean;
}

export interface SheetResource extends ResourceDetail {
  /** The owner level the table is read at: class level for a class feature,
   *  character level for a species or background feature. */
  level: number;
  spent: number;
  maxOverride: number | null;
  shortRestGeneration: number;
  longRestGeneration: number;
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
  kind: PackAbilityStep['kind'];
  label: DisplayText;
  ability: AbilityCode | null;
  /** What adds the proficiency bonus: weapon training, the spellcasting class
   *  or nothing. A weapon the character is untrained with reads 'none'. */
  proficiency: AttackProficiency;
  bonus: number;
  /** A flat added to each damage roll: the ability modifier and the weapon's
   *  own bonus. Content steps carry 0 and roll their dice as written. */
  damageBonus: number;
  dc: number | null;
  damage: PackAbilityDamage[];
  dice: string | null;
  note: string | null;
  duration: PackDuration | null;
  condition: Ref | null;
  concentration: boolean;
  resource: Ref | null;
  amount: number | null;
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
  /** Weapon and unarmed rows: the reach or the normal/long pair, in feet. */
  range?: ActionRange | null;
  /** Spell rows: the pack's own words ("120 feet", "Self"), because a spell's
   *  range is prose rather than a pair of numbers. */
  rangeText?: string | null;
  /** Weapon attacks only: attacks the Attack action grants. */
  attacks?: number;
  /** Spells only: the slot level the cast uses, 0 for a cantrip. */
  slotLevel?: number;
  /** Spells only: the slot pool the cast spends from. Null when nothing is
   *  spent (a cantrip, a ritual or a granted spell). */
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
  | 'reroll_lower';

export interface SheetEffectAbilityModifier {
  ability: AbilityCode;
  /** Added to the ability's modifier, per the schema's contract. */
  amount: number;
  maxScore: number;
  maxDelta: number | null;
  setsToPersonalMax: boolean;
}

export interface SheetEffectRollModifier {
  scope: EffectRollScope;
  /** The scope's own ability filter; null means any ability. */
  ability: AbilityCode | null;
  kind: EffectRollKind;
  amount: number;
  dice: string | null;
  damageType: Ref | null;
  trigger: string | null;
}

export type EffectConditionRelation = 'resistant' | 'immune' | 'vulnerable';

export interface SheetEffectConditionModifier {
  condition: Ref;
  relation: EffectConditionRelation;
}

export interface SheetEffectRecharge {
  interval: 'short_rest' | 'long_rest' | 'permanent';
  max: number;
  shortRestReturns: number | null;
}

/** One effect a character owns, flattened whatever the owner was. An effect
 *  attached to an invocation, a feat, an item, a feature, a species, a variant
 *  or a background arrives in this one shape. */
export interface SheetEffect {
  ref: Ref;
  /** The content row that carries the effect. */
  source: Ref;
  name: string;
  speedDelta: number;
  darkvision: number | null;
  abilityModifiers: SheetEffectAbilityModifier[];
  rollModifiers: SheetEffectRollModifier[];
  critThreshold: number | null;
  weaponProperties: WeaponProperty[];
  conditionModifiers: SheetEffectConditionModifier[];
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
  armour: ArmourChoice | null;
  weapon: SheetWeaponContent | null;
}

export interface SheetSpellDamage {
  dice: string;
  type: Ref;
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
  /** "V, S, M" in that order; empty when the spell needs no component. */
  components: string;
  description: string | null;
  classRef: Ref | null;
  prepared: boolean;
  inSpellbook: boolean;
  granted: boolean;
  attack: { ability: AbilityCode | null; bonus: number } | null;
  save: { ability: AbilityCode } | null;
  damage: SheetSpellDamage[];
  heal: string | null;
  scaling: SheetSpellScaling[];
}

/** Whose feature text the sheet shows. */
export type FeatureOwnerKind =
  | 'class'
  | 'subclass'
  | 'species'
  | 'variant'
  | 'background';

export interface SheetFeatureContent {
  ref: Ref;
  name: string;
  description: string | null;
  ownerKind: FeatureOwnerKind;
  owner: Ref;
  ownerName: string;
  /** The feature's own level; null for a species, variant or background one. */
  level: number | null;
}

export interface SheetTraining {
  armourTypes: ArmourType[];
  weaponCategories: WeaponCategory[];
  /** The tools and languages the character is trained in. They travel as refs
   *  as well as names so the view can name the standard ones in its own
   *  language and keep a pack's own wording otherwise. */
  tools: ContentChoice[];
  languages: ContentChoice[];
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
  spellcastingAbility: AbilityCode | null;
  castingProgression: CastingProgression;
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
  saves: SavingThrowSummary[];
  skills: SkillSummary[];
  passives: PassiveSummary[];
  spellcasting: SpellcastingSummary[];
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
  inspiration: boolean;
  rests: Character['rests'];
  /** The carried rows, replaced as a set: the sheet's AC reads them. */
  items: Character['items'];
  resources: CharacterResource[];
  activeEffects: ActiveEffect[];
  concentration: ConcentrationState | null;
  combat: CombatState;
  conditions: CharacterCondition[];
  uses: CharacterEffectUses[];
  spellSlots: CharacterSpellSlotSpend[];
  rollLog: CharacterRollLogEntry[];
  armourClassOverride: number | null;
  speedOverride: number | null;
}

/** The tracker's own vocabulary, kept separate from the content model. */
export type ArmourTraining = ArmourType;
