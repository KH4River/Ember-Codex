import type {
  AbilityCode,
  ArmourType,
  PackDuration,
  Ref,
} from './ContentPack';
import type {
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
  recovery: PackResourceRecovery[];
  manual: boolean;
}

export interface SheetResource extends ResourceDetail {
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
}

/** The tracker's own vocabulary, kept separate from the content model. */
export type ArmourTraining = ArmourType;
