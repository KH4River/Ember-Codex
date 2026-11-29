import type {
  AbilityCode,
  ArmourType,
  PackDuration,
  Ref,
} from './ContentPack';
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

export interface PackAbilityDamage {
  dice: string;
  type: Ref;
}

export type PackAbilityStep =
  | {
      kind: 'attack';
      ability: AbilityCode;
      proficient?: boolean;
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
  label: string;
  resource: Ref | null;
  level: number | null;
  amount: number;
}

export interface ActionStep {
  kind: PackAbilityStep['kind'];
  label: string;
  ability: AbilityCode | null;
  proficient: boolean;
  bonus: number;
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
  name: string;
  activation: PackAbilityAction['activation'];
  note: string | null;
  ownerKind: 'feature' | 'spell' | 'item';
  owner: Ref;
  costs: ActionCost[];
  steps: ActionStep[];
}

export interface SheetData {
  character: Character;
  resources: SheetResource[];
  actions: ActionDetail[];
  activeEffects: ActiveEffect[];
  concentration: ConcentrationState | null;
  combat: CombatState;
  conditions: CharacterCondition[];
  uses: CharacterEffectUses[];
  spellSlots: CharacterSpellSlotSpend[];
  rollLog: CharacterRollLogEntry[];
  /** Content the derived panel needs: the ability behind each skill, the
   *  casting ability of each class, the carried items' armour and the
   *  species speed. The character stores refs; these are the definitions. */
  skills: SheetSkillContent[];
  classes: SheetClassContent[];
  items: SheetItemContent[];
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

export interface SheetItemContent {
  ref: Ref;
  name: string;
  armour: ArmourChoice | null;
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
  spellcastingAbility: AbilityCode | null;
}

/** What the sheet computes from the character and the content. */
export interface SheetDerived {
  proficiencyBonus: number;
  armourClass: number;
  initiative: number;
  speed: number | null;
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
