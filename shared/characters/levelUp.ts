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
  type ItemDetail,
  type SubclassChoice,
} from '../models/Character';
import { ABILITY_SCORE_MAX } from './abilityScores';
import { changesAt } from './choiceChange';
import { featNeedsMet, featureRefsReached, visibleClassFeatures } from './creationReplacement';
import { abilityModifier, effectiveAbilityScore } from './derive';
import { characterHpBonus, equippedRefs, grownHp, ownedHpPerLevel } from './hpBonus';
import { withOpenedChoices } from './invocationChoices';
import { ownedFeatRefs, repeatableFeatRefs } from './ownedFeats';
import {
  syncFeatureChoices,
  type FeatureScope,
} from './featureChoices';
import {
  buildGrantPlan,
  featCategoriesFor,
  grantKindLabel,
  grantPlanProblems,
  scoresMeetFeat,
  slotKey,
  type ExpectedGrantSlot,
  type GrantSelection,
} from './grants';
import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import { multiclassRequirementProblems } from './multiclass';

type Translate = (message: MessageRef) => string;

const defaultTranslate: Translate = (message) => translate(EN, message);
import {
  buildSpellPlan,
  optionsWithSubclassSpells,
  withPreparedPool,
  spellbookPicks,
  spellContentProblems,
  spellPlanProblems,
  syncSpells,
  type SpellSelection,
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
  /** The totals are totals, so the new level adds up to the new one. */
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
  /** What the new level adds to the maximum through features (Dwarven
   *  Toughness), on top of the hit points above. */
  hpBonusGain: number;
  newFeatures: FeatureDetail[];
  grantSlots: ExpectedGrantSlot[];
  /** Slots of earlier levels whose pick this level lets the player replace (a
   *  Fighter's Fighting Style). */
  changeableSlots: ExpectedGrantSlot[];
  /** The legal feat pool per grant kind the new level opens. */
  featPools: Record<string, FeatChoice[]>;
  asi: { required: boolean; featPool: FeatChoice[] };
  subclass: LevelUpSubclassRequirement | null;
  prepared: LevelUpSpellGrowth & { spellbook: boolean };
  /** Gaining the level lets the player swap one prepared spell for another
   *  from `options`. Other classes change theirs after a Long Rest. */
  replaceable: boolean;
  /** Gaining the level lets the player swap one cantrip for another. */
  cantripReplaceable: boolean;
  cantrips: LevelUpSpellGrowth;
  maxSpellLevel: number;
  /** The class list plus the subclass's own list. */
  options: ClassOptions;
  classChoice: ClassChoice;
  chosenSubclass: SubclassChoice | null;
  classChoices: ClassChoice[];
  /** What the hit point bonus is counted from. */
  hpSources: HpSources;
}

/** The content whose hit points per level the character's traits, feats and
 *  equipped items add up to. */
export interface HpSources {
  speciesFeatures: readonly FeatureDetail[];
  feats: readonly FeatChoice[];
  items: readonly ItemDetail[];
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
  /** The prepared spells given up for new ones, at most one. */
  replacedSpells?: readonly Ref[];
  cantrips?: readonly Ref[];
  /** The cantrips given up for new ones, at most one. */
  replacedCantrips?: readonly Ref[];
  /** The picks that take the place of the ones in `changeableSlots`. */
  changedGrants?: readonly CharacterGrantPick[];
  /** Every pick of the character at the new level. Absent keeps the stored ones. */
  featureChoices?: readonly CharacterFeatureChoice[];
}

export function planLevelUp(
  character: Character,
  classChoice: ClassChoice,
  subclass: SubclassChoice | null,
  classOptions: ClassOptions,
  classChoices: readonly ClassChoice[] = [classChoice],
  t: Translate = defaultTranslate,
  classLists: Readonly<Record<Ref, ClassOptions>> = {},
  hpSources: HpSources = { speciesFeatures: [], feats: [], items: [] },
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
    t,
  );

  const constitution = abilityModifier(effectiveAbilityScore(character, 'CON'));
  const fixed = Math.max(1, Math.floor(classChoice.hitDie / 2) + 1 + constitution);
  const rolled = (roll: number): number => Math.max(1, roll + constitution);
  const grantSlots = buildGrantPlan(
    [{ class: classChoice.ref, level: toLevel }],
    [classChoice],
  ).filter((slot) => slot.level === toLevel);
  const changeableSlots = changeableSlotsOf(classChoice, toLevel);
  const options = withPreparedPool(
    optionsWithSubclassSpells(classOptions, subclass ?? undefined),
    toLevel,
    (ref) => classLists[ref],
  );
  const featurePlan = visibleClassFeatures(classChoice, subclass, toLevel);
  const oldSpellPlan = buildSpellPlan(classChoice, fromLevel, subclass ?? undefined);
  const newSpellPlan = buildSpellPlan(classChoice, toLevel, subclass ?? undefined);
  const held = featureRefsReached(featurePlan, toLevel);
  const featPools = featPoolsFor([...grantSlots, ...changeableSlots], classOptions, character, held);

  return {
    classRef: classChoice.ref,
    className: classChoice.name,
    hitDie: classChoice.hitDie,
    fromLevel,
    toLevel,
    characterLevel,
    problems,
    hitPoints: { fixed, rolled },
    hpBonusGain: hpBonusGainFor(
      character,
      hpSources,
      classChoices,
      classChoice.ref,
      toLevel,
      subclass,
      [],
      [],
    ),
    hpSources,
    newFeatures: featurePlan.filter(
      (feature) => feature.level !== null && feature.level === toLevel,
    ),
    grantSlots,
    changeableSlots,
    featPools,
    asi: {
      required: grantSlots.some((slot) => slot.kind === 'asi_or_feat'),
      featPool: featPools['asi_or_feat'] ?? [],
    },
    subclass: subclassRequirement(classChoice, entry?.subclass ?? null, toLevel),
    prepared: {
      from: oldSpellPlan.preparedCap,
      to: newSpellPlan.preparedCap,
      gained: spellsGained(
        newSpellPlan.preparedCap,
        oldSpellPlan.preparedCap,
        character.spells.filter((row) => row.prepared && isOwnRow(row, classChoice.ref)),
      ),
      spellbook: newSpellPlan.spellbook,
    },
    replaceable:
      (classChoice.preparedChange ?? 'level_up') === 'level_up' && newSpellPlan.preparedCap > 0,
    cantripReplaceable: classChoice.cantripChange === 'level_up' && oldSpellPlan.cantripCap > 0,
    cantrips: {
      from: oldSpellPlan.cantripCap,
      to: newSpellPlan.cantripCap,
      gained: spellsGained(
        newSpellPlan.cantripCap,
        oldSpellPlan.cantripCap,
        character.cantrips.filter((row) => isOwnRow(row, classChoice.ref)),
      ),
    },
    maxSpellLevel: newSpellPlan.maxSpellLevel,
    options,
    classChoice,
    chosenSubclass: subclass,
    classChoices: [...classChoices],
  };
}

/** A place left open before, or freed by a feature that gives the same spell,
 *  can be filled with this level's. */
function spellsGained(to: number, from: number, held: readonly CharacterCantrip[]): number {
  return Math.max(0, to - from, to - held.length);
}

function isOwnRow(row: CharacterCantrip, classRef: Ref): boolean {
  return row.class === classRef && row.granted !== true;
}

function changeableSlotsOf(classChoice: ClassChoice, toLevel: number): ExpectedGrantSlot[] {
  const kinds = new Set<string>(
    (classChoice.grantChanges ?? [])
      .filter((entry) => changesAt(entry.change, 'level_up') !== 'none')
      .map((entry) => entry.kind),
  );
  return buildGrantPlan([{ class: classChoice.ref, level: toLevel }], [classChoice]).filter(
    (slot) => slot.level < toLevel && kinds.has(slot.kind),
  );
}

function levelProblems(
  character: Character,
  classChoice: ClassChoice,
  entry: Character['classes'][number] | undefined,
  toLevel: number,
  characterLevel: number,
  classChoices: readonly ClassChoice[],
  t: Translate,
): string[] {
  const problems: string[] = [];
  if (entry === undefined) {
    problems.push(
      t({ key: 'problem.level.noClass', values: { class: classChoice.name } }),
    );
    return problems;
  }
  if (characterLevel >= 20) {
    problems.push(t({ key: 'problem.level.total' }));
  }
  if (toLevel > 20) {
    problems.push(
      t({ key: 'problem.level.class', values: { class: classChoice.name } }),
    );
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
      t,
    ),
  );
  return problems;
}

function featPoolsFor(
  slots: readonly ExpectedGrantSlot[],
  options: ClassOptions,
  character: Character,
  held: ReadonlySet<Ref>,
): Record<string, FeatChoice[]> {
  const pools: Record<string, FeatChoice[]> = {};
  for (const slot of slots) {
    if (slot.kind in pools) continue;
    pools[slot.kind] = eligibleFeats(options, slot.kind, character, held);
  }
  return pools;
}

function subclassRequirement(
  classChoice: ClassChoice,
  current: Ref | null,
  toLevel: number,
): LevelUpSubclassRequirement | null {
  const choices = classChoice.subclasses.filter((entry) => entry.unlockLevel <= toLevel);
  if (choices.length === 0) return null;
  const unlockLevel = Math.min(...choices.map((entry) => entry.unlockLevel));
  return {
    unlockLevel,
    required: current === null,
    choices,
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
  const features = visibleClassFeatures(classChoice, subclass, level);
  const chosen = chosenOptionFeatures(features, picks);
  return [...features, ...chosen]
    .filter((feature) => feature.level === null || feature.level <= level)
    .map((feature) => ({ feature: withOpenedChoices(feature, picks), level }));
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
 *  repeats its filters: category, unmet ability gate, unmet feature, already taken. A feat a
 *  level cannot legally take is not offered. */
function eligibleFeats(
  options: ClassOptions,
  kind: string,
  character: Character,
  held: ReadonlySet<Ref>,
): FeatChoice[] {
  const categories = featCategoriesFor(kind);
  if (categories.length === 0) return [];
  const scores = scoresOf(character);
  const taken = ownedFeatRefs(character);
  return options.feats.filter(
    (feat) =>
      categories.includes(feat.category) &&
      (feat.repeatable === true || !taken.has(feat.ref)) &&
      featNeedsMet(feat, held) &&
      scoresMeetFeat(feat, scores),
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

/** The picks of this class at the level being gained, from a selection that
 *  holds every pick the character has. */
export function levelUpGrants(
  plan: LevelUpPlan,
  selection: GrantSelection,
): { asi: AsiOrFeatChoice | null; grants: LevelUpGrantChoice[] } {
  const isNew = (row: { class: Ref; level: number }): boolean =>
    row.class === plan.classRef && row.level === plan.toLevel;
  const picks = selection.grantPicks.filter(isNew);
  const grants = picks
    .filter((pick) => pick.kind !== 'asi_or_feat')
    .map(({ kind, pickNo, feat, item }) => ({ kind, pickNo, feat, item }));
  const increase = picks.find((pick) => pick.kind === 'asi_or_feat');
  return { asi: asiChoiceFrom(increase, selection.asiBonuses.filter(isNew)), grants };
}

function asiChoiceFrom(
  pick: CharacterGrantPick | undefined,
  bonuses: readonly CharacterAsiBonus[],
): AsiOrFeatChoice | null {
  if (pick === undefined) return null;
  if (pick.feat !== null) return { kind: 'feat', feat: pick.feat };
  if (bonuses.length === 0) return null;
  return {
    kind: 'bonuses',
    bonuses: bonuses.map(({ ability, bonus }) => ({ ability, bonus })),
  };
}

/** What the class gains over its stored lists. A spell it only holds in its
 *  book counts as new once it is prepared. */
export function levelUpSpells(
  character: Character,
  classRef: Ref,
  picked: SpellSelection,
): {
  cantrips: Ref[];
  replacedCantrips: Ref[];
  preparedSpells: Ref[];
  replacedSpells: Ref[];
} {
  const owned = new Set(
    character.spells
      .filter((row) => row.class === classRef && (row.prepared || row.granted === true))
      .map((row) => row.spell),
  );
  const known = new Set(
    character.cantrips.filter((row) => row.class === classRef).map((row) => row.spell),
  );
  return {
    cantrips: picked.cantrips
      .filter((row) => row.class === classRef && row.granted !== true && !known.has(row.spell))
      .map((row) => row.spell),
    replacedCantrips: character.cantrips
      .filter(
        (row) =>
          row.class === classRef &&
          row.granted !== true &&
          !picked.cantrips.some((entry) => entry.class === classRef && entry.spell === row.spell),
      )
      .map((row) => row.spell),
    preparedSpells: picked.spells
      .filter(
        (row) =>
          row.class === classRef &&
          row.prepared &&
          row.granted !== true &&
          !owned.has(row.spell),
      )
      .map((row) => row.spell),
    replacedSpells: character.spells
      .filter(
        (row) =>
          row.class === classRef &&
          row.prepared &&
          row.granted !== true &&
          !picked.spells.some((entry) => entry.class === classRef && entry.spell === row.spell),
      )
      .map((row) => row.spell),
  };
}

export function applyLevelUp(
  character: Character,
  plan: LevelUpPlan,
  selection: LevelUpSelection = {},
  t: Translate = defaultTranslate,
): Character {
  if (plan.problems.length > 0) throw new Error(plan.problems.join('; '));
  const index = character.classes.findIndex((entry) => entry.class === plan.classRef);
  if (index < 0) {
    throw new Error(t({ key: 'problem.level.noClass', values: { class: plan.className } }));
  }
  const entry = character.classes[index];
  if (entry === undefined) {
    throw new Error(t({ key: 'problem.level.noClass', values: { class: plan.className } }));
  }

  const subclassRef = resolvedSubclass(plan, entry.subclass, selection.subclass, t);
  const subclass = plan.classChoice.subclasses.find((choice) => choice.ref === subclassRef) ?? null;
  const hitPointGain = hitPointGainFor(character, plan, selection.hpRoll, t);
  const grants = grantRows(plan, character, selection, t);
  const featureChoices = resolvedFeatureChoices(
    plan,
    subclass,
    selection.featureChoices ?? character.featureChoices,
  );
  const featureDetails = visibleClassFeatures(plan.classChoice, subclass, plan.toLevel);
  const book = spellbookPicks(featureChoices, featureDetails);
  const replaced = replacedSpellRefs(plan, character, selection.replacedSpells ?? [], t);
  const replacedCantrips = replacedCantripRefs(
    plan,
    character,
    selection.replacedCantrips ?? [],
    t,
  );
  const cantrips = cantripRows(
    plan,
    character,
    selection.cantrips ?? [],
    replacedCantrips.length,
    t,
  );
  const prepared = preparedRows(
    plan,
    character,
    selection.preparedSpells ?? [],
    replaced.length,
    book,
    t,
  );
  const synced = syncSpells(
    buildSpellPlan(plan.classChoice, plan.toLevel, subclass ?? undefined),
    plan.options,
    withPrepared(withoutReplaced(character.spells, replaced, plan.classRef), prepared),
    [...withoutReplaced(character.cantrips, replacedCantrips, plan.classRef), ...cantrips],
    plan.classRef,
    book,
  );

  const classes = character.classes.map((candidate, at) => {
    if (at !== index) return candidate;
    return { ...candidate, level: plan.toLevel, subclass: subclassRef };
  });
  const next: Character = {
    ...character,
    classes,
    hp: grownHp(character.hp, hitPointGain, levelUpHpBonusGain(character, plan, selection)),
    grantPicks: [
      ...withChangedGrants(plan, character.grantPicks, selection.changedGrants ?? [], t),
      ...grants.picks,
    ],
    asiBonuses: [...character.asiBonuses, ...grants.bonuses],
    spells: synced.spells,
    cantrips: synced.cantrips,
    featureChoices,
  };
  validateNext(next, plan, subclass, t);
  return next;
}

/** A spell prepared out of the book replaces its unprepared row. */
function withPrepared(
  stored: readonly CharacterSpell[],
  added: readonly CharacterSpell[],
): CharacterSpell[] {
  const replaced = (row: CharacterSpell): boolean =>
    !row.prepared &&
    row.granted !== true &&
    added.some((entry) => entry.spell === row.spell && entry.class === row.class);
  return [...stored.filter((row) => !replaced(row)), ...added];
}

function resolvedSubclass(
  plan: LevelUpPlan,
  current: Ref | null,
  selected: Ref | null | undefined,
  t: Translate,
): Ref | null {
  if (selected !== undefined && selected !== null) {
    const allowed = plan.subclass?.choices.some((choice) => choice.ref === selected) ?? false;
    if (!allowed) {
      throw new Error(
        t({
          key: 'problem.levelUp.subclassNotAllowed',
          values: { ref: selected, class: plan.className, level: plan.toLevel },
        }),
      );
    }
    return selected;
  }
  if (plan.subclass?.required === true && current === null) {
    throw new Error(
      t({
        key: 'problem.levelUp.subclassRequired',
        values: { class: plan.className, level: plan.toLevel },
      }),
    );
  }
  return current;
}

/** The feats the selection adds: a chosen feat, or a feat a pick opens. */
function newFeatRefs(selection: LevelUpSelection): Ref[] {
  const refs: Ref[] = [];
  for (const grant of selection.grants ?? []) {
    if (grant.feat !== null && grant.feat !== undefined) refs.push(grant.feat);
  }
  if (selection.asi?.kind === 'feat') refs.push(selection.asi.feat);
  for (const pick of selection.featureChoices ?? []) {
    if ('feat' in pick.payload) refs.push(pick.payload.feat);
  }
  return refs;
}

/** What this level adds to the hit point maximum through traits, feats and
 *  equipped items, counting a feat the level itself gives at its full amount
 *  for every character level. The review, the hint and the write use it. */
export function levelUpHpBonusGain(
  character: Character,
  plan: LevelUpPlan,
  selection: LevelUpSelection,
): number {
  return hpBonusGainFor(
    character,
    plan.hpSources,
    plan.classChoices,
    plan.classRef,
    plan.toLevel,
    plan.chosenSubclass,
    newFeatRefs(selection),
    lostFeatRefs(character, selection),
  );
}

/** The feats that go with a pick the level replaces. */
function lostFeatRefs(character: Character, selection: LevelUpSelection): Ref[] {
  if (selection.featureChoices === undefined) return [];
  const kept = newFeatRefs(selection);
  return character.featureChoices.flatMap((pick) => {
    if (!('feat' in pick.payload) || kept.includes(pick.payload.feat)) return [];
    return [pick.payload.feat];
  });
}

function hpBonusGainFor(
  character: Character,
  sources: HpSources,
  classChoices: readonly ClassChoice[],
  classRef: Ref,
  toLevel: number,
  subclass: SubclassChoice | null,
  newFeats: readonly Ref[],
  lostFeats: readonly Ref[],
): number {
  const classes = character.classes.map((entry) => {
    if (entry.class !== classRef) return entry;
    return { ...entry, level: toLevel, subclass: subclass?.ref ?? entry.subclass };
  });
  const held = ownedFeatRefs(character);
  const equipped = equippedRefs(character);
  const owned = ownedHpPerLevel(sources.feats, held, sources.items, equipped);
  const grown = ownedHpPerLevel(
    sources.feats,
    new Set([...[...held].filter((ref) => !lostFeats.includes(ref)), ...newFeats]),
    sources.items,
    equipped,
  );
  const before = characterHpBonus(character, sources.speciesFeatures, classChoices, owned);
  const after = characterHpBonus(
    { ...character, classes },
    sources.speciesFeatures,
    classChoices,
    grown,
  );
  return after - before;
}

function hitPointGainFor(
  character: Character,
  plan: LevelUpPlan,
  roll: number | null | undefined,
  t: Translate,
): number {
  if (character.rules.hpType !== 'rolled') return plan.hitPoints.fixed;
  if (roll === null || roll === undefined) {
    throw new Error(
      t({
        key: 'problem.levelUp.hpRollRequired',
        values: { die: plan.hitDie, class: plan.className },
      }),
    );
  }
  if (!Number.isInteger(roll) || roll < 1 || roll > plan.hitDie) {
    throw new Error(t({ key: 'problem.levelUp.hpRollRange', values: { die: plan.hitDie } }));
  }
  return plan.hitPoints.rolled(roll);
}

function grantRows(
  plan: LevelUpPlan,
  character: Character,
  selection: LevelUpSelection,
  t: Translate,
): { picks: CharacterGrantPick[]; bonuses: CharacterAsiBonus[] } {
  const picks: CharacterGrantPick[] = [];
  const bonuses: CharacterAsiBonus[] = [];
  for (const slot of plan.grantSlots) {
    if (slot.kind === 'asi_or_feat') {
      const result = asiRows(character, plan, slot, selection.asi ?? null, t);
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
          t({
            key: 'problem.levelUp.grantRequired',
            values: {
              kind: grantKindLabel(slot.kind, t),
              class: slot.className,
              level: slot.level,
            },
          }),
        );
      }
      continue;
    }
    picks.push(grantPick(plan, slot, chosen.feat ?? null, chosen.item ?? null, t));
  }
  return { picks, bonuses };
}

/** The stored picks, with a changed one in the place of the one it replaces. */
function withChangedGrants(
  plan: LevelUpPlan,
  stored: readonly CharacterGrantPick[],
  changed: readonly CharacterGrantPick[],
  t: Translate,
): CharacterGrantPick[] {
  const taken = changed.map((pick) => {
    const slot = plan.changeableSlots.find((entry) => slotKey(entry) === slotKey(pick));
    if (slot === undefined) {
      throw new Error(
        t({ key: 'problem.levelUp.replaceNotLegal', values: { class: plan.className } }),
      );
    }
    return grantPick(plan, slot, pick.feat, pick.item, t);
  });
  const keys = new Set(taken.map(slotKey));
  return [...stored.filter((pick) => !keys.has(slotKey(pick))), ...taken];
}

function contentCanFill(
  plan: LevelUpPlan,
  slot: ExpectedGrantSlot,
  character: Character,
): boolean {
  if (slot.kind === 'weapon_mastery') return plan.options.weapons.length > 0;
  return (plan.featPools[slot.kind] ?? []).length > 0;
}

function asiRows(
  character: Character,
  plan: LevelUpPlan,
  slot: ExpectedGrantSlot,
  choice: AsiOrFeatChoice | null,
  t: Translate,
): { pick: CharacterGrantPick; bonuses: CharacterAsiBonus[] } {
  const where = t({
    key: 'problem.levelUp.where',
    values: { class: slot.className, level: slot.level },
  });
  if (choice === null) {
    throw new Error(t({ key: 'problem.levelUp.asiRequired', values: { where } }));
  }
  if (choice.kind === 'feat') {
    if (!plan.asi.featPool.some((feat) => feat.ref === choice.feat)) {
      throw new Error(
        t({ key: 'problem.levelUp.featNotLegal', values: { feat: choice.feat, where } }),
      );
    }
    return { pick: grantPick(plan, slot, choice.feat, null, t), bonuses: [] };
  }
  const bonuses = bonusRows(character, slot, choice.bonuses, t);
  return { pick: grantPick(plan, slot, null, null, t), bonuses };
}

/** 2024 Ability Score Improvement: +2 to one score, or +1 to two different
 *  scores. This is the shape `grantPlanProblems` already enforces at creation. */
function bonusRows(
  character: Character,
  slot: ExpectedGrantSlot,
  bonuses: readonly { ability: AbilityCode; bonus: number }[],
  t: Translate,
): CharacterAsiBonus[] {
  const where = t({
    key: 'problem.levelUp.where',
    values: { class: slot.className, level: slot.level },
  });
  const twoTo = bonuses.length === 1 && bonuses[0]?.bonus === 2;
  const oneToOne = bonuses.length === 2 && bonuses.every((entry) => entry.bonus === 1);
  if (!twoTo && !oneToOne) {
    throw new Error(t({ key: 'problem.levelUp.asiShape', values: { where } }));
  }
  const distinct = new Set(bonuses.map((entry) => entry.ability));
  if (distinct.size !== bonuses.length) {
    throw new Error(t({ key: 'problem.levelUp.asiDistinct', values: { where } }));
  }
  const overCap = bonuses.some(
    (entry) =>
      effectiveAbilityScore(character, entry.ability) + entry.bonus > ABILITY_SCORE_MAX,
  );
  if (overCap) {
    throw new Error(
      t({ key: 'problem.levelUp.asiCap', values: { max: ABILITY_SCORE_MAX, where } }),
    );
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
  t: Translate,
): CharacterGrantPick {
  if (slot.kind === 'weapon_mastery') {
    if (item !== null && !plan.options.weapons.some((weapon) => weapon.ref === item)) {
      throw new Error(
        t({
          key: 'problem.levelUp.masteryWeapon',
          values: { class: plan.className, item },
        }),
      );
    }
    return { class: slot.class, level: slot.level, kind: slot.kind, pickNo: slot.pickNo, feat: null, item };
  }
  if (feat !== null && !(plan.featPools[slot.kind] ?? []).some((entry) => entry.ref === feat)) {
    throw new Error(
      t({
        key: 'problem.levelUp.grantNotLegal',
        values: {
          feat,
          kind: grantKindLabel(slot.kind, t),
          class: slot.className,
          level: slot.level,
        },
      }),
    );
  }
  return { class: slot.class, level: slot.level, kind: slot.kind, pickNo: slot.pickNo, feat, item: null };
}

function cantripRows(
  plan: LevelUpPlan,
  character: Character,
  refs: readonly Ref[],
  replacedCount: number,
  t: Translate,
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
      throw new Error(
        t({
          key: 'problem.levelUp.cantripNotLegal',
          values: { ref, class: plan.className },
        }),
      );
    }
    rows.push({ spell: ref, class: plan.classRef });
  }
  if (rows.length > plan.cantrips.gained + replacedCount) {
    throw new Error(
      t({
        key: 'problem.levelUp.cantripLimit',
        values: {
          count: plan.cantrips.gained + replacedCount,
          class: plan.className,
          level: plan.toLevel,
        },
      }),
    );
  }
  return rows;
}

/** The prepared spells or cantrips given up. The rules allow one of each, and
 *  only the player's own, never one a feature granted. */
function replacedSpellRefs(
  plan: LevelUpPlan,
  character: Character,
  refs: readonly Ref[],
  t: Translate,
): Ref[] {
  const prepared = character.spells.filter((row) => row.prepared);
  return replacedRefs(plan, plan.replaceable, prepared, refs, t);
}

function replacedCantripRefs(
  plan: LevelUpPlan,
  character: Character,
  refs: readonly Ref[],
  t: Translate,
): Ref[] {
  return replacedRefs(plan, plan.cantripReplaceable, character.cantrips, refs, t);
}

function replacedRefs(
  plan: LevelUpPlan,
  allowed: boolean,
  rows: readonly CharacterCantrip[],
  refs: readonly Ref[],
  t: Translate,
): Ref[] {
  const given = [...new Set(refs)];
  if (given.length === 0) return [];
  const own = new Set(
    rows
      .filter((row) => row.class === plan.classRef && row.granted !== true)
      .map((row) => row.spell),
  );
  const illegal = given.find((ref) => !own.has(ref));
  if (!allowed || given.length > 1 || illegal !== undefined) {
    throw new Error(
      t({ key: 'problem.levelUp.replaceNotLegal', values: { class: plan.className } }),
    );
  }
  return given;
}

function withoutReplaced<Row extends CharacterCantrip>(
  stored: readonly Row[],
  replaced: readonly Ref[],
  classRef: Ref,
): Row[] {
  return stored.filter((row) => row.class !== classRef || !replaced.includes(row.spell));
}

function preparedRows(
  plan: LevelUpPlan,
  character: Character,
  refs: readonly Ref[],
  replacedCount: number,
  book: readonly Ref[],
  t: Translate,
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
      throw new Error(
        t({
          key: 'problem.levelUp.spellNotLegal',
          values: { ref, class: plan.className },
        }),
      );
    }
    if (plan.prepared.spellbook && !book.includes(ref)) {
      throw new Error(
        t({
          key: 'problem.levelUp.spellbook',
          values: { ref, class: plan.className },
        }),
      );
    }
    rows.push({ spell: ref, class: plan.classRef, prepared: true, inSpellbook: plan.prepared.spellbook });
  }
  if (rows.length > plan.prepared.gained + replacedCount) {
    throw new Error(
      t({
        key: 'problem.levelUp.preparedLimit',
        values: {
          count: plan.prepared.gained + replacedCount,
          class: plan.className,
          level: plan.toLevel,
        },
      }),
    );
  }
  return rows;
}

function resolvedFeatureChoices(
  plan: LevelUpPlan,
  subclass: SubclassChoice | null,
  picks: readonly CharacterFeatureChoice[],
): CharacterFeatureChoice[] {
  const features = visibleClassFeatures(plan.classChoice, subclass, plan.toLevel);
  const owned = featureRefs(features);
  const scopes = classScopes(plan.classChoice, subclass, plan.toLevel, picks);
  const inClass = picks.filter((pick) => owned.has(pick.feature));
  const outside = picks.filter((pick) => !owned.has(pick.feature));
  return [...outside, ...syncFeatureChoices(inClass, scopes).choices];
}

function validateNext(
  next: Character,
  plan: LevelUpPlan,
  subclass: SubclassChoice | null,
  t: Translate,
): void {
  const problems: string[] = [];
  problems.push(
    ...grantPlanProblems(
      buildGrantPlan(next.classes, plan.classChoices),
      next.grantPicks,
      next.asiBonuses,
      false,
      t,
      repeatableFeatRefs(plan.options.feats),
    ),
  );
  const spellPlan = buildSpellPlan(plan.classChoice, plan.toLevel, subclass ?? undefined);
  problems.push(...spellPlanProblems(spellPlan, next.spells, next.cantrips, plan.classRef, t));
  problems.push(
    ...spellContentProblems(
      spellPlan,
      next.spells,
      next.cantrips,
      plan.classRef,
      plan.options,
      t,
    ),
  );
  problems.push(
    ...multiclassRequirementProblems(
      next.classes,
      plan.classChoices,
      scoresOf(next),
      next.rules.obeyMulticlassRequirements,
      t,
    ),
  );
  if (problems.length > 0) throw new Error(problems.join('; '));
}
