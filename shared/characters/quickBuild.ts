import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { AbilityCode, Ref } from '../models/ContentPack';
import type {
  BackgroundDetail,
  Character,
  CharacterAsiBonus,
  CharacterBackgroundAsi,
  CharacterCantrip,
  CharacterFeatureChoice,
  CharacterGrantPick,
  CharacterItem,
  CharacterLanguage,
  CharacterOriginFeat,
  CharacterSkill,
  CharacterSpell,
  CharacterTool,
  ClassChoice,
  ClassOptions,
  CreationContent,
  FeatChoice,
  FeatureDetail,
  ProficiencyChoice,
  SpeciesDetail,
  SpellChoice,
  StartingEquipmentDetail,
  SubclassChoice,
} from '../models/Character';
import { ABILITY_CODES } from '../models/Character';
import {
  assignStandardArrayByPriority,
  type RandomSource,
} from './abilityScores';
import {
  applyClassSavingThrows,
  derivedHpMaxForClasses,
  effectiveAbilityScoreFor,
} from './derive';
import {
  featureChoiceGroups,
  toggleFeatureChoice,
  type ChoiceGroup,
  type ChoiceInputs,
  type ChoiceRow,
} from './creationFeatureChoices';
import {
  backgroundFeatureChoices,
  classFeatureChoices,
  featFeatureChoices,
  speciesFeatureChoices,
  speciesTraits,
} from './creationPools';
import type { CreationSources } from './creationSources';
import { characterHpBonus, equippedRefs, hpWithBonus, ownedHpPerLevel } from './hpBonus';
import { ownedFeatRefs } from './ownedFeats';
import { featNeedsMet, featureRefsReached, visibleClassFeatures } from './creationReplacement';
import { emptyCharacter } from './emptyCharacter';

type Translate = (message: MessageRef) => string;

const defaultTranslate: Translate = (message) => translate(EN, message);
import {
  packageSelection,
  packagesForOwner,
} from './equipment';
import { featureChoiceProjections } from './featureChoices';
import {
  buildGrantPlan,
  featCategoriesFor,
  featureFeatRefs,
  grantKindLabel,
  scoresMeetFeat,
  type ExpectedGrantSlot,
} from './grants';
import { originFeatPool } from './originFeats';
import { buildProficiencyPlanFor } from './proficiencies';
import { buildSpellPlan, optionsWithSubclassSpells, spellbookPicks } from './spells';

/** Quick Build fills an ordinary character from installed content. The same
 *  generator backs Randomize; the only difference is whether a random source
 *  chooses between the legal options. Class and species always come from the
 *  player, never from the source. */

/** The player's own choices for a generated character. Class and species are
 *  never randomized. */
export interface QuickBuildChoice {
  classRef: Ref;
  speciesRef: Ref;
  /** A premade pins these; Quick Build and Randomize leave them unset. */
  backgroundRef?: Ref | null;
  variantRef?: Ref | null;
}

/** What is still to be answered before a character can be generated. */
export function quickBuildNeeds(name: string, choice: QuickBuildChoice, t: Translate): string[] {
  const needs: string[] = [];
  if (name.trim() === '') needs.push(t({ key: 'creation.quick.needName' }));
  if (choice.classRef === '') needs.push(t({ key: 'creation.quick.needClass' }));
  if (choice.speciesRef === '') needs.push(t({ key: 'creation.quick.needSpecies' }));
  return needs;
}

export function canQuickBuild(name: string, choice: QuickBuildChoice): boolean {
  return quickBuildNeeds(name, choice, defaultTranslate).length === 0;
}

export interface QuickBuildRequest {
  uuid: string;
  name: string;
  classRef: Ref;
  speciesRef: Ref;
  variantRef?: Ref | null;
  backgroundRef?: Ref | null;
  random?: RandomSource;
}

export interface QuickBuildSources {
  classes: readonly ClassChoice[];
  content: CreationContent;
  options: ClassOptions;
  /** The chosen species and its variant, so trait choices are not left open. */
  species?: SpeciesDetail | null;
  /** Other classes' spell lists, for a feat that picks from them. */
  spellLists?: Readonly<Record<Ref, ClassOptions>>;
}

export interface QuickBuildResult {
  character: Character;
  notes: string[];
}

export function quickBuildCharacter(
  request: QuickBuildRequest,
  sources: QuickBuildSources,
  t: Translate = defaultTranslate,
): QuickBuildResult | null {
  const classChoice = sources.classes.find((entry) => entry.ref === request.classRef);
  if (classChoice === undefined) return null;

  const random = request.random;
  const creationSources: CreationSources = {
    classes: sources.classes,
    content: sources.content,
    classOptions: { ...sources.spellLists, [classChoice.ref]: sources.options },
    speciesDetail: sources.species ?? null,
  };
  const notes: string[] = [];
  const background = chooseBackground(
    request,
    classChoice,
    sources.content.backgrounds,
    random,
  );
  notes.push(backgroundNote(background, t));

  const priority = classScorePriority(classChoice);
  const subclass = classChoice.subclasses.find((entry) => entry.unlockLevel <= 1);
  const abilities = assignStandardArrayByPriority(
    emptyCharacter(request.uuid, request.name).abilities,
    priority,
  );
  notes.push(t({ key: 'quick.standardArray' }));

  const backgroundAsi = chooseBackgroundAsi(background, priority, random);
  const scoresBeforeGrants = scoresFor(abilities, backgroundAsi, []);
  const equipment = chooseEquipment(
    classChoice,
    background,
    sources.options,
    sources.content,
    random,
    t,
  );
  const grantPlan = buildGrantPlan(
    [{ class: classChoice.ref, level: 1 }],
    sources.classes,
  );
  const grants = chooseGrants(
    grantPlan,
    sources.options,
    scoresBeforeGrants,
    priority,
    visibleClassFeatures(classChoice, subclass ?? null, 1),
    equipment.items.map((entry) => entry.item),
    random,
    t,
  );

  const scores = scoresFor(abilities, backgroundAsi, grants.bonuses);
  const proficiencies = chooseProficiencies(
    background,
    classChoice,
    subclass,
    random,
  );
  const base: Character = {
    ...emptyCharacter(request.uuid, request.name),
    species: request.speciesRef,
    variant: request.variantRef ?? null,
    background: background?.ref ?? '',
    abilities: applyClassSavingThrows(abilities, classChoice.savingThrows),
    backgroundAsi,
    skills: proficiencies.skills,
    tools: proficiencies.tools,
    classes: [{ class: classChoice.ref, level: 1, subclass: subclass?.ref ?? null }],
    grantPicks: grants.picks,
    asiBonuses: grants.bonuses,
    originFeats: chooseOriginFeat(background, sources.content, random),
    items: equipment.items,
    goldCp: equipment.goldCp,
    startingOptions: equipment.startingOptions,
  };
  const answered = answerChoices(
    { ...base, rules: { ...base.rules, abilityMethod: 'standard' } },
    creationSources,
    priority,
    random,
    t,
  );
  const spells = chooseSpells(
    classChoice,
    subclass,
    sources.options,
    answered.character.featureChoices,
    spellbookPicks(
      answered.character.featureChoices,
      visibleClassFeatures(classChoice, subclass ?? null, 1),
    ),
    random,
    t,
  );
  const character = {
    ...answered.character,
    spells: spells.spells,
    cantrips: spells.cantrips,
    languages: withStandardLanguages(answered.character, sources.content, random),
  };

  notes.push(...answered.notes, ...grants.notes, ...spells.notes, ...equipment.notes);
  return {
    character: withDerivedHp(
      character,
      classChoice,
      speciesTraits(sources.species, request.variantRef),
      sources.content,
    ),
    notes,
  };
}

/** The class's own ability priorities, strongest first. Spellcasting and the
 *  multiclass gate name the class's primary abilities; a class with neither
 *  falls back to its saving throws. */
export function classPrimaryAbilities(classChoice: ClassChoice): AbilityCode[] {
  const codes: AbilityCode[] = [];
  if (classChoice.spellcastingAbility !== null) {
    codes.push(classChoice.spellcastingAbility);
  }
  for (const prereq of classChoice.multiclassPrereqs) {
    codes.push(...prereq.from);
  }
  if (codes.length === 0) codes.push(...classChoice.savingThrows);
  return unique(codes);
}

/** The standard array follows this order. CON comes before the remaining
 *  codes because every class needs it, and saving throws are worth more than
 *  a score the class never uses. */
export function classScorePriority(classChoice: ClassChoice): AbilityCode[] {
  const codes: AbilityCode[] = [
    ...classPrimaryAbilities(classChoice),
    'CON',
    ...classChoice.savingThrows,
    ...ABILITY_CODES,
  ];
  return unique(codes);
}

function unique(codes: readonly AbilityCode[]): AbilityCode[] {
  return codes.filter((code, index) => codes.indexOf(code) === index);
}

function chooseBackground(
  request: QuickBuildRequest,
  classChoice: ClassChoice,
  backgrounds: readonly BackgroundDetail[],
  random?: RandomSource,
): BackgroundDetail | undefined {
  const named = request.backgroundRef;
  if (named !== undefined && named !== null && named !== '') {
    const explicit = backgrounds.find((entry) => entry.ref === named);
    if (explicit !== undefined) return explicit;
  }

  const primary = classPrimaryAbilities(classChoice);
  const preferred = backgrounds.filter((background) =>
    background.abilities.some((ability) => primary.includes(ability)),
  );
  if (preferred.length > 0) return pick(preferred, random);
  return pick(backgrounds, random);
}

function backgroundNote(
  background: BackgroundDetail | undefined,
  t: Translate,
): string {
  if (background === undefined) return t({ key: 'quick.background.none' });
  return t({ key: 'quick.background.chosen', values: { name: background.name } });
}

function orderByPriority(
  abilities: readonly AbilityCode[],
  priority: readonly AbilityCode[],
): AbilityCode[] {
  const order = [...priority, ...ABILITY_CODES];
  return [...abilities].sort(
    (left, right) => order.indexOf(left) - order.indexOf(right),
  );
}

/** A background grants +2/+1 across two of its abilities, or +1/+1/+1 across
 *  all three. Quick Build takes the +2/+1 shape and puts the +2 on the class's
 *  strongest background ability, or picks it at random when the caller supplied
 *  a source. */
function chooseBackgroundAsi(
  background: BackgroundDetail | undefined,
  priority: readonly AbilityCode[],
  random?: RandomSource,
): CharacterBackgroundAsi[] {
  if (background === undefined) return [];
  const pool = background.abilities.filter(
    (ability, index) => background.abilities.indexOf(ability) === index,
  );
  const chosen = orderByPriority(pool, priority).slice(0, 2);
  if (chosen.length < 2) {
    return chosen.map((ability) => ({ ability, bonus: 1 }));
  }
  const plusTwo = pick(chosen, random) ?? chosen[0];
  return chosen.map((ability) => {
    let bonus = 1;
    if (ability === plusTwo) bonus = 2;
    return { ability, bonus };
  });
}

function scoresFor(
  abilities: Character['abilities'],
  backgroundAsi: readonly CharacterBackgroundAsi[],
  asiBonuses: readonly CharacterAsiBonus[],
): Record<AbilityCode, number> {
  const scores = {} as Record<AbilityCode, number>;
  for (const ability of ABILITY_CODES) {
    const base = abilities.find((entry) => entry.ability === ability)?.base ?? 10;
    scores[ability] = effectiveAbilityScoreFor(
      ability,
      base,
      backgroundAsi,
      asiBonuses,
    );
  }
  return scores;
}

interface GrantChoices {
  picks: CharacterGrantPick[];
  bonuses: CharacterAsiBonus[];
  notes: string[];
}

function chooseGrants(
  plan: readonly ExpectedGrantSlot[],
  options: ClassOptions,
  scores: Readonly<Record<AbilityCode, number>>,
  priority: readonly AbilityCode[],
  features: readonly FeatureDetail[],
  carried: readonly Ref[],
  random?: RandomSource,
  t: Translate = defaultTranslate,
): GrantChoices {
  const picks: CharacterGrantPick[] = [];
  const bonuses: CharacterAsiBonus[] = [];
  const notes: string[] = [];
  const usedFeats = new Set<Ref>();
  const usedWeapons = new Set<Ref>();

  for (const slot of plan) {
    const held = featureRefsReached(features, slot.level);
    if (slot.kind === 'weapon_mastery') {
      const free = options.weapons.filter((entry) => !usedWeapons.has(entry.ref));
      const owned = free.filter((entry) => carried.includes(entry.ref));
      // Mastery helps only with a weapon the character has.
      const weapon = pick(owned, random) ?? pick(free, random);
      if (weapon === undefined) {
        notes.push(
          t({ key: 'quick.mastery.missing', values: { class: slot.className } }),
        );
        picks.push(emptyPick(slot));
        continue;
      }
      usedWeapons.add(weapon.ref);
      picks.push({ ...emptyPick(slot), item: weapon.ref });
      continue;
    }

    if (slot.kind === 'asi_or_feat') {
      const ownFeats = featureFeatRefs(features, slot.level, options.feats);
      const feat = pick(
        legalFeats(options, slot, scores, usedFeats, held).filter(
          (entry) => !ownFeats.has(entry.ref),
        ),
        random,
      );
      if (feat !== undefined) {
        usedFeats.add(feat.ref);
        picks.push({ ...emptyPick(slot), feat: feat.ref });
        continue;
      }
      const chosen = twoAbilityBonuses(priority);
      picks.push(emptyPick(slot));
      for (const entry of chosen) {
        bonuses.push({
          class: slot.class,
          level: slot.level,
          pickNo: slot.pickNo,
          ...entry,
        });
      }
      notes.push(
        t({
          key: 'quick.feat.missing',
          values: { class: slot.className, level: slot.level },
        }),
      );
      continue;
    }

    const feat = pick(legalFeats(options, slot, scores, usedFeats, held), random);
    if (feat === undefined) {
      notes.push(
        t({
          key: 'quick.grant.missing',
          values: {
            kind: grantKindLabel(slot.kind, t),
            class: slot.className,
          },
        }),
      );
      picks.push(emptyPick(slot));
      continue;
    }
    usedFeats.add(feat.ref);
    picks.push({ ...emptyPick(slot), feat: feat.ref });
  }
  return { picks, bonuses, notes };
}

function legalFeats(
  options: ClassOptions,
  slot: ExpectedGrantSlot,
  scores: Readonly<Record<AbilityCode, number>>,
  usedFeats: ReadonlySet<Ref>,
  held: ReadonlySet<Ref>,
): FeatChoice[] {
  const categories = featCategoriesFor(slot.kind);
  return options.feats.filter(
    (feat) =>
      categories.includes(feat.category) &&
      !usedFeats.has(feat.ref) &&
      featNeedsMet(feat, held) &&
      scoresMeetFeat(feat, scores),
  );
}

function twoAbilityBonuses(
  priority: readonly AbilityCode[],
): { ability: AbilityCode; bonus: number }[] {
  const distinct = unique(priority);
  if (distinct.length >= 2) {
    return [
      { ability: distinct[0], bonus: 1 },
      { ability: distinct[1], bonus: 1 },
    ];
  }
  if (distinct.length === 1) return [{ ability: distinct[0], bonus: 2 }];
  return [];
}

function emptyPick(slot: ExpectedGrantSlot): CharacterGrantPick {
  return {
    class: slot.class,
    level: slot.level,
    kind: slot.kind,
    pickNo: slot.pickNo,
    feat: null,
    item: null,
  };
}

interface SpellChoices {
  spells: CharacterSpell[];
  cantrips: CharacterCantrip[];
  notes: string[];
}

function chooseSpells(
  classChoice: ClassChoice,
  subclass: SubclassChoice | undefined,
  options: ClassOptions,
  choices: readonly CharacterFeatureChoice[],
  book: readonly Ref[],
  random?: RandomSource,
  t: Translate = defaultTranslate,
): SpellChoices {
  const plan = buildSpellPlan(classChoice, 1, subclass);
  const pool = optionsWithSubclassSpells(options, subclass).spells;
  // A spell a feature or feat already gave would be wasted.
  const given = new Set<Ref>();
  for (const entry of choices) {
    if ('spell' in entry.payload) given.add(entry.payload.spell);
  }
  const cantripOptions = pool.filter((spell) => spell.level === 0 && !given.has(spell.ref));
  const spellOptions = pool.filter(
    (spell) => spell.level > 0 && spell.level <= plan.maxSpellLevel,
  );
  const cantrips = pickMany(cantripOptions, plan.cantripCap, random);
  // A book class prepares only what its book picks hold, so the two lists
  // cannot drift apart.
  const preparedOptions = plan.spellbook
    ? bookOptions(spellOptions, book)
    : spellOptions.filter((spell) => !given.has(spell.ref));
  const spells = pickMany(preparedOptions, plan.preparedCap, random);

  const notes: string[] = [];
  if (cantrips.length < plan.cantripCap) {
    notes.push(
      t({
        key: 'quick.cantrips.short',
        values: {
          actual: cantrips.length,
          cap: plan.cantripCap,
          class: classChoice.name,
        },
      }),
    );
  }
  if (spells.length < plan.preparedCap) {
    notes.push(
      t({
        key: 'quick.spells.short',
        values: {
          actual: spells.length,
          cap: plan.preparedCap,
          class: classChoice.name,
        },
      }),
    );
  }

  return {
    spells: spells.map((spell) => ({
      spell: spell.ref,
      class: classChoice.ref,
      prepared: true,
      inSpellbook: plan.spellbook,
    })),
    cantrips: cantrips.map((spell) => ({
      spell: spell.ref,
      class: classChoice.ref,
    })),
    notes,
  };
}

/** The book's refs resolved against the class list, in the order the picks
 *  were made. */
function bookOptions(
  spells: readonly SpellChoice[],
  book: readonly Ref[],
): SpellChoice[] {
  const listed = new Map(spells.map((spell) => [spell.ref, spell]));
  const options: SpellChoice[] = [];
  for (const ref of book) {
    const spell = listed.get(ref);
    if (spell !== undefined) options.push(spell);
  }
  return options;
}

interface ProficiencySelection {
  skills: CharacterSkill[];
  tools: CharacterTool[];
}

function chooseProficiencies(
  background: BackgroundDetail | undefined,
  classChoice: ClassChoice,
  subclass: SubclassChoice | undefined,
  random?: RandomSource,
): ProficiencySelection {
  let subclasses: SubclassChoice[] = [];
  if (subclass !== undefined) subclasses = [subclass];
  const plan = buildProficiencyPlanFor(background, [classChoice], subclasses);
  const skills = new Set(plan.grantedSkills.map((entry) => entry.ref));
  const tools = new Set(plan.grantedTools.map((entry) => entry.ref));
  fillPool(skills, plan.skillChoice, random);
  fillPool(tools, plan.toolChoice, random);
  return {
    skills: [...skills].map((skill) => ({ skill, proficient: true, expertise: false })),
    tools: [...tools].map((tool) => ({ tool, proficient: true })),
  };
}

function fillPool(
  selected: Set<Ref>,
  choice: ProficiencyChoice | null,
  random?: RandomSource,
): void {
  if (choice === null) return;
  let remaining = choice.choose;
  while (remaining > 0) {
    const candidates = choice.from.filter((entry) => !selected.has(entry.ref));
    const next = pick(candidates, random);
    if (next === undefined) return;
    selected.add(next.ref);
    remaining -= 1;
  }
}

interface EquipmentSelection {
  items: CharacterItem[];
  goldCp: number;
  startingOptions: Ref[];
  notes: string[];
}

/** Choose the first class package and the first background package. A pack
 *  that declares none still builds: the old armour-and-weapon fallback keeps
 *  the character usable and the Equipment step owns the rest. */
function chooseEquipment(
  classChoice: ClassChoice,
  background: BackgroundDetail | undefined,
  options: ClassOptions,
  content: CreationContent,
  random?: RandomSource,
  t: Translate = defaultTranslate,
): EquipmentSelection {
  const classPool = packagesForOwner(content, 'class', classChoice.ref);
  const backgroundPool =
    background === undefined
      ? []
      : packagesForOwner(content, 'background', background.ref);
  if (classPool.length === 0 && backgroundPool.length === 0) {
    return fallbackEquipment(classChoice, options, content, random, t);
  }

  const chosen: StartingEquipmentDetail[] = [];
  const classPackage = pick(classPool, random);
  if (classPackage !== undefined) chosen.push(classPackage);
  const backgroundPackage = pick(backgroundPool, random);
  if (backgroundPackage !== undefined) chosen.push(backgroundPackage);

  const selection = packageSelection(chosen, content, {});
  const names = chosen.map((pkg) => pkg.name);
  return {
    items: selection.items,
    goldCp: selection.goldCp,
    startingOptions: selection.startingOptions,
    notes: [chosenEquipmentNote(names, t)],
  };
}

function chosenEquipmentNote(names: readonly string[], t: Translate): string {
  const [first, second] = names;
  if (second !== undefined) {
    return t({ key: 'quick.equipment.chosenBoth', values: { first, second } });
  }
  return t({ key: 'quick.equipment.chosenOne', values: { name: first ?? '' } });
}

/** The pre-package behaviour, kept for content that declares no starting
 *  equipment. The Equipment step can replace it; this only keeps a character
 *  usable. */
function fallbackEquipment(
  classChoice: ClassChoice,
  options: ClassOptions,
  content: CreationContent,
  random?: RandomSource,
  t: Translate = defaultTranslate,
): EquipmentSelection {
  const armour = pick(
    content.items.filter(
      (item) =>
        item.armour !== null &&
        classChoice.armourTypes.includes(item.armour.type) &&
        !item.requiresAttunement,
    ),
    random,
  );
  const weapon = pick(options.weapons, random);

  const items: CharacterItem[] = [];
  const names: string[] = [];
  if (armour !== undefined) {
    items.push({ item: armour.ref, quantity: 1, equipped: true, attuned: false });
    names.push(armour.name);
  }
  if (weapon !== undefined) {
    items.push({ item: weapon.ref, quantity: 1, equipped: true, attuned: false });
    names.push(weapon.name);
  }
  if (names.length === 0) {
    return {
      items,
      goldCp: 0,
      startingOptions: [],
      notes: [t({ key: 'quick.equipment.none' })],
    };
  }
  return {
    items,
    goldCp: 0,
    startingOptions: [],
    notes: [fallbackEquipmentNote(names, t)],
  };
}

function fallbackEquipmentNote(names: readonly string[], t: Translate): string {
  const [first, second] = names;
  if (second !== undefined) {
    return t({ key: 'quick.equipment.fallbackBoth', values: { first, second } });
  }
  return t({ key: 'quick.equipment.fallbackOne', values: { name: first ?? '' } });
}

function chooseOriginFeat(
  background: BackgroundDetail | undefined,
  content: CreationContent,
  random?: RandomSource,
): CharacterOriginFeat[] {
  const feat = pick(originFeatPool(background, content.originFeats), random);
  if (feat === undefined) return [];
  return [{ feat: feat.ref, origin: 'background' }];
}

function withDerivedHp(
  character: Character,
  classChoice: ClassChoice,
  speciesFeatures: readonly FeatureDetail[],
  content: CreationContent,
): Character {
  const perLevel = ownedHpPerLevel(
    content.feats ?? [],
    ownedFeatRefs(character),
    content.items,
    equippedRefs(character),
  );
  const base =
    derivedHpMaxForClasses(character, [
      { hitDie: classChoice.hitDie, level: 1 },
    ]) ?? 1;
  const bonus = characterHpBonus(character, speciesFeatures, [classChoice], perLevel);
  return { ...character, hp: hpWithBonus(base, bonus, character.hp.temp) };
}

interface AnsweredChoices {
  character: Character;
  notes: string[];
}

/** Answers every choice the character's features open. A pick can open another
 *  choice (an Origin feat, a Divine Order), so the open ones are read again
 *  after each. */
function answerChoices(
  character: Character,
  sources: CreationSources,
  priority: readonly AbilityCode[],
  random: RandomSource | undefined,
  t: Translate,
): AnsweredChoices {
  let next = character;
  const notes: string[] = [];
  const asked = new Set<string>();
  for (;;) {
    const open = openChoices(next, sources, t).find((entry) => !asked.has(entry.key));
    if (open === undefined) return { character: next, notes };
    asked.add(open.key);
    const answered = answerChoice(next, open, priority, random);
    next = applyChoiceProjections(answered.character, features(open.inputs));
    if (answered.picked < open.group.expected) {
      notes.push(
        t({
          key: 'quick.choice.short',
          values: {
            feature: open.feature.name,
            actual: answered.picked,
            expected: open.group.expected,
            choice: open.group.key,
          },
        }),
      );
    }
  }
}

interface OpenChoice {
  key: string;
  inputs: ChoiceInputs;
  feature: FeatureDetail;
  group: ChoiceGroup;
}

function openChoices(
  character: Character,
  sources: CreationSources,
  t: Translate,
): OpenChoice[] {
  const pools = [
    ...character.classes.map((entry) => classFeatureChoices(sources, character, entry)),
    backgroundFeatureChoices(sources, character),
    speciesFeatureChoices(sources, character),
    featFeatureChoices(sources, character),
  ];
  return pools.flatMap((inputs) =>
    featureChoiceGroups({ ...inputs, features: features(inputs) }, t).flatMap((entry) =>
      entry.groups.map((group) => ({
        key: `${entry.feature.ref}:${group.key}`,
        inputs,
        feature: entry.feature,
        group,
      })),
    ),
  );
}

/** The character is level 1, so a later level's features ask nothing yet. */
function features(inputs: ChoiceInputs): FeatureDetail[] {
  return inputs.features.filter((feature) => feature.level === null || feature.level <= 1);
}

function answerChoice(
  character: Character,
  { inputs, feature, group }: OpenChoice,
  priority: readonly AbilityCode[],
  random: RandomSource | undefined,
): { character: Character; picked: number } {
  const free = group.rows.filter((row) => !row.checked && !row.disabled);
  let rows = pickMany(free, group.expected, random);
  if (free.every((row) => row.kind === 'ability')) {
    rows = strongestAbilities(free, priority).slice(0, group.expected);
  }
  let choices: readonly CharacterFeatureChoice[] = character.featureChoices;
  for (const row of rows) {
    const next = toggleFeatureChoice(
      { ...inputs, choices },
      feature.ref,
      group.key,
      row.kind,
      row.ref,
      true,
    );
    choices = next ?? choices;
  }
  return { character: { ...character, featureChoices: [...choices] }, picked: rows.length };
}

/** An ability pick (a casting ability, a score increase) follows the class. */
function strongestAbilities(
  rows: readonly ChoiceRow[],
  priority: readonly AbilityCode[],
): ChoiceRow[] {
  const order: readonly string[] = [...priority, ...ABILITY_CODES];
  return [...rows].sort((left, right) => order.indexOf(left.ref) - order.indexOf(right.ref));
}

const STANDARD_LANGUAGES = [
  'common-sign-language',
  'draconic',
  'dwarvish',
  'elvish',
  'giant',
  'gnomish',
  'goblin',
  'halfling',
  'orc',
];

/** "Common plus two languages you roll or choose from the Standard Languages
 *  table." */
function withStandardLanguages(
  character: Character,
  content: CreationContent,
  random?: RandomSource,
): CharacterLanguage[] {
  const held = new Set(character.languages.map((entry) => entry.language));
  const installed = (slug: string) =>
    content.languages.find(
      (entry) => entry.ref.split('/').pop() === slug && !held.has(entry.ref),
    );
  const common = [installed('common')].filter((entry) => entry !== undefined);
  const standard = STANDARD_LANGUAGES.map(installed).filter((entry) => entry !== undefined);
  const added = [...common, ...pickMany(standard, 2, random)];
  return [...character.languages, ...added.map((entry) => ({ language: entry.ref }))];
}

function applyChoiceProjections(
  character: Character,
  features: readonly FeatureDetail[],
): Character {
  const projected = featureChoiceProjections(character.featureChoices, features);
  const raised = new Set(projected.expertise);
  const skills = character.skills.map((entry) =>
    raised.has(entry.skill) ? { ...entry, expertise: true } : entry,
  );
  const tools = [...character.tools];
  const languages = [...character.languages];
  const originFeats = [...character.originFeats];
  const invocations = [...character.invocations];
  for (const pick of character.featureChoices) {
    if ('invocation' in pick.payload) addRef(invocations, pick.payload.invocation);
  }
  for (const skill of projected.skills) addSkill(skills, skill, raised);
  for (const tool of projected.tools) addTool(tools, tool);
  for (const language of projected.languages) addLanguage(languages, language);
  for (const feat of projected.originFeats) addOriginFeat(originFeats, feat);
  return { ...character, skills, tools, languages, originFeats, invocations };
}

function addSkill(
  rows: CharacterSkill[],
  skill: string,
  expertise: ReadonlySet<string>,
): void {
  if (rows.some((entry) => entry.skill === skill)) return;
  rows.push({ skill, proficient: true, expertise: expertise.has(skill) });
}

function addRef(rows: Ref[], ref: Ref): void {
  if (!rows.includes(ref)) rows.push(ref);
}

function addTool(rows: Character['tools'], tool: string): void {
  if (rows.some((entry) => entry.tool === tool)) return;
  rows.push({ tool, proficient: true });
}

function addLanguage(rows: Character['languages'], language: string): void {
  if (rows.some((entry) => entry.language === language)) return;
  rows.push({ language });
}

function addOriginFeat(rows: Character['originFeats'], feat: string): void {
  if (rows.some((entry) => entry.feat === feat)) return;
  rows.push({ feat, origin: 'species' });
}

function pick<T>(items: readonly T[], random?: RandomSource): T | undefined {
  if (items.length === 0) return undefined;
  if (random === undefined) return items[0];
  const value = Math.min(1, Math.max(0, random()));
  const index = Math.min(items.length - 1, Math.floor(value * items.length));
  return items[index];
}

function pickMany<T>(
  items: readonly T[],
  count: number,
  random?: RandomSource,
): T[] {
  const remaining = [...items];
  const picked: T[] = [];
  while (picked.length < count && remaining.length > 0) {
    const next = pick(remaining, random);
    if (next === undefined) break;
    picked.push(next);
    remaining.splice(remaining.indexOf(next), 1);
  }
  return picked;
}
