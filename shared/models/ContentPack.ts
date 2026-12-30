/**
 * The JSON types of a content pack, mirroring 001_initial.sql. Never in a pack
 * file: `source_id` (identity is `source.key`), `imported_at` (per-user),
 * `xp_threshold` (no key), and `damage_modifier` (exported inline on its
 * referrer). shared/packs/mapping.ts maps names to columns.
 */

import type { PackAbilityAction, PackResource } from './Sheet';

// ---- Vocabulary, referenced by code rather than by key ----

/** `ability.code`. Closed vocabulary, six values, seeded by the migration. */
export type AbilityCode = 'STR' | 'DEX' | 'CON' | 'INT' | 'WIS' | 'CHA';

export type FeatCategory = 'origin' | 'general' | 'fighting_style' | 'epic_boon';

/** `class_grant_kind.code`. A fifth mechanic is a seed INSERT, not a schema
 *  change, so a pack may use a value this union does not list. */
export type KnownGrantKind =
  | 'asi_or_feat'
  | 'epic_boon'
  | 'fighting_style'
  | 'weapon_mastery';

export type CastingProgression = 'none' | 'full' | 'half' | 'third' | 'pact';

/** When a class may change its prepared spells, and how many. */
export type PreparedChange = 'level_up' | 'long_rest_one' | 'long_rest_any';

/** When a pick already made may change, and how many of its feature's picks.
 *  `short_rest_one` is a short or a long rest. */
export type ChoiceChange = PreparedChange | 'short_rest_one';

/** A subclass that casts on its own. The schema has no pact subclass, so the
 *  union stops at `third` — Eldritch Knight and Arcane Trickster. */
export type SubclassCasting = 'none' | 'full' | 'half' | 'third';

export const FEATURE_CHOICE_KINDS = [
  'skill',
  'skill_expertise',
  'tool',
  'language',
  'origin_feat',
  'ability',
  'spell',
  'spellbook',
  'feature_option',
  'invocation',
  'metamagic',
  'fighting_style',
  'skill_or_tool',
  'known_cantrip',
] as const;

export type FeatureChoiceKind = (typeof FEATURE_CHOICE_KINDS)[number];

export type RollScope =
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

export type SpeciesSize = 'tiny' | 'small' | 'medium' | 'large' | 'huge' | 'gargantuan';
export type VariantKind = 'lineage' | 'ancestry' | 'legacy';
export type ArmourType = 'light' | 'medium' | 'heavy' | 'shield';
export type WeaponCategory = 'simple_melee' | 'simple_ranged' | 'martial_melee' | 'martial_ranged';
export type WeaponProperty =
  | 'finesse' | 'versatile' | 'heavy' | 'light' | 'loading'
  | 'reach' | 'thrown' | 'two_handed' | 'ammunition' | 'improvised';
export type MasteryProperty =
  | 'cleave' | 'graze' | 'nick' | 'push' | 'sap' | 'slow' | 'topple' | 'vex';
/** What an attack step adds the proficiency bonus for. */
export type AttackProficiency = 'weapon' | 'spell' | 'none';
export type SpellSchool =
  | 'abjuration' | 'conjuration' | 'divination' | 'enchantment'
  | 'evocation' | 'illusion' | 'necromancy' | 'transmutation';
export type RestInterval = 'short_rest' | 'long_rest';
/** `permanent` means the effect never recovers. */
export type RechargeInterval = RestInterval | 'permanent';
export type DamageRelation = 'resistant' | 'immune' | 'vulnerable';
export type RollModifierKind =
  | 'advantage' | 'disadvantage' | 'flat'
  | 'dice' | 'reroll_higher' | 'reroll_lower'
  | 'proficiency' | 'ability' | 'level';

/** When a roll modifier applies. `always` is the absence of a condition. */
export type PackRollCondition =
  | { kind: 'proficient' }
  | { kind: 'not_proficient' }
  | { kind: 'ability_at_least'; ability: AbilityCode; score: number };
export type SpellDamageSelection = 'fixed' | 'choice';
export type SpellDamageDelivery =
  | 'cast' | 'aura' | 'bonus_action' | 'pool' | 'beam' | 'environmental';

/** A reference to another row: `skyriding` is this pack's own row, else a
 *  global one; `srd-5.2.1/fireball` is that named pack. */
export type Ref = string;

// ---- The envelope ----

export interface PackSource {
  key: string;
  name: string;
  version: string;
  /** UI/content language of this edition. Absent means `en`. */
  locale?: string;
  /** NULL means original content the user owns, which needs no credit. */
  license: string | null;
  /** Required whenever `license` is set. A CHECK enforces that in the DB. */
  attribution: string | null;
}

export interface PackFile {
  format: 'ember-codex.pack';
  /** The release baseline. New collections are part of version 1 until the
   *  format genuinely breaks; the app has not shipped a pack to users yet. */
  formatVersion: 1;
  source: PackSource;

  /** Every collection is optional; absent means "this pack adds none". */
  skills?: PackSkill[];
  tools?: PackTool[];
  languages?: PackLanguage[];
  conditions?: PackCondition[];
  species?: PackSpecies[];
  backgrounds?: PackBackground[];
  classes?: PackClass[];
  /** Subclasses for a class another pack already declares. The class ref may be
   *  this pack's own key or `other-pack/class`. */
  subclasses?: PackSubclassEntry[];
  /** Features this pack adds to a subclass another pack already declares. */
  subclassFeatures?: PackSubclassFeatures[];
  feats?: PackFeat[];
  spells?: PackSpell[];
  effects?: PackEffect[];
  items?: PackItem[];
  invocations?: PackInvocation[];
  metamagics?: PackMetamagic[];
  premades?: PackPremade[];
}

// ---- Pack-extensible vocabulary ----
//
// A pack may ADD these but may not REDEFINE a slug that already exists
// globally. That rule is app-level, not a CHECK, because it compares the
// incoming file against rows that already exist -- and it is what makes the
// bare-key resolution in references.ts unable to tie.

export interface PackSkill {
  key: string;
  name: string;
  /** Required even for a custom skill: it is still a check against an
   *  ability, and `ability` stays closed vocabulary. */
  ability: AbilityCode;
}

export interface PackTool {
  key: string;
  name: string;
  isArtisan: boolean;
  /** The ability its checks use. Without one the tool cannot be rolled. */
  ability?: AbilityCode;
}

export interface PackLanguage {
  key: string;
  name: string;
}

export interface PackCondition {
  key: string;
  name: string;
  description?: string;
}

// ---- Origin content ----

export interface PackSpecies {
  key: string;
  name: string;
  size: SpeciesSize;
  /** Feet per round. */
  speed: number;
  /** Nested rather than a sibling collection: a variant cannot exist without
   *  its species. */
  variants?: PackSpeciesVariant[];
  features?: PackFeature[];
}

export interface PackSpeciesVariant {
  key: string;
  name: string;
  variantKind: VariantKind;
  features?: PackFeature[];
  /** A variant grants spells through its features: granted_spell keys on a
   *  feature and has no variant key. */
}

export interface PackGrantedSpell {
  spell: Ref;
  /** NULL means the spell is granted at every level. */
  grantLevel: number | null;
  replaceable: boolean;
  /** Replaceable only: after a long rest a spell of the same level from this
   *  class's list may take its place. */
  swapClass?: Ref;
}

export interface PackBackground {
  key: string;
  name: string;
  description?: string;
  /** Exactly three. App-enforced: a CHECK cannot count rows in another table. */
  abilities: AbilityCode[];
  originFeats?: Ref[];
  /** Fixed skill and tool grants (Acolyte: Insight, Religion). */
  skills?: PackSkillRef[];
  tools?: PackToolRef[];
  /** Backgrouds have a proficiency choice too (Soldier: one Gaming Set). */
  toolChoice?: PackProficiencyChoice;
  startingEquipment?: PackStartingEquipment[];
  features?: PackFeature[];
}

// ---- Classes ----

export interface PackMulticlassTraits {
  tools?: PackToolRef[];
  skillChoice?: PackProficiencyChoice;
  toolChoice?: PackProficiencyChoice;
  armourTypes?: ArmourType[];
  weaponCategories?: WeaponCategory[];
}

export interface PackClass {
  key: string;
  name: string;
  hitDie: 6 | 8 | 10 | 12;
  spellcastingAbility: AbilityCode | null;
  castingProgression: CastingProgression;
  grants?: PackGrant[];
  cantripCounts?: PackCantripCount[];
  cantripDamageDice?: PackCantripDamageDice[];
  preparedCounts?: PackPreparedCount[];
  /** The attacks one Attack action grants, by class level. Omitted means 1. */
  attackCounts?: PackAttackCount[];
  /** The unarmed damage die the class substitutes, by class level. */
  martialDieByLevel?: { level: number; dieSides: number }[];
  /** Other class lists this class prepares from, from a class level, without
   *  changing how many spells it prepares. The class's own list is implicit. */
  preparedPool?: { level: number; classes: Ref[] }[];
  spellSlots?: PackSpellSlot[];
  slotRecovery: RestInterval | null;
  /** Omitted means one on gaining a level. */
  preparedChange?: PreparedChange;
  /** When one cantrip may be replaced. Omitted means never. */
  cantripChange?: 'level_up' | 'long_rest_one';
  /** When the picks of a grant slot may be replaced: weapon masteries, a
   *  Fighting Style feat. */
  grantChanges?: { kind: KnownGrantKind; change: PreparedChange }[];
  savingThrows?: AbilityCode[];
  /** Fixed grants. A choice is `skillChoice`, not a pool hidden in `skills`. */
  skills?: PackSkillRef[];
  tools?: PackToolRef[];
  skillChoice?: PackProficiencyChoice;
  toolChoice?: PackProficiencyChoice;
  armourTypes?: ArmourType[];
  weaponCategories?: WeaponCategory[];
  /**
   * A weapon in `category` is mastery-eligible only if it has at least one of
   * `properties`. The rows are alternatives: Finesse OR Light, not both.
   * `category` must also appear in `weaponCategories`.
   */
  masteryRequirements?: PackMasteryRequirement[];
  /**
   * The ability gate for taking this class as one of several. Each entry is
   * a group: `choose` of its `from` abilities must reach `minScore`, so the
   * Fighter's "Strength or Dexterity 13" is one group of two abilities and
   * the Paladin's "Strength and Charisma 13" is two groups of one.
   */
  multiclassPrereqs?: PackMulticlassPrereq[];
  /** What the class gives when it is not the first one. Absent means the pack
   *  does not say, and the class grants everything it starts with. */
  multiclass?: PackMulticlassTraits;
  spells?: Ref[];
  startingEquipment?: PackStartingEquipment[];
  resources?: PackResource[];
  features?: PackFeature[];
  subclasses?: PackSubclass[];
}

/** One class or background package. Entries are items, money or a nested
 *  choice from a fixed pool. */
export interface PackStartingEquipment {
  key: string;
  name: string;
  entries: PackStartingEquipmentEntry[];
}

export type PackStartingEquipmentEntry =
  | { item: Ref; quantity: number }
  | { moneyCp: number }
  | { choose: number; from: Ref[] };

export interface PackDuration {
  kind:
    | 'rounds'
    | 'minutes'
    | 'hours'
    | 'until_rest'
    | 'until_save'
    | 'until_dispelled'
    | 'permanent'
    | 'manual';
  amount?: number;
  /** Breakpoints; the highest at or below the owner's level wins. Rage is 1
   *  minute, and 10 minutes from Barbarian level 15. */
  amountByLevel?: { level: number; amount: number }[];
  expiresOn?: 'turn_start' | 'turn_end';
  concentration?: boolean;
}

export interface PackMasteryRequirement {
  category: WeaponCategory;
  properties: WeaponProperty[];
}

export interface PackMulticlassPrereq {
  choose: number;
  minScore: number;
  from: AbilityCode[];
}

/** A pool plus the number the player must choose from it. */
export interface PackProficiencyChoice {
  choose: number;
  from: Ref[];
}

export interface PackGrant {
  level: number;
  kind: string;
  opens: number;
}

export interface PackCantripCount {
  level: number;
  cantrips: number;
}

export interface PackCantripDamageDice {
  spell: Ref;
  fromLevel: number;
  dice: string;
}

export interface PackPreparedCount {
  level: number;
  maxPrepared: number;
}

export interface PackAttackCount {
  level: number;
  attacks: number;
}

export interface PackSpellSlot {
  level: number;
  slotLevel: number;
  slotCount: number;
}

/** `class_skill`, as an object so a junction can grow columns later without
 *  changing every pack file already written. */
export interface PackSkillRef {
  skill: Ref;
}

export interface PackToolRef {
  tool: Ref;
}

export interface PackSubclass {
  key: string;
  name: string;
  unlockLevel: number;
  /** The level the subclass is usually taken from; creation says so below it
   *  and never blocks. A hero class names 3. */
  recommendedLevel?: number;
  skills?: PackSkillRef[];
  tools?: PackToolRef[];
  armourTypes?: ArmourType[];
  /** Set when the subclass casts even if its class does not. */
  spellcastingAbility?: AbilityCode | null;
  /** A third caster adds its class level divided by three to the shared caster
   *  level. Absent means `none`. */
  castingProgression?: SubclassCasting;
  cantripCounts?: PackCantripCount[];
  preparedCounts?: PackPreparedCount[];
  spellSlots?: PackSpellSlot[];
  /** The subclass's own pickable spell list, added to the class list. */
  spells?: Ref[];
  features?: PackFeature[];
}

/** A subclass for a class this pack does not declare; `class` is a ref. */
export interface PackSubclassEntry extends PackSubclass {
  class: Ref;
}

/** Features this pack gives to a subclass it does not declare; `subclass` is a
 *  ref to an installed subclass. They may replace or expand a feature of that
 *  subclass's own class, as a feature the subclass declares itself may. */
export interface PackSubclassFeatures {
  subclass: Ref;
  features: PackFeature[];
}

// ---- Features ----
//
// `feature` has exactly one of five owner columns, and the owner is implied
// by which collection it is nested in. The CHECK at 001_initial.sql:259-265
// is therefore unrepresentable to violate in JSON.

export interface PackFeature {
  key: string;
  name: string;
  description: string;
  /** NULL, or 20 for a capstone. */
  level: number | null;
  /** A subclass feature takes the place of this feature of the subclass's own
   *  class once the character has it. Only a subclass feature may name one. */
  replaces?: Ref;
  /** A subclass feature that adds to this feature of the subclass's own class
   *  and leaves it in place. Only a subclass feature may name one. */
  expands?: Ref;
  spells?: Ref[];
  grantedSpells?: PackGrantedSpell[];
  effects?: PackEffect[];
  damageModifiers?: PackDamageModifierRef[];
  resources?: PackResource[];
  actions?: PackAbilityAction[];
  /** Feature-granted choices: a skill, an expertise, a named order, and so on. */
  choices?: PackFeatureChoice[];
  /** Named options offered by a feature_option choice. A child feature keeps
   *  the same owner as its parent. */
  options?: PackFeature[];
  /** A child feature can grant training without changing the class-wide rows. */
  armourTypes?: ArmourType[];
  weaponCategories?: WeaponCategory[];
  /** The spells this feature's picks cast no slot for, and the pool that
   *  tracks the free use. Omitted for an at-will feature. */
  freeCast?: 'at_will' | 'short_rest' | 'long_rest';
  freeCastResource?: Ref;
  /** Fixed spells this feature casts without a slot at a rest boundary. */
  freeSpells?: PackFreeSpell[];
  /** One prepared spell may be replaced after a short rest (Memorize Spell). */
  preparedChange?: 'short_rest_one';
}

/** A fixed spell cast without a slot at a rest boundary. */
export interface PackFreeSpell {
  spell: Ref;
  interval: 'short_rest' | 'long_rest';
  /** The one-use pool; omitted for an at-will free cast. */
  resource?: Ref;
}

export interface PackFeatureChoice {
  key: string;
  kind: FeatureChoiceKind | string;
  choose?: number;
  /** Total at that level, not an increment. Level is the owner's level. */
  counts?: { level: number; count: number }[];
  /** Absent means "any legal choice for this kind". */
  options?: PackFeatureChoiceOption[];
  /** A spell choice's list: the owning class by default, the character's
   *  spellbook, or every installed class. */
  pool?: 'class_spell' | 'spellbook' | 'any_class';
  /** A spell choice that draws from this class's list, whatever spells any
   *  pack puts on it. Mind Sliver is offered once a pack lists it for the
   *  Warlock. */
  spellClass?: Ref;
  /** Several class lists to draw from at once. */
  spellClasses?: Ref[];
  /** Only spells of this school. */
  spellSchool?: SpellSchool;
  /** The inclusive level band the choice offers; 0 is a cantrip. */
  minSpellLevel?: number;
  maxSpellLevel?: number;
  /** An `ability` choice that raises the picked score by this much. */
  abilityBonus?: number;
  /** The score the bonus respects; omitted means the ASI cap of 20. */
  abilityMax?: number;
  /** `counts` are keyed by owner level (default) or the proficiency bonus. */
  countBasis?: 'level' | 'proficiency';
  /** A `spell` choice that offers ritual spells only. */
  ritualOnly?: boolean;
  /** When a pick may be replaced. Omitted means never. */
  change?: ChoiceChange;
  /** The invocation that opens the choice. Omitted means the feature does. */
  invocation?: PackInvocationChoice;
}

/** What a `known_cantrip` pick must do; `ranged_damage` is a range of 10 feet
 *  or more. */
export type CantripNeed = 'damage' | 'ranged_damage' | 'attack_damage';

/** A choice opened by an invocation, once for each time it is taken. */
export interface PackInvocationChoice {
  ref: Ref;
  cantripNeeds?: CantripNeed;
  /** Only spells the character does not have prepared already. */
  unpreparedOnly?: boolean;
  /** Every pick may be made again after a short or a long rest. */
  everyRest?: boolean;
}

export type PackFeatureChoiceOption =
  | { skill: Ref }
  | { tool: Ref }
  | { language: Ref }
  | { feat: Ref }
  | { spell: Ref }
  | { ability: AbilityCode }
  | { feature: Ref }
  | { invocation: Ref }
  | { metamagic: Ref }
  | { text: string };

// ---- Feats ----

export interface PackFeat {
  key: string;
  name: string;
  description: string;
  category: FeatCategory;
  abilityPrereqs?: PackAbilityPrereq[];
  /** `any` reads the ability rows as alternatives. Omitted means all. */
  abilityPrereqMode?: 'all' | 'any';
  minLevel?: number;
  repeatable?: boolean;
  featurePrereqs?: PackFeaturePrereqGroup[];
  prereqText?: string;
  effects?: PackEffect[];
  /** The picks the feat opens: an ability increase, a ritual list, a skill. */
  choices?: PackFeatureChoice[];
  /** Pools of limited uses the feat grants. */
  resources?: PackResource[];
  /** The spells the feat's own `spell` picks name cost no slot at this
   *  interval, counted in `freeCastResource`. */
  freeCast?: 'at_will' | 'short_rest' | 'long_rest';
  freeCastResource?: Ref;
  /** Fixed spells the feat casts without a slot at a rest boundary. */
  freeSpells?: PackFreeSpell[];
  /** Spells the character always has prepared while the feat is held. */
  grantedSpells?: Ref[];
}

/** One group is one prerequisite: `choose` of `from` must be present. */
export interface PackFeaturePrereqGroup {
  choose: number;
  from: Ref[];
}

export interface PackAbilityPrereq {
  ability: AbilityCode;
  minScore: number;
}

// ---- Invocations ----

export interface PackInvocation {
  key: string;
  name: string;
  description: string;
  minLevel?: number;
  repeatable?: boolean;
  featurePrereqs?: Ref[];
  invocationPrereqs?: Ref[];
  subclassPrereqs?: Ref[];
  effects?: PackEffect[];
  /** Pools of limited uses the invocation grants. */
  resources?: PackResource[];
  /** Spells cast without a slot, as spells of the Warlock. */
  freeSpells?: PackInvocationSpell[];
}

export interface PackInvocationSpell {
  spell: Ref;
  interval: 'at_will' | 'long_rest';
  /** The one-use pool of a `long_rest` cast. */
  resource?: Ref;
  /** The dice are not rolled: each counts as its highest number. */
  maximumDice?: boolean;
}

/** A Sorcerer Metamagic option: a point cost and the pool it spends. A pack
 *  that omits `resource` gets the cost in the text without a tracker. */
export interface PackMetamagic {
  key: string;
  name: string;
  description?: string | null;
  cost: number;
  resource?: Ref;
  effect?: PackMetamagicEffect;
}

/** The one thing a Metamagic option changes about a cast. The sheet applies
 *  what it can (activation, attack advantage, damage type, range, duration,
 *  components) and prints `note` for the rest. */
export interface PackMetamagicEffect {
  activation?: 'bonus_action';
  attackMode?: 'advantage';
  saveMode?: 'disadvantage';
  /** The damage types the player may choose for this cast. */
  damageTypes?: string[];
  rangeMultiplier?: number;
  durationMultiplier?: number;
  components?: 'none';
  targets?: number;
  note?: string;
}

// ---- Effects ----

export interface PackEffect {
  key: string;
  name: string;
  description?: string;
  /** A constant this effect contributes: the 10 in Unarmored Defense. */
  baseValue: number;
  /** A base AC formula (Unarmored Defense, Mage Armor) or a flat AC bonus
   *  (Shield). Kept apart from `modifiers`, which moves ability scores. */
  armourClass?: PackEffectArmourClass;
  /** The older single walk row. Read as `speeds: [{ kind: 'walk', … }]`. */
  speed?: PackEffectSpeed;
  /** One entry per movement mode. */
  speeds?: PackEffectSpeed[];
  /** The older darkvision row. Read as a `darkvision` sense. */
  darkvision?: PackEffectDarkvision;
  senses?: PackSense[];
  crit?: PackEffectCrit;
  size?: SpeciesSize;
  weaponProperties?: WeaponProperty[];
  languages?: Ref[];
  conditionModifiers?: PackConditionModifier[];
  damageModifiers?: PackDamageModifierRef[];
  saveProficiencies?: AbilityCode[];
  /** An action this effect's owner takes with a different activation. */
  actionOverrides?: PackActionOverride[];
  /** Extra actions the window grants (Action Surge). */
  extraActions?: number;
  /** Hit point maximum added for each level the owner has: 1 for Dwarven
   *  Toughness (character level) and Draconic Resilience (Sorcerer level). */
  hpMaxPerLevel?: number;
  weaponStyle?: PackWeaponStyle;
  /** The magic items the owner can attune to, when more than three. */
  attunementMax?: number;
  cantripRange?: PackCantripRange;
  rollModifiers?: PackRollModifier[];
  recharge?: PackRecharge;
  modifiers?: PackAbilityModifier[];
  /** Rules that change a roll in a way no modifier states. */
  traits?: PackEffectTrait[];
  /** The effect applies only while this other one is open. */
  whileActive?: Ref;
}

export type EffectTraitKind =
  /** A 1 on the d20 of a check, attack or save is rolled again. */
  | 'reroll_ones'
  /** A d20 lower than `amount` counts as it, with a proficient skill or tool. */
  | 'proficient_check_minimum'
  /** A check or save of `ability` is never lower than its score. */
  | 'score_floor'
  /** Advantage on the save that keeps Concentration. */
  | 'concentration_advantage'
  /** A death save of `amount` or higher counts as a 20. */
  | 'death_save_twenty'
  /** Healing cast with a slot restores `amount` plus the slot level more. */
  | 'heal_slot_bonus'
  /** Healing dice of a spell, or of an action that spends `resource`, are not
   *  rolled: each counts as its highest number. */
  | 'heal_maximum'
  /** Healing someone else with a slot gives the caster `amount` plus its level. */
  | 'heal_caster_bonus'
  | 'long_rest_inspiration'
  /** A slot of level 1 to 4 is kept when a d4 rolls its level. */
  | 'spell_recall'
  /** `spell` rolls dice of `amount` sides. */
  | 'spell_die'
  | 'pact_weapon'
  /** The Attack action makes `amount` attacks with the pact weapon. */
  | 'pact_weapon_attacks';

export interface PackEffectTrait {
  kind: EffectTraitKind;
  amount?: number;
  ability?: AbilityCode;
  spell?: Ref;
  resource?: Ref;
}

/** From `ownerLevel`, a cantrip of the class with at least `minRange` feet of
 *  range reaches `bonusRange` feet further. */
export interface PackCantripRange {
  class: Ref;
  ownerLevel?: number;
  minRange: number;
  bonusRange: number;
  /** `bonusRange` is multiplied by the level in the class. */
  perLevel?: boolean;
  /** Only the cantrips picked for the invocation that carries the effect. */
  picked?: boolean;
}

/** A standard action whose activation the effect changes. */
export interface PackActionOverride {
  /** `core` action key: `dash`, `disengage`, `dodge`, `hide`, `utilize` … */
  action: string;
  activation: 'action' | 'bonus_action' | 'reaction' | 'free';
}

export interface PackEffectSpeed {
  /** Omitted means `walk`, the column's backfill. */
  kind?: SpeedKind;
  speedDelta: number;
  /** `walk` only: the sum is multiplied by this. Haste writes 2. */
  multiplier?: number;
  /** A mode with a number of its own. Fly writes 60. */
  fixed?: number;
  /** `walk` only: breakpoints, the highest at or below the owner level wins. */
  byLevel?: { level: number; speedDelta: number }[];
}

/** A movement mode a speed row names. */
export type SpeedKind = 'walk' | 'fly' | 'climb' | 'swim' | 'hover';

/** A sense and its range in feet. */
export type SenseKind =
  | 'darkvision'
  | 'blindsight'
  | 'tremorsense'
  | 'truesight'
  /** Sight in Darkness, magical Darkness included. */
  | 'magical_darkness';

export interface PackSense {
  kind: SenseKind;
  rangeFeet: number;
}

export interface PackEffectArmourClass {
  /** `formula` replaces the unarmored base; `bonus` adds to the final AC;
   *  `minimum` raises a final AC that would be lower. */
  kind: 'formula' | 'bonus' | 'minimum';
  /** The base of a formula, the amount a bonus adds, or the minimum. */
  base: number;
  /** `formula` only: the abilities whose modifiers add to the base. */
  abilities?: AbilityCode[];
  /** Omitted means true for a formula and false for a bonus. */
  requiresNoArmour?: boolean;
  requiresNoShield?: boolean;
  /** Skips medium and heavy armour but allows light armour (Bladesong). */
  requiresNoHeavyArmour?: boolean;
  /** Applies only while Light, Medium or Heavy armour is worn (Defense). */
  requiresArmour?: boolean;
}

/** What a fighting style changes about a damage roll. */
export interface PackWeaponStyle {
  /** The extra attack of the Light property adds the ability modifier. */
  offHandModifier?: boolean;
  /** The least a damage die counts as with a melee weapon in two hands. */
  twoHandedMinimum?: number;
}

export interface PackEffectDarkvision {
  rangeFeet: number;
}

export interface PackEffectCrit {
  /** The d20 number that scores a critical hit. */
  threshold: number;
}

export interface PackConditionModifier {
  condition: Ref;
  relation: DamageRelation;
}

export interface PackRollModifier {
  /** `roll_scope.code`. */
  scope: string;
  kind: RollModifierKind;
  /** `flat` only; the bases are fractions of a value and write 0. */
  amount?: number;
  dice?: string;
  damageType?: Ref;
  triggerText?: string;
  /** The roll's ability filter; omitted means any. Two rows that differ only
   *  here are how "DEX saves" and "STR saves" coexist. */
  ability?: AbilityCode;
  /** `ability` only: the ability whose modifier the row scales. */
  basis?: AbilityCode;
  /** The fraction of the basis or proficiency bonus to add. Omitted means 1/1. */
  multiplier?: { numerator: number; denominator: number };
  when?: PackRollCondition;
  /** Breakpoints; the highest at or below the owner level wins. `dice` is a
   *  rider, `amount` a flat bonus. */
  byLevel?: { level: number; amount?: number; dice?: string }[];
  /** `turn` fires once per turn; `rest` once per rest. Omitted means always. */
  limit?: 'turn' | 'rest';
  /** Only attacks with weapons of this range. Omitted means any weapon. */
  weaponRange?: 'melee' | 'ranged';
  /** `spell_damage` only: the spells the bonus applies to. Omitted means any. */
  spell?: PackSpellFilter;
  /** Only checks with this skill. Omitted means any check. */
  skill?: Ref;
  /** The bonus is never lower than this. */
  minAmount?: number;
}

/** Every named part has to match. */
export interface PackSpellFilter {
  cantrip?: boolean;
  /** A spell cast as one of this class's. */
  class?: Ref;
  school?: SpellSchool;
  /** A spell that deals this damage. */
  damageType?: Ref;
  /** A cantrip picked for the invocation that carries the effect. */
  picked?: boolean;
}

export interface PackRecharge {
  interval: RechargeInterval;
  usesMax: number;
  shortRestReturns?: number;
  levelBonuses?: PackRechargeLevelBonus[];
}

export interface PackRechargeLevelBonus {
  classLevel: number;
  usesBonus: number;
}

export interface PackAbilityModifier {
  ability: AbilityCode;
  /** Added to that ability's MODIFIER, so 0 means "add the modifier". */
  amount: number;
  maxScore?: number;
  maxDelta?: number;
  setsToPersonalMax?: boolean;
}

/** Inline, not a collection: `damage_modifier` is derived from this pair. */
export interface PackDamageModifierRef {
  damageType: Ref;
  relation: DamageRelation;
  conditionsNote?: string;
}

// ---- Spells ----

export interface PackSpell {
  key: string;
  name: string;
  /** 0 = cantrip. */
  spellLevel: number;
  /** Classes whose list includes this spell when the pack does not declare
   *  them. A class the pack declares lists its spells on its own row. */
  classes?: Ref[];
  school: SpellSchool;
  castingTime: string;
  /** Named `spellRange`, not `range`: reserved in MySQL, keyword in SQLite. */
  spellRange: string;
  duration: string;
  concentration: boolean;
  ritual: boolean;
  verbal: boolean;
  somatic: boolean;
  material: boolean;
  materialCostCp: number;
  description?: string;
  damageTypes?: PackSpellDamageType[];
  effects?: PackEffect[];
  damageModifiers?: PackDamageModifierRef[];
  actions?: PackAbilityAction[];
  /** The spell attack roll. Omitted ability means the class's spellcasting one. */
  attack?: { ability?: AbilityCode; bonus?: number };
  /** The target's saving throw; the sheet logs the DC it produces. */
  save?: { ability: AbilityCode };
  damage?: PackAbilityDamage[];
  heal?: string;
  /** Keyed by slot level, or by character level for a cantrip. */
  scaling?: PackSpellScaling[];
}

export interface PackSpellScaling {
  level: number;
  damage?: PackAbilityDamage[];
  heal?: string;
  note?: string;
}

/** One dice expression and the damage type it deals. */
export interface PackAbilityDamage {
  dice: string;
  type: Ref;
  /** Spell damage only: rolled by hand, apart from the cast. */
  separate?: boolean;
  /** Spell damage only: its own saving throw, when not the spell's. */
  save?: AbilityCode;
}

export interface PackSpellDamageType {
  damageType: Ref;
  selection: SpellDamageSelection;
  delivery: SpellDamageDelivery;
}

// ---- Items ----

export interface PackItem {
  key: string;
  name: string;
  /** Pounds. */
  weight: number;
  costCp: number;
  description?: string;
  requiresAttunement: boolean;
  /** Omitted means mundane. An attunement requirement is not a substitute:
   *  a magic rope never asks to be attuned. */
  isMagicalItem?: boolean;
  /** Marks the item as ammunition, so a weapon can reference it. */
  ammunition?: boolean;
  weapon?: PackWeapon;
  armour?: PackArmour;
  effects?: PackEffect[];
  damageModifiers?: PackDamageModifierRef[];
  actions?: PackAbilityAction[];
}

export interface PackArmour {
  armourType: ArmourType;
  baseAc: number;
  /** Omitted means no Dexterity cap. */
  maxDexBonus?: number;
  stealthDisadvantage: boolean;
  /** Below this Strength score the wearer loses 10 feet of Speed. */
  strength?: number;
}

export interface PackWeapon {
  category: WeaponCategory;
  damageDice: string;
  damageType?: Ref;
  masteryProperty?: MasteryProperty;
  versatileDice?: string;
  attackBonus?: number;
  damageBonus?: number;
  /** The thrown use's two ranges. A bare number is the normal range, which is
   *  how a pack written before the pair still imports. */
  thrownRange?: number | PackWeaponRange;
  /** Feet. A melee weapon's reach, or a ranged weapon's normal range. */
  range?: PackWeaponRange;
  /** Another item in this pack, or a `source/key` reference. */
  ammunition?: Ref;
  properties?: WeaponProperty[];
}

export interface PackWeaponRange {
  normal: number;
  /** The second number a ranged weapon prints after the slash. */
  long?: number;
}

// ---- Premade recipes ----

/** A level-1 starting character. The recipe names only the player-facing
 *  choices; Quick Build fills abilities, proficiencies, equipment and class
 *  picks from installed content. A real character is ordinary data, not a
 *  special template mode. */
export interface PackPremade {
  key: string;
  name: string;
  description?: string;
  class: Ref;
  species: Ref;
  /** Optional, but must belong to `species`. */
  variant?: Ref;
  background: Ref;
}
