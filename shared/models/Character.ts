/**
 * Shared character models. 2024 Player's Handbook only: there is no `ruleYear`
 * field because the app supports one ruleset. A second ruleset would need a
 * migration and a version discriminator. These types mirror
 * shared/db/migrations/*.sql; change both.
 *
 * Every content reference is the portable form the pack format uses:
 * `pack/key` for pack-owned rows, a bare key for global vocabulary. The
 * database stores ids; the repository translates at its edge.
 */

import type { AbilityCode, DamageRelation, Ref } from './ContentPack';

export type LevelingType = 'xp' | 'milestone';
export type HpType = 'fixed' | 'rolled';
export type OriginFeatOrigin = 'background' | 'species';

/** 2024 PHB, "Determine Ability Scores". Manual is the rolled/free-entry
 *  method: the player types the six numbers their dice produced. */
export type AbilityMethod = 'standard' | 'point-buy' | 'manual';

export const ABILITY_METHODS = [
  'standard',
  'point-buy',
  'manual',
] as const satisfies readonly AbilityMethod[];

/** The six codes, in the order the ability table seeds them. */
export const ABILITY_CODES = [
  'STR',
  'DEX',
  'CON',
  'INT',
  'WIS',
  'CHA',
] as const satisfies readonly AbilityCode[];

/** What the summary card shows. The image is a URL or path, never a blob. */
export interface CharacterBaseData {
  name: string;
  imgSrc: string;
  imgAltText: string;
}

export interface CharacterImage {
  src: string | null;
  altText: string | null;
}

/**
 * The rules screen edits these. `levelingType` is UI state only: the character
 * stores it as player_character.experience_points, where NULL means milestone
 * and a number means xp.
 */
export interface CharacterCreationRules {
  levelingType: LevelingType;
  hpType: HpType;
  hpRollL1?: number;
  ignoreCoinWeight: boolean;
  obeyMulticlassRequirements: boolean;
  abilityMethod: AbilityMethod;
}

/** character_rule_preference */
export interface CharacterRules {
  hpType: HpType;
  hpRollL1: number | null;
  ignoreCoinWeight: boolean;
  obeyMulticlassRequirements: boolean;
  abilityMethod: AbilityMethod;
}

export interface CharacterHp {
  max: number;
  current: number;
  temp: number;
}

/** player_character.short_rest_count and long_rest_count. */
export interface CharacterRests {
  short: number;
  long: number;
}

/** character_ability */
export interface CharacterAbility {
  ability: AbilityCode;
  base: number;
  proficient: boolean;
}

/** character_background_asi */
export interface CharacterBackgroundAsi {
  ability: AbilityCode;
  bonus: number;
}

/** character_skill */
export interface CharacterSkill {
  skill: Ref;
  proficient: boolean;
}

/** character_tool */
export interface CharacterTool {
  tool: Ref;
  proficient: boolean;
}

/** character_class */
export interface CharacterClass {
  class: Ref;
  level: number;
  subclass: Ref | null;
}

/** character_grant_pick. Grant slots resolve by (class, level, kind). */
export interface CharacterGrantPick {
  class: Ref;
  level: number;
  kind: string;
  pickNo: number;
  feat: Ref | null;
  item: Ref | null;
}

/** character_asi_bonus */
export interface CharacterAsiBonus {
  class: Ref;
  level: number;
  pickNo: number;
  ability: AbilityCode;
  bonus: number;
}

/** character_origin_feat */
export interface CharacterOriginFeat {
  feat: Ref;
  origin: OriginFeatOrigin;
}

/** character_epic_boon */
export interface CharacterEpicBoon {
  feat: Ref;
  thresholdXp: number | null;
}

/** character_granted_spell: a swap-in for a replaceable granted spell. */
export interface CharacterGrantedSpell {
  feature: Ref;
  spell: Ref;
}

/** character_spell */
export interface CharacterSpell {
  spell: Ref;
  class: Ref;
  prepared: boolean;
}

/** character_cantrip */
export interface CharacterCantrip {
  spell: Ref;
  class: Ref;
}

/** character_item */
export interface CharacterItem {
  item: Ref;
  quantity: number;
  equipped: boolean;
  attuned: boolean;
}

/** character_condition */
export interface CharacterCondition {
  condition: Ref;
  remainingRounds: number | null;
  severity: number;
}

/** character_effect_uses */
export interface CharacterEffectUses {
  effect: Ref;
  usesSpent: number;
  shortRestGeneration: number;
  longRestGeneration: number;
}

/** character_damage_modifier, including the content that granted it. */
export interface CharacterDamageModifier {
  damageType: string;
  relation: DamageRelation;
  species: Ref | null;
  variant: Ref | null;
  feature: Ref | null;
  item: Ref | null;
  conditionsNote: string | null;
}

/** character_spell_slot_spends */
export interface CharacterSpellSlotSpend {
  class: Ref;
  slotLevel: number;
  spent: number;
  shortRestGeneration: number;
  longRestGeneration: number;
}

/** One row of every character table, in the portable reference form. */
export interface Character {
  uuid: string;
  name: string;
  image: CharacterImage;
  species: Ref;
  variant: Ref | null;
  background: Ref;
  /** NULL = milestone levelling; a number = xp levelling. */
  experiencePoints: number | null;
  hp: CharacterHp;
  inspiration: boolean;
  rests: CharacterRests;
  rules: CharacterRules;
  abilities: CharacterAbility[];
  backgroundAsi: CharacterBackgroundAsi[];
  skills: CharacterSkill[];
  tools: CharacterTool[];
  classes: CharacterClass[];
  grantPicks: CharacterGrantPick[];
  asiBonuses: CharacterAsiBonus[];
  originFeats: CharacterOriginFeat[];
  epicBoons: CharacterEpicBoon[];
  grantedSpells: CharacterGrantedSpell[];
  spells: CharacterSpell[];
  cantrips: CharacterCantrip[];
  items: CharacterItem[];
  conditions: CharacterCondition[];
  effects: CharacterEffectUses[];
  damageModifiers: CharacterDamageModifier[];
  spellSlotSpends: CharacterSpellSlotSpend[];
}

/** What the character list shows without loading a whole character. */
export interface CharacterSummary {
  uuid: string;
  name: string;
  imageSrc: string | null;
  imageAltText: string | null;
  species: string;
  background: string;
  level: number;
}

/** A creation step's choice. Refs are resolved by the repository. */
export interface SubclassChoice {
  ref: Ref;
  name: string;
  unlockLevel: number;
  skills: ContentChoice[];
  tools: ContentChoice[];
}

export interface ClassChoice {
  ref: Ref;
  name: string;
  hitDie: number;
  /** The class's two saving-throw proficiencies. */
  savingThrows: AbilityCode[];
  /** Fixed grants. */
  skills: ContentChoice[];
  tools: ContentChoice[];
  /** The pool and count for the class's proficiency choice groups. */
  skillChoice: ProficiencyChoice | null;
  toolChoice: ProficiencyChoice | null;
  subclasses: SubclassChoice[];
}

export interface SpeciesVariantChoice {
  ref: Ref;
  name: string;
}

export interface SpeciesChoice {
  ref: Ref;
  name: string;
  variants: SpeciesVariantChoice[];
}

export interface BackgroundChoice {
  ref: Ref;
  name: string;
}

export interface ContentChoice {
  ref: Ref;
  name: string;
}

/** A pool plus the number the player must choose from it. */
export interface ProficiencyChoice {
  choose: number;
  from: ContentChoice[];
}

/** What the creation page offers after merging the background, class and
 *  subclass: locked grants plus at most one choice pool per category. */
export interface ProficiencyPlan {
  grantedSkills: ContentChoice[];
  skillChoice: ProficiencyChoice | null;
  grantedTools: ContentChoice[];
  toolChoice: ProficiencyChoice | null;
}

/** What a background offers at creation: the ability pool the three bonuses
 *  come from, the Origin feat pool (empty means "a feat of your choice"), and
 *  fixed skill and tool grants. */
export interface BackgroundDetail {
  ref: Ref;
  abilities: AbilityCode[];
  originFeats: ContentChoice[];
  skills: ContentChoice[];
  tools: ContentChoice[];
}

/** The remaining creation steps' options, read in one call. */
export interface CreationContent {
  skills: ContentChoice[];
  tools: ContentChoice[];
  items: ContentChoice[];
  conditions: ContentChoice[];
  backgrounds: BackgroundDetail[];
}

/** The pools a creation step reads. The character file carries refs, not these. */
export interface OriginChoices {
  species: SpeciesChoice[];
  backgrounds: BackgroundChoice[];
}
