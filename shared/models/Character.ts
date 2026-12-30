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

import type { MessageValues } from '../i18n/messages';
import type { RollPreferences } from './Advantage';
import type {
  AbilityCode,
  ArmourType,
  CastingProgression,
  CantripNeed,
  ChoiceChange,
  PreparedChange,
  DamageRelation,
  FeatCategory,
  KnownGrantKind,
  MasteryProperty,
  Ref,
  SpeciesSize,
  SpellSchool,
  VariantKind,
  WeaponCategory,
  WeaponProperty,
} from './ContentPack';
import type { SheetShortcuts } from './SheetSection';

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

/** What the summary card shows. The image is a URL, a path or a small data URL, never a file's bytes. */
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
  strictRules: boolean;
  allowCustomEquipment: boolean;
  /** A homebrew formula the sheet cannot derive. Set on the edit page, never
   *  on the sheet itself. Omitted means the derived value stands. */
  armourClassOverride?: number;
  speedOverride?: number;
  /** The XP total while levelling by XP. The character stores it. */
  experiencePoints?: number;
}

/** character_rule_preference */
export interface CharacterRules {
  hpType: HpType;
  hpRollL1: number | null;
  ignoreCoinWeight: boolean;
  obeyMulticlassRequirements: boolean;
  abilityMethod: AbilityMethod;
  strictRules: boolean;
  allowCustomEquipment: boolean;
  /** NULL means the sheet derives the value; a number overrides it. */
  armourClassOverride: number | null;
  speedOverride: number | null;
  /** Only the kinds where this character differs from the app default. */
  rollPreferences?: RollPreferences;
  /** Absent means the default pair. */
  shortcuts?: SheetShortcuts;
}

export interface CharacterHp {
  /** Includes `maxBonus`: every reader sees the one maximum. */
  max: number;
  current: number;
  temp: number;
  /** The part of `max` that owned effects gave (Dwarven Toughness). Absent
   *  means none. The sheet adds or removes the difference when they change. */
  maxBonus?: number;
  /** The hit point dice spent since the last long rest, by die size. Absent
   *  means none. */
  hitDiceSpent?: HitDiceSpent;
}

/** The die sizes a class can have. */
export type HitDieSides = 6 | 8 | 10 | 12;

/** How many dice of each size are spent. A size left out has none spent. */
export type HitDiceSpent = Partial<Record<HitDieSides, number>>;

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

/** player_character's narrative columns. 2024 treats these as roleplaying
 *  aids, so every field is optional and null means "not chosen". */
export interface CharacterIdentity {
  alignment: string | null;
  appearance: string | null;
  backstory: string | null;
  personalityTraits: string | null;
  ideals: string | null;
  bonds: string | null;
  flaws: string | null;
}

/** character_language */
export interface CharacterLanguage {
  language: Ref;
}

/** character_skill */
export interface CharacterSkill {
  skill: Ref;
  proficient: boolean;
  expertise: boolean;
}

/**
 * character_feature_choice. The payload is a typed union, not eight nullable
 * fields: the exported file names exactly one pick. `valueText` preserves a
 * pick whose choice kind this version does not know.
 */
export type CharacterFeatureChoicePayload =
  | { skill: Ref }
  | { tool: Ref }
  | { language: Ref }
  | { feat: Ref }
  | { spell: Ref }
  | { ability: AbilityCode }
  | { feature: Ref }
  | { invocation: Ref }
  | { valueText: string };

export interface CharacterFeatureChoice {
  feature: Ref;
  choiceKey: string;
  pickNo: number;
  payload: CharacterFeatureChoicePayload;
  /** An `ability` pick's content bonus, read back from the choice. */
  bonus?: number;
  /** How high that bonus may take the score, when the choice says. */
  bonusMax?: number;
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
  inSpellbook: boolean;
  /** Set when a feature choice granted the spell. It is not one of the class's
   *  prepared picks and does not count against its cap. */
  granted?: boolean;
}

/** character_cantrip */
export interface CharacterCantrip {
  spell: Ref;
  class: Ref;
  /** Set when a feature choice granted the cantrip. It does not count against
   *  the class's cantrip cap. */
  granted?: boolean;
}

/** character_item */
export interface CharacterItem {
  item: Ref;
  quantity: number;
  equipped: boolean;
  attuned: boolean;
  /** The weapon of Pact of the Blade. */
  pact?: true;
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
  pool: 'spellcasting' | 'pact';
  slotLevel: number;
  spent: number;
  shortRestGeneration: number;
  longRestGeneration: number;
  /** A pre-013 file named a class. Kept only while resolving so the importer
   *  can map a Warlock's rows to the pact pool; never exported. */
  legacyClass?: Ref;
}

/** character_purchase: a custom purchase's receipt. */
export interface CharacterPurchase {
  item: Ref;
  quantity: number;
  costCp: number;
}

/** character_roll_log: session state, not part of the exported character. */
export interface CharacterRollLogEntry {
  id: number;
  createdAt: string;
  /** The wording the row was written with. A row without a `messageKey` shows
   *  this as-is; otherwise it is the fallback for a key the catalogue has
   *  since dropped. */
  label: string;
  /** The catalogue key the row was written with, kept as a plain string
   *  because a stored row outlives the catalogue that wrote it. */
  messageKey: string | null;
  /** The key's placeholders. */
  values: MessageValues | null;
  kind: 'attack' | 'damage' | 'save' | 'check' | 'initiative' | 'other';
  formula: string | null;
  total: number | null;
  /** Legacy fallback and compound data (dice, DC, rider notes). */
  detail: string | null;
  /** A single-sentence detail rendered by the view; preferred over `detail`. */
  detailKey: string | null;
  seed: string | null;
  sourceName: string | null;
}

export type CoinKind = 'pp' | 'gp' | 'ep' | 'sp' | 'cp';

export type Coins = Record<CoinKind, number>;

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
  identity: CharacterIdentity;
  rules: CharacterRules;
  abilities: CharacterAbility[];
  backgroundAsi: CharacterBackgroundAsi[];
  skills: CharacterSkill[];
  featureChoices: CharacterFeatureChoice[];
  tools: CharacterTool[];
  languages: CharacterLanguage[];
  classes: CharacterClass[];
  grantPicks: CharacterGrantPick[];
  asiBonuses: CharacterAsiBonus[];
  originFeats: CharacterOriginFeat[];
  epicBoons: CharacterEpicBoon[];
  invocations: Ref[];
  grantedSpells: CharacterGrantedSpell[];
  spells: CharacterSpell[];
  cantrips: CharacterCantrip[];
  items: CharacterItem[];
  goldCp: number;
  /** How `goldCp` is held. Absent until the player has counted coins. */
  coins?: Coins;
  startingOptions: Ref[];
  purchases: CharacterPurchase[];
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
  /** Highest level first. */
  classes: { name: string; level: number }[];
}

/** class_grant_kind.code. A pack may add a mechanic by seeding the vocabulary;
 *  the known four are the ones creation knows how to offer. */
export type GrantKind = KnownGrantKind;

/** One class level that opens a number of picks of one kind. Picks are
 *  incremental: the allowance at a level is the sum of every row reached. */
export interface GrantSlotChoice {
  level: number;
  kind: GrantKind;
  opens: number;
}

export interface ClassLevelCount {
  level: number;
  count: number;
}

export interface PreparedCount {
  level: number;
  /** The 2024 table total for this class level. Read as-is: the table already
   *  includes the casting-ability modifier, so nothing is added at read time. */
  maxPrepared: number;
}

export interface SpellSlotCount {
  level: number;
  slotLevel: number;
  count: number;
}

/** A feat the character may choose, with the score gates its category uses. */
export interface FeatChoice extends ContentChoice {
  category: FeatCategory;
  prerequisites: { ability: AbilityCode; minScore: number }[];
  /** `any` reads the prerequisites as alternatives; absent means all. */
  prerequisiteMode?: 'any';
  minLevel?: number | null;
  repeatable?: boolean;
  featurePrereqs?: { choose: number; from: ContentChoice[] }[];
  prereqText?: string | null;
  /** The feat's own picks: a score increase, a ritual list, a skill. */
  choices?: FeatureChoiceDetail[];
  /** Hit points the feat adds to the maximum for each character level
   *  (Tough). Absent means none. */
  hpPerLevel?: number;
}

export interface InvocationChoice extends ContentChoice {
  description: string;
  minLevel: number;
  repeatable: boolean;
  featurePrereqs: ContentChoice[];
  invocationPrereqs: ContentChoice[];
  subclassPrereqs: ContentChoice[];
  effects: ContentChoice[];
}

export interface SpellChoice extends ContentChoice {
  level: number;
  school: SpellSchool;
  ritual: boolean;
  concentration: boolean;
  castingTime: string;
  range: string;
  duration: string;
  /** The classes whose lists hold the spell, when the list is built from several. */
  classes?: Ref[];
  /** "V, S, M" in that order; empty when the spell needs no component. */
  components: string;
  description: string | null;
  /** The spell rolls damage of its own. */
  dealsDamage: boolean;
  /** The spell asks for an attack roll. */
  attackRoll: boolean;
}

export interface WeaponChoice extends ContentChoice {
  category: WeaponCategory;
  damageDice: string;
  damageType: string;
  properties: WeaponProperty[];
  mastery: MasteryProperty | null;
}

export interface ArmourChoice {
  type: ArmourType;
  baseAc: number;
  maxDexBonus: number | null;
  stealthDisadvantage: boolean;
  /** Below this Strength score the wearer loses 10 feet of Speed. */
  strength?: number;
}

/** One package a class or background offers at creation. The entries are
 *  already resolved, so the step never joins content to display a package. */
export interface StartingEquipmentDetail extends ContentChoice {
  ownerKind: 'class' | 'background';
  owner: Ref;
  entries: StartingEquipmentEntry[];
}

/** A package entry: an item with a quantity, a sum of money, or a nested
 *  choice the player answers from `from`. `entryNo` is the package's stable
 *  key, used to remember a nested pick while the step is open. */
export interface StartingEquipmentEntry {
  entryNo: number;
  kind: 'item' | 'money' | 'choice';
  /** The item's ref and name for `item`; null otherwise. */
  item: Ref | null;
  name: string | null;
  /** The carried quantity for `item`; the number to choose for `choice`. */
  quantity: number | null;
  moneyCp: number | null;
  /** The pool for `choice`; empty otherwise. */
  from: ContentChoice[];
}

/** An item and the weapon and armour rows that hang off it, if any. */
export interface ItemDetail extends ContentChoice {
  weight: number;
  costCp: number;
  requiresAttunement: boolean;
  ammunition: boolean;
  /** The pack's prose, or the description a player typed. Null when neither. */
  description: string | null;
  weapon: WeaponChoice | null;
  armour: ArmourChoice | null;
  /** Hit points the item adds to the maximum for each character level while it
   *  is equipped. Absent means none. */
  hpPerLevel?: number;
}

export interface GrantedSpellChoice {
  spell: Ref;
  name: string;
  /** The class level the spell arrives. Null means innate. */
  grantLevel: number | null;
  replaceable: boolean;
  /** The option that grants it, when only the players who pick it get it. */
  option?: Ref;
  /** The class list a replacement comes from after a long rest. */
  swapClass?: Ref;
}

export interface FeatureDetail extends ContentChoice {
  description: string;
  level: number | null;
  /** The class feature this subclass feature takes the place of once its level
   *  is reached. Absent on any other feature. */
  replaces?: Ref;
  grantedSpells: GrantedSpellChoice[];
  /** Absent on a detail read before the choice tables existed. */
  choices?: FeatureChoiceDetail[];
  armourTypes?: ArmourType[];
  weaponCategories?: WeaponCategory[];
  /** Hit points the feature adds to the maximum for each level of its owner
   *  (Dwarven Toughness). Absent means none. */
  hpPerLevel?: number;
  /** The magic items the feature lets its owner attune to. Absent means it
   *  changes nothing. */
  attunementMax?: number;
  /** One prepared spell may be replaced after a short rest. */
  preparedChange?: 'short_rest_one';
  /** Named child features a feature_option choice points at. */
  options?: FeatureDetail[];
}

/** One option inside a feature choice. `ref` is null only for a text option,
 *  which is the escape hatch for a choice kind this version does not know. */
export interface FeatureChoiceOption {
  kind: string;
  ref: Ref | null;
  name: string;
  description: string | null;
  text: string | null;
  /** A metamagic option's point cost; null for every other kind. */
  cost?: number | null;
  /** An invocation that can be taken more than once. */
  repeatable?: boolean;
}

export interface FeatureChoiceDetail {
  key: string;
  kind: string;
  choose: number;
  counts: ClassLevelCount[];
  options: FeatureChoiceOption[];
  /** A spell choice's list; null means the owning class's. */
  pool?: 'class_spell' | 'spellbook' | 'any_class' | null;
  /** A spell choice that reads this class's list, whichever pack adds to it. */
  spellClass?: Ref;
  spellClasses?: Ref[];
  spellSchool?: SpellSchool;
  minSpellLevel?: number | null;
  maxSpellLevel?: number | null;
  /** An `ability` choice's score increase and the cap it respects. */
  abilityBonus?: number | null;
  abilityMax?: number | null;
  /** Count by the proficiency bonus instead of the level table. */
  countBasis?: 'level' | 'proficiency';
  /** A spell choice that offers rituals only. */
  ritualOnly?: boolean;
  /** When a pick may be replaced; null or absent means never. */
  change?: PickChange | null;
  /** The invocation that opens the choice, once for each time it is taken. */
  invocation?: Ref;
  /** What a known cantrip must do to be picked. */
  cantripNeeds?: CantripNeed;
  /** Only spells the character does not have prepared already. */
  unpreparedOnly?: boolean;
}

/** `short_rest_any` is every pick, after a short or a long rest. */
export type PickChange = ChoiceChange | 'short_rest_any';

/** A creation step's choice. Refs are resolved by the repository. */
export interface SubclassChoice {
  ref: Ref;
  name: string;
  unlockLevel: number;
  /** The level the subclass is usually taken from, when the pack names one.
   *  Creation says so below it and never blocks. */
  recommendedLevel?: number;
  skills: ContentChoice[];
  tools: ContentChoice[];
  /** Spells the subclass's features grant outright, so the class block can
   *  show them without a second read. */
  grantedSpells: GrantedSpellChoice[];
  /** Null when the subclass adds no casting of its own. Eldritch Knight and
   *  Arcane Trickster name INT here even though their class names none. */
  spellcastingAbility: AbilityCode | null;
  cantripCounts: ClassLevelCount[];
  preparedCounts: PreparedCount[];
  spellSlots: SpellSlotCount[];
  /** The subclass's own pickable spell list, added to the class list. */
  spells: SpellChoice[];
  /** Subclass features, excluding named child options. */
  features?: FeatureDetail[];
  /** Training the subclass itself grants (Eldritch Knight armour). */
  armourTypes?: ArmourType[];
  /** Third-caster subclasses contribute one third of their level. */
  castingProgression?: CastingProgression;
}

/** A class's multiclass gate: `choose` of `from` must reach `minScore`. */
export interface MulticlassPrereq {
  choose: number;
  minScore: number;
  from: AbilityCode[];
}

/** The part of a class's proficiencies it grants when it is not the first. */
export interface MulticlassTraits {
  tools: ContentChoice[];
  skillChoice: ProficiencyChoice | null;
  toolChoice: ProficiencyChoice | null;
  armourTypes: ArmourType[];
  weaponCategories: WeaponCategory[];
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
  /** Level progression: picks, cantrips, prepared spells and slots. */
  grantSlots: GrantSlotChoice[];
  cantripCounts: ClassLevelCount[];
  preparedCounts: PreparedCount[];
  spellSlots: SpellSlotCount[];
  slotRecovery: 'short_rest' | 'long_rest' | null;
  /** Null or absent means one on gaining a level. */
  preparedChange?: PreparedChange | null;
  /** When one cantrip may be replaced; null or absent means never. */
  cantripChange?: 'level_up' | 'long_rest_one' | null;
  /** When the picks of a grant slot may be replaced. */
  grantChanges?: { kind: GrantKind; change: PreparedChange }[];
  masteryCategories: WeaponCategory[];
  /** Weapon categories the class is trained with. */
  weaponCategories: WeaponCategory[];
  armourTypes: ArmourType[];
  multiclass?: MulticlassTraits | null;
  /** Empty means the class has no multiclass requirement. */
  multiclassPrereqs: MulticlassPrereq[];
  /** Null for a class that casts no spells. */
  spellcastingAbility: AbilityCode | null;
  castingProgression: CastingProgression;
  /** Class features at or below level 20, excluding named child options. */
  features: FeatureDetail[];
}

/** What a class can offer once the player has chosen it. Read by reference, so
 *  the page never loads every spell or weapon in the library. */
export interface ClassOptions {
  feats: FeatChoice[];
  spells: SpellChoice[];
  weapons: WeaponChoice[];
  invocations?: InvocationChoice[];
  /** Other classes whose lists this one prepares from, once the character's
   *  class level reaches `level` (the 2024 Bard's Magical Secrets). */
  preparedPool?: { level: number; classRef: Ref }[];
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

export interface SpeciesVariantDetail {
  ref: Ref;
  name: string;
  kind: VariantKind;
  features: FeatureDetail[];
}

/** The species and everything its traits grant. Read when the player chooses
 *  one, not on launch. */
export interface SpeciesDetail extends ContentChoice {
  size: SpeciesSize;
  speed: number;
  features: FeatureDetail[];
  languages: ContentChoice[];
  variants: SpeciesVariantDetail[];
}

export interface BackgroundChoice {
  ref: Ref;
  name: string;
}

export interface ContentChoice {
  ref: Ref;
  name: string;
  /** Rules text, when the read carries it. A picker can show it without a
   *  second lookup. */
  description?: string | null;
}

/** A pool plus the number the player must choose from it. */
export interface ProficiencyChoice {
  /** Set only where fewer than `choose` picks are accepted. */
  atLeast?: number;
  /** Slots a creation step counts as taken beyond the picks in `from`. */
  filled?: number;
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
  armourTypes: ArmourType[];
  weaponCategories: WeaponCategory[];
}

/** What a background offers at creation: the ability pool the three bonuses
 *  come from, the Origin feat pool (empty means "a feat of your choice"), fixed
 *  skill and tool grants, and the features and languages its traits carry. */
export interface BackgroundDetail extends ContentChoice {
  abilities: AbilityCode[];
  originFeats: ContentChoice[];
  skills: ContentChoice[];
  tools: ContentChoice[];
  /** The background's own proficiency choice (Soldier: one Gaming Set). */
  toolChoice: ProficiencyChoice | null;
  features: FeatureDetail[];
  languages: ContentChoice[];
}

/** The remaining creation steps' options, read in one call. */
export interface CreationContent {
  skills: ContentChoice[];
  tools: ContentChoice[];
  items: ItemDetail[];
  conditions: ContentChoice[];
  languages: ContentChoice[];
  backgrounds: BackgroundDetail[];
  /** Origin-category feats, for a background whose pool is "a feat of your
   *  choice". */
  originFeats: ContentChoice[];
  /** Every installed feat, with the choices it opens. */
  feats?: FeatChoice[];
  /** Every class and background package the installed packs declare. */
  startingEquipment: StartingEquipmentDetail[];
}

/** The pools a creation step reads. The character file carries refs, not these. */
export interface OriginChoices {
  species: SpeciesChoice[];
  backgrounds: BackgroundChoice[];
}

/** A pack's level-1 starting character. Only the player-facing choices are
 *  stored; Quick Build fills the rest. Names are included so a picker does not
 *  need to join the other creation lists. */
export interface PremadeChoice {
  ref: Ref;
  name: string;
  description: string | null;
  class: Ref;
  className: string;
  species: Ref;
  speciesName: string;
  variant: Ref | null;
  variantName: string | null;
  background: Ref;
  backgroundName: string;
}
