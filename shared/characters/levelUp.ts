import type { AbilityCode, Ref } from '../models/ContentPack';
import {
  ABILITY_CODES,
  type Character,
  type CharacterAsiBonus,
  type CharacterCantrip,
  type CharacterFeatureChoice,
  type CharacterGrantPick,
  type CharacterSpell,
  type ClassChoice,
  type ClassOptions,
  type FeatChoice,
  type FeatureDetail,
  type SubclassChoice,
} from '../models/Character';
import { abilityModifier, effectiveAbilityScore } from './derive';
import {
  syncFeatureChoices,
  type FeatureScope,
} from './featureChoices';
import {
  buildGrantPlan,
  featCategoryFor,
  grantKindLabel,
  grantPlanProblems,
  type ExpectedGrantSlot,
} from './grants';
import { multiclassRequirementProblems } from './multiclass';
import {
  buildSpellPlan,
  optionsWithSubclassSpells,
  spellbookPicks,
  spellContentProblems,
  spellPlanProblems,
  syncSpells,
} from './spells';

/** The rules a single class level adds, separate from the writer. The plan
 *  describes what the new level opens; `applyLevelUp` folds a review's answers
 *  into the character. Both are pure: the page supplies the content it read. */

export interface LevelUpHitPoints {
  /** Half the die plus one plus CON, never below 1. */
  fixed: number;
  /** The supplied die roll plus CON, never below 1. */
  rolled: (roll: number) => number;
}

export interface LevelUpSpellGrowth {
  from: number;
  to: number;
  /** The totals are totals, so the new level only adds this many. */
  gained: number;
}

export interface LevelUpSubclassRequirement {
  unlockLevel: number;
  /** True when the new level reaches the unlock and no subclass is stored. */
  required: boolean;
  /** Subclasses this new level may choose. */
  choices: SubclassChoice[];
}

export interface LevelUpPlan {
  classRef: Ref;
  className: string;
  hitDie: number;
  fromLevel: number;
  toLevel: number;
  characterLevel: number;
  /** Refusals. An empty list means the level can be written. */
  problems: string[];
  hitPoints: LevelUpHitPoints;
  newFeatures: FeatureDetail[];
  grantSlots: ExpectedGrantSlot[];
  /** The legal feat pool per grant kind the new level opens. */
  featPools: Record<string, FeatChoice[]>;
  asi: { required: boolean; featPool: FeatChoice[] };
  subclass: LevelUpSubclassRequirement | null;
  prepared: LevelUpSpellGrowth & { spellbook: boolean; book: Ref[] };
  cantrips: LevelUpSpellGrowth;
  maxSpellLevel: number;
  /** The class list plus the subclass's own list. */
  options: ClassOptions;
  classChoice: ClassChoice;
  chosenSubclass: SubclassChoice | null;
  classChoices: ClassChoice[];
}

export type AsiOrFeatChoice =
  | { kind: 'feat'; feat: Ref }
  | {
      kind: 'bonuses';
      /** +2 to one score, or +1 to two different scores. */
      bonuses: readonly { ability: AbilityCode; bonus: number }[];
    };

export interface LevelUpGrantChoice {
  kind: string;
  pickNo: number;
  feat?: Ref | null;
  item?: Ref | null;
}

export interface LevelUpSelection {
  /** Required when `rules.hpType` is `rolled`. */
  hpRoll?: number | null;
  subclass?: Ref | null;
  asi?: AsiOrFeatChoice | null;
  grants?: readonly LevelUpGrantChoice[];
  /** Only the difference the new level offers, not the full prepared list. */
  preparedSpells?: readonly Ref[];
  cantrips?: readonly Ref[];
  /** Answers to the choices the new features open. */
  featureChoices?: readonly CharacterFeatureChoice[];
}

export function planLevelUp(
  character: Character,
  classChoice: ClassChoice,
  subclass: SubclassChoice | null,
  classOptions: ClassOptions,
  classChoices: readonly ClassChoice[] = [classChoice],
): LevelUpPlan {
  const entry = character.classes.find((candidate) => candidate.class === classChoice.ref);
  const fromLevel = entry?.level ?? 0;
  const toLevel = fromLevel + 1;
  const characterLevel = totalLevel(character);
  const problems = levelProblems(
    character,
    classChoice,
    entry,
    toLevel,
    characterLevel,
    classChoices,
  );

  const constitution = abilityModifier(effectiveAbilityScore(character, 'CON'));
  const fixed = Math.max(1, Math.floor(classChoice.hitDie / 2) + 1 + constitution);
  const rolled = (roll: number): number => Math.max(1, roll + constitution);
  const grantSlots = buildGrantPlan(
    [{ class: classChoice.ref, level: toLevel }],
    [classChoice],
  ).filter((slot) => slot.level === toLevel);
  const options = optionsWithSubclassSpells(classOptions, subclass ?? undefined);
  const featurePlan = classFeatureDetails(classChoice, subclass);
  const oldSpellPlan = buildSpellPlan(classChoice, fromLevel, subclass ?? undefined);
  const newSpellPlan = buildSpellPlan(classChoice, toLevel, subclass ?? undefined);
  const featPools = featPoolsFor(grantSlots, classOptions, character);

  return {
    classRef: classChoice.ref,
    className: classChoice.name,
    hitDie: classChoice.hitDie,
    fromLevel,
    toLevel,
    characterLevel,
    problems,
    hitPoints: { fixed, rolled },
    newFeatures: featurePlan.filter(
      (feature) => feature.level !== null && feature.level === toLevel,
    ),
    grantSlots,
    featPools,
    asi: {
      required: grantSlots.some((slot) => slot.kind === 'asi_or_feat'),
      featPool: featPools['asi_or_feat'] ?? [],
    },
    subclass: subclassRequirement(classChoice, entry?.subclass ?? null, toLevel),
    prepared: {
      from: oldSpellPlan.preparedCap,
      to: newSpellPlan.preparedCap,
      gained: Math.max(0, newSpellPlan.preparedCap - oldSpellPlan.preparedCap),
      spellbook: newSpellPlan.spellbook,
      book: spellbookPicks(character.featureChoices, featurePlan),
    },
    cantrips: {
      from: oldSpellPlan.cantripCap,
      to: newSpellPlan.cantripCap,
      gained: Math.max(0, newSpellPlan.cantripCap - oldSpellPlan.cantripCap),
    },
    maxSpellLevel: newSpellPlan.maxSpellLevel,
    options,
    classChoice,
    chosenSubclass: subclass,
    classChoices: [...classChoices],
  };
}

function levelProblems(
  character: Character,
  classChoice: ClassChoice,
  entry: Character['classes'][number] | undefined,
  toLevel: number,
  characterLevel: number,
  classChoices: readonly ClassChoice[],
): string[] {
  const problems: string[] = [];
  if (entry === undefined) {
    problems.push(`the character has no ${classChoice.name} level to raise`);
    return problems;
  }
  if (characterLevel >= 20) {
    problems.push('a character cannot rise above level 20');
  }
  if (toLevel > 20) {
    problems.push(`${classChoice.name} cannot rise above class level 20`);
  }
  const nextClasses = character.classes.map((candidate) => {
    if (candidate.class !== classChoice.ref) return candidate;
    return { ...candidate, level: toLevel };
  });
  problems.push(
    ...multiclassRequirementProblems(
      nextClasses,
      classChoices,
      scoresOf(character),
      character.rules.obeyMulticlassRequirements,
    ),
  );
  return problems;
}

function featPoolsFor(
  slots: readonly ExpectedGrantSlot[],
  options: ClassOptions,
  character: Character,
): Record<string, FeatChoice[]> {
  const pools: Record<string, FeatChoice[]> = {};
  for (const slot of slots) {
    if (slot.kind in pools) continue;
    pools[slot.kind] = eligibleFeats(options, slot.kind, character);
  }
  return pools;
}

function subclassRequirement(
  classChoice: ClassChoice,
  current: Ref | null,
  toLevel: number,
): LevelUpSubclassRequirement | null {
  if (classChoice.subclasses.length === 0) return null;
  const unlockLevel = Math.min(...classChoice.subclasses.map((entry) => entry.unlockLevel));
  return {
    unlockLevel,
    required: current === null && toLevel >= unlockLevel,
    choices: classChoice.subclasses.filter((entry) => entry.unlockLevel <= toLevel),
  };
}

/** A class feature's scope is the class level; a subclass feature travels with
 *  it. Picked `feature_option` children are scopes too, exactly as creation
 *  builds them. */
function classScopes(
  classChoice: ClassChoice,
  subclass: SubclassChoice | null,
  level: number,
  picks: readonly CharacterFeatureChoice[],
): FeatureScope[] {
  const features = classFeatureDetails(classChoice, subclass);
  const chosen = chosenOptionFeatures(features, picks);
  return [...features, ...chosen]
    .filter((feature) => feature.level === null || feature.level <= level)
    .map((feature) => ({ feature, level }));
}

function classFeatureDetails(
  classChoice: ClassChoice,
  subclass: SubclassChoice | null,
): FeatureDetail[] {
  return [...classChoice.features, ...(subclass?.features ?? [])];
}

function chosenOptionFeatures(
  features: readonly FeatureDetail[],
  picks: readonly CharacterFeatureChoice[],
): FeatureDetail[] {
  const selected = new Set(
    picks
      .filter((pick) => 'feature' in pick.payload)
      .map((pick) => {
        if ('feature' in pick.payload) return pick.payload.feature;
        return '';
      }),
  );
  const chosen: FeatureDetail[] = [];
  for (const feature of features) {
    for (const option of feature.options ?? []) {
      if (!selected.has(option.ref)) continue;
      chosen.push(option, ...chosenOptionFeatures([option], picks));
    }
  }
  return chosen;
}

function featureRefs(features: readonly FeatureDetail[]): Set<Ref> {
  const refs = new Set<Ref>();
  for (const feature of features) {
    refs.add(feature.ref);
    for (const ref of featureRefs(feature.options ?? [])) refs.add(ref);
  }
  return refs;
}

/** Creation's `legalFeats` is private to the quick builder, so the level-up
 *  repeats its filters: category, unmet ability gate, already taken. A feat a
 *  level cannot legally take is not offered. */
function eligibleFeats(
  options: ClassOptions,
  kind: string,
  character: Character,
): FeatChoice[] {
  const category = featCategoryFor(kind);
  if (category === null) return [];
  const scores = scoresOf(character);
  const taken = new Set(
    character.grantPicks
      .map((pick) => pick.feat)
      .filter((feat): feat is Ref => feat !== null),
  );
  return options.feats.filter(
    (feat) =>
      feat.category === category &&
      !taken.has(feat.ref) &&
      feat.prerequisites.every(
        (prereq) => (scores[prereq.ability] ?? 10) >= prereq.minScore,
      ),
  );
}

function scoresOf(character: Character): Record<AbilityCode, number> {
  const scores = {} as Record<AbilityCode, number>;
  for (const ability of ABILITY_CODES) {
    scores[ability] = effectiveAbilityScore(character, ability);
  }
  return scores;
}

function totalLevel(character: Character): number {
  return character.classes.reduce((sum, entry) => sum + entry.level, 0);
}

export function applyLevelUp(
  character: Character,
  plan: LevelUpPlan,
  selection: LevelUpSelection = {},
): Character {
  if (plan.problems.length > 0) throw new Error(plan.problems.join('; '));
  const index = character.classes.findIndex((entry) => entry.class === plan.classRef);
  if (index < 0) throw new Error(`the character has no ${plan.className} level to raise`);
  const entry = character.classes[index];
  if (entry === undefined) throw new Error(`the character has no ${plan.className} level to raise`);

  const subclassRef = resolvedSubclass(plan, entry.subclass, selection.subclass);
  const subclass = plan.classChoice.subclasses.find((choice) => choice.ref === subclassRef) ?? null;
  const hitPointGain = hitPointGainFor(character, plan, selection.hpRoll);
  const grants = grantRows(plan, character, selection);
  const spells = spellRows(plan, character, selection);
  const featureChoices = resolvedFeatureChoices(
    character,
    plan,
    subclass,
    selection.featureChoices ?? [],
  );
  const featureDetails = classFeatureDetails(plan.classChoice, subclass);
  const synced = syncSpells(
    buildSpellPlan(plan.classChoice, plan.toLevel, subclass ?? undefined),
    plan.options,
    [...character.spells, ...spells.spells],
    [...character.cantrips, ...spells.cantrips],
    plan.classRef,
    spellbookPicks(featureChoices, featureDetails),
  );

  const classes = character.classes.map((candidate, at) => {
    if (at !== index) return candidate;
    return { ...candidate, level: plan.toLevel, subclass: subclassRef };
  });
  const next: Character = {
    ...character,
    classes,
    hp: {
      max: character.hp.max + hitPointGain,
      current: character.hp.current + hitPointGain,
      temp: character.hp.temp,
    },
    grantPicks: [...character.grantPicks, ...grants.picks],
    asiBonuses: [...character.asiBonuses, ...grants.bonuses],
    spells: synced.spells,
    cantrips: synced.cantrips,
    featureChoices,
  };
  validateNext(next, plan, subclass);
  return next;
}

function resolvedSubclass(
  plan: LevelUpPlan,
  current: Ref | null,
  selected: Ref | null | undefined,
): Ref | null {
  if (selected !== undefined && selected !== null) {
    const allowed = plan.subclass?.choices.some((choice) => choice.ref === selected) ?? false;
    if (!allowed) throw new Error(`"${selected}" is not a ${plan.className} subclass at level ${plan.toLevel}`);
    return selected;
  }
  if (plan.subclass?.required === true && current === null) {
    throw new Error(`choose a subclass for ${plan.className} at level ${plan.toLevel}`);
  }
  return current;
}

function hitPointGainFor(
  character: Character,
  plan: LevelUpPlan,
  roll: number | null | undefined,
): number {
  if (character.rules.hpType !== 'rolled') return plan.hitPoints.fixed;
  if (roll === null || roll === undefined) {
    throw new Error(`roll a d${plan.hitDie} for the ${plan.className} hit points`);
  }
  if (!Number.isInteger(roll) || roll < 1 || roll > plan.hitDie) {
    throw new Error(`the hit point roll must be 1 to ${plan.hitDie}`);
  }
  return plan.hitPoints.rolled(roll);
}

function grantRows(
  plan: LevelUpPlan,
  character: Character,
  selection: LevelUpSelection,
): { picks: CharacterGrantPick[]; bonuses: CharacterAsiBonus[] } {
  const picks: CharacterGrantPick[] = [];
  const bonuses: CharacterAsiBonus[] = [];
  for (const slot of plan.grantSlots) {
    if (slot.kind === 'asi_or_feat') {
      const result = asiRows(plan, slot, selection.asi ?? null);
      picks.push(result.pick);
      bonuses.push(...result.bonuses);
      continue;
    }
    const chosen = selection.grants?.find(
      (entry) => entry.kind === slot.kind && entry.pickNo === slot.pickNo,
    );
    if (chosen === undefined) {
      if (contentCanFill(plan, slot, character)) {
        throw new Error(
          `choose ${grantKindLabel(slot.kind)} at ${slot.className} level ${slot.level}`,
        );
      }
      continue;
    }
    picks.push(grantPick(plan, slot, chosen.feat ?? null, chosen.item ?? null));
  }
  return { picks, bonuses };
}

function contentCanFill(
  plan: LevelUpPlan,
  slot: ExpectedGrantSlot,
  character: Character,
): boolean {
  if (slot.kind === 'weapon_mastery') return plan.options.weapons.length > 0;
  return eligibleFeats(plan.options, slot.kind, character).length > 0;
}

function asiRows(
  plan: LevelUpPlan,
  slot: ExpectedGrantSlot,
  choice: AsiOrFeatChoice | null,
): { pick: CharacterGrantPick; bonuses: CharacterAsiBonus[] } {
  const where = `${slot.className} level ${slot.level}`;
  if (choice === null) {
    throw new Error(`choose an ability score improvement or a feat at ${where}`);
  }
  if (choice.kind === 'feat') {
    if (!plan.asi.featPool.some((feat) => feat.ref === choice.feat)) {
      throw new Error(`"${choice.feat}" is not a legal feat at ${where}`);
    }
    return { pick: grantPick(plan, slot, choice.feat, null), bonuses: [] };
  }
  const bonuses = bonusRows(slot, choice.bonuses);
  return { pick: grantPick(plan, slot, null, null), bonuses };
}

/** 2024 Ability Score Improvement: +2 to one score, or +1 to two different
 *  scores. This is the shape `grantPlanProblems` already enforces at creation. */
function bonusRows(
  slot: ExpectedGrantSlot,
  bonuses: readonly { ability: AbilityCode; bonus: number }[],
): CharacterAsiBonus[] {
  const where = `${slot.className} level ${slot.level}`;
  const twoTo = bonuses.length === 1 && bonuses[0]?.bonus === 2;
  const oneToOne = bonuses.length === 2 && bonuses.every((entry) => entry.bonus === 1);
  if (!twoTo && !oneToOne) {
    throw new Error(`increase one ability by 2 or two abilities by 1 at ${where}`);
  }
  const distinct = new Set(bonuses.map((entry) => entry.ability));
  if (distinct.size !== bonuses.length) {
    throw new Error(`use a different ability for each bonus at ${where}`);
  }
  return bonuses.map((entry) => ({
    class: slot.class,
    level: slot.level,
    pickNo: slot.pickNo,
    ability: entry.ability,
    bonus: entry.bonus,
  }));
}

function grantPick(
  plan: LevelUpPlan,
  slot: ExpectedGrantSlot,
  feat: Ref | null,
  item: Ref | null,
): CharacterGrantPick {
  if (slot.kind === 'weapon_mastery') {
    if (item !== null && !plan.options.weapons.some((weapon) => weapon.ref === item)) {
      throw new Error(`choose a ${plan.className} mastery weapon instead of "${item}"`);
    }
    return { class: slot.class, level: slot.level, kind: slot.kind, pickNo: slot.pickNo, feat: null, item };
  }
  if (feat !== null && !(plan.featPools[slot.kind] ?? []).some((entry) => entry.ref === feat)) {
    throw new Error(`"${feat}" is not a legal ${grantKindLabel(slot.kind)} at ${slot.className} level ${slot.level}`);
  }
  return { class: slot.class, level: slot.level, kind: slot.kind, pickNo: slot.pickNo, feat, item: null };
}

function spellRows(
  plan: LevelUpPlan,
  character: Character,
  selection: LevelUpSelection,
): { spells: CharacterSpell[]; cantrips: CharacterCantrip[] } {
  const cantrips = cantripRows(plan, character, selection.cantrips ?? []);
  const spells = preparedRows(plan, character, selection.preparedSpells ?? []);
  return { spells, cantrips };
}

function cantripRows(
  plan: LevelUpPlan,
  character: Character,
  refs: readonly Ref[],
): CharacterCantrip[] {
  const existing = new Set(
    character.cantrips
      .filter((entry) => entry.class === plan.classRef)
      .map((entry) => entry.spell),
  );
  const rows: CharacterCantrip[] = [];
  for (const ref of [...new Set(refs)]) {
    if (existing.has(ref) || rows.some((row) => row.spell === ref)) continue;
    const spell = plan.options.spells.find((candidate) => candidate.ref === ref);
    if (spell === undefined || spell.level !== 0) {
      throw new Error(`${ref} is not a ${plan.className} cantrip`);
    }
    rows.push({ spell: ref, class: plan.classRef });
  }
  if (rows.length > plan.cantrips.gained) {
    throw new Error(
      `choose at most ${plan.cantrips.gained} new ${plan.className} cantrip(s) at level ${plan.toLevel}`,
    );
  }
  return rows;
}

function preparedRows(
  plan: LevelUpPlan,
  character: Character,
  refs: readonly Ref[],
): CharacterSpell[] {
  const existing = new Set(
    character.spells
      .filter((entry) => entry.class === plan.classRef && entry.prepared)
      .map((entry) => entry.spell),
  );
  const rows: CharacterSpell[] = [];
  for (const ref of [...new Set(refs)]) {
    if (existing.has(ref) || rows.some((row) => row.spell === ref)) continue;
    const spell = plan.options.spells.find((candidate) => candidate.ref === ref);
    if (spell === undefined || spell.level < 1 || spell.level > plan.maxSpellLevel) {
      throw new Error(`${ref} is not a ${plan.className} spell at this level`);
    }
    if (plan.prepared.spellbook && !plan.prepared.book.includes(ref)) {
      throw new Error(`add "${ref}" to the ${plan.className} spellbook before preparing it`);
    }
    rows.push({ spell: ref, class: plan.classRef, prepared: true, inSpellbook: plan.prepared.spellbook });
  }
  if (rows.length > plan.prepared.gained) {
    throw new Error(
      `choose at most ${plan.prepared.gained} new ${plan.className} prepared spell(s) at level ${plan.toLevel}`,
    );
  }
  return rows;
}

function resolvedFeatureChoices(
  character: Character,
  plan: LevelUpPlan,
  subclass: SubclassChoice | null,
  added: readonly CharacterFeatureChoice[],
): CharacterFeatureChoice[] {
  const merged = mergePicks(character.featureChoices, added);
  const features = classFeatureDetails(plan.classChoice, subclass);
  const owned = featureRefs(features);
  const scopes = classScopes(plan.classChoice, subclass, plan.toLevel, merged);
  const inClass = merged.filter((pick) => owned.has(pick.feature));
  const outside = merged.filter((pick) => !owned.has(pick.feature));
  return [...outside, ...syncFeatureChoices(inClass, scopes).choices];
}

function mergePicks(
  existing: readonly CharacterFeatureChoice[],
  added: readonly CharacterFeatureChoice[],
): CharacterFeatureChoice[] {
  const merged = [...existing];
  for (const pick of added) {
    const at = merged.findIndex(
      (candidate) =>
        candidate.feature === pick.feature &&
        candidate.choiceKey === pick.choiceKey &&
        candidate.pickNo === pick.pickNo,
    );
    if (at < 0) {
      merged.push(pick);
      continue;
    }
    merged[at] = pick;
  }
  return merged;
}

function validateNext(
  next: Character,
  plan: LevelUpPlan,
  subclass: SubclassChoice | null,
): void {
  const problems: string[] = [];
  problems.push(
    ...grantPlanProblems(
      buildGrantPlan(next.classes, plan.classChoices),
      next.grantPicks,
      next.asiBonuses,
      false,
    ),
  );
  const spellPlan = buildSpellPlan(plan.classChoice, plan.toLevel, subclass ?? undefined);
  problems.push(...spellPlanProblems(spellPlan, next.spells, next.cantrips, plan.classRef));
  problems.push(
    ...spellContentProblems(spellPlan, next.spells, next.cantrips, plan.classRef, plan.options),
  );
  problems.push(
    ...multiclassRequirementProblems(
      next.classes,
      plan.classChoices,
      scoresOf(next),
      next.rules.obeyMulticlassRequirements,
    ),
  );
  if (problems.length > 0) throw new Error(problems.join('; '));
}
