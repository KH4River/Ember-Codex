import type { MessageKey } from '../i18n/en';
import { abilityShortLabel } from '../i18n/vocabulary';
import {
  type Character,
  type ClassChoice,
  type CharacterFeatureChoice,
  type CharacterGrantPick,
  type ClassOptions,
  type FeatureChoiceDetail,
  type FeatureDetail,
  type SubclassChoice,
} from '../models/Character';
import type { Ref } from '../models/ContentPack';
import { changeableChoices, newPicks } from './changeableChoices';
import {
  groupTitle,
  featureChoiceGroups,
  pickNames,
  type ChoiceInputs,
} from './creationFeatureChoices';
import {
  backgroundFeatureChoices,
  bookSpellsFor,
  classFeatureChoices,
  featFeatureChoices,
  speciesFeatureChoices,
  speciesTraits,
} from './creationPools';
import {
  emptyClassOptions,
  featureScopes,
  type CreationSources,
  type Translate,
} from './creationSources';
import { projectChoices } from './creationSync';
import { expectedCount, syncFeatureChoices } from './featureChoices';
import { grantKindLabel, slotKey, type ExpectedGrantSlot, type GrantSelection } from './grants';
import {
  applyLevelUp,
  levelUpGrants,
  levelUpHpBonusGain,
  levelUpSpells,
  planLevelUp,
  type AsiOrFeatChoice,
  type LevelUpPlan,
  type LevelUpSelection,
} from './levelUp';
import { lockedSpells, withPickedGrants, type SpellSelection } from './spells';

/** What a level-up reads: the stored character and the installed content, with
 *  the spell lists of the classes its choices name. */
export interface LevelUpContext {
  character: Character;
  sources: CreationSources;
}

export interface LevelUpChoices {
  classRef: Ref;
  subclassRef: Ref | null;
  hpRoll: number | null;
  /** Every pick of the character, the new ones included. */
  grants: GrantSelection;
  /** Every spell and cantrip of the character, the new ones included. */
  spells: SpellSelection;
  /** Every feature pick of the character, the new ones included. */
  featureChoices: CharacterFeatureChoice[];
}

export type LevelUpStepId =
  | 'class'
  | 'hp'
  | 'subclass'
  | 'features'
  | 'grants'
  | 'choices'
  | 'spells';

export interface LevelUpStep {
  id: LevelUpStepId;
  label: MessageKey;
}

export interface LevelUpRow {
  label: string;
  value: string;
  /** Where the answer behind this line is changed. */
  step: LevelUpStepId;
}

export interface LevelUpView {
  plan: LevelUpPlan;
  classes: { ref: Ref; label: string }[];
  classLine: string;
  hpGain: number;
  hpHint: string;
  chosenSubclass: SubclassChoice | null;
  subclassMissing: boolean;
  featureNames: string[];
  /** The class with this level's slots only, so older picks cannot be edited. */
  grantClass: ClassChoice | null;
  grantOptions: ClassOptions;
  openSlotsText: string | null;
  /** The feature picks this level opens or lets the player replace. */
  choiceSections: ChoiceInputs[];
  /** The picks among them the level needs before it can be written. */
  openPicks: number;
  openPicksText: string | null;
  showSpells: boolean;
  /** The character's spells, with those the feature picks give. */
  spells: SpellSelection;
  bookSpells: Ref[];
  /** Stored cantrips and prepared spells, which a level cannot take away. */
  keptSpells: Ref[];
  spellsHint: string | null;
  spellExtra: boolean;
  reviewRows: LevelUpRow[];
  /** Grant picks and the increase this level still asks for. */
  openChoices: number;
  ready: boolean;
}

/** Null when the content for the class is not installed. */
export function levelUpView(
  context: LevelUpContext,
  choices: LevelUpChoices,
  t: Translate
): LevelUpView | null {
  const plan = levelUpPlan(context, choices, t);
  if (plan === null) return null;
  const draft = levelUpDraft(context, choices);
  const selection = levelUpSelection(context, plan, choices);
  const hpBonus = levelUpHpBonusGain(context.character, plan, selection);
  const hpGain = hitPointsShown(context.character, plan, choices.hpRoll, hpBonus);
  const chosen = chosenSubclass(plan, choices.subclassRef, context.character);
  const subclassMissing = plan.subclass?.required === true && choices.subclassRef === null;
  const openSlots = openSlotCount(context.character, plan, choices.grants);
  const choiceSections = levelUpChoiceSections(context, choices.classRef, draft);
  const openPicks = openPickTotal(context, choiceSections, t);
  const spellExtra =
    (selection.cantrips?.length ?? 0) >
      plan.cantrips.gained + (selection.replacedCantrips?.length ?? 0) ||
    (selection.replacedCantrips?.length ?? 0) > (plan.cantripReplaceable ? 1 : 0) ||
    (selection.preparedSpells?.length ?? 0) >
      plan.prepared.gained + (selection.replacedSpells?.length ?? 0) ||
    (selection.replacedSpells?.length ?? 0) > (plan.replaceable ? 1 : 0);
  const openChoices = openSlots + openIncreaseCount(plan, selection.asi ?? null);
  return {
    plan,
    openChoices,
    classes: classLabels(context),
    classLine: `${plan.className} ${plan.fromLevel} → ${plan.toLevel}`,
    hpGain,
    hpHint: hitPointHint(context.character, plan, hpGain, hpBonus, t),
    chosenSubclass: chosen,
    subclassMissing,
    featureNames: plan.newFeatures.map((feature) => feature.name),
    grantClass: grantClass(plan),
    grantOptions: { ...plan.options, feats: offeredFeats(context.character, plan) },
    openSlotsText: openSlotsText(openSlots, t),
    choiceSections,
    openPicks,
    openPicksText: openPicksText(openPicks, t),
    showSpells: showsSpells(plan),
    spells: { spells: draft.spells, cantrips: draft.cantrips },
    bookSpells: levelBook(context, choices.classRef, draft),
    keptSpells: keptSpells(context.character, plan, selection),
    spellsHint: spellsHint(plan, t),
    spellExtra,
    reviewRows: [
      ...reviewRows(plan, choices, selection.asi ?? null, hpGain, chosen, t),
      ...choiceRows(context.character, choiceSections, t),
    ],
    ready:
      plan.problems.length === 0 &&
      !subclassMissing &&
      hasHitPoints(context.character, plan, choices.hpRoll) &&
      (!plan.asi.required || selection.asi !== null) &&
      !spellExtra &&
      openSlots === 0 &&
      openPicks === 0,
  };
}

/** The sections this level opens, in the order they are answered. */
export function levelUpSteps(view: LevelUpView): LevelUpStep[] {
  const all: (LevelUpStep & { shown: boolean })[] = [
    { id: 'class', label: 'levelUp.classSection', shown: true },
    { id: 'hp', label: 'levelUp.hp', shown: true },
    { id: 'subclass', label: 'levelUp.subclass', shown: !!view.plan.subclass },
    { id: 'features', label: 'levelUp.newFeatures', shown: view.featureNames.length > 0 },
    { id: 'grants', label: 'creation.grants.title', shown: !!view.grantClass },
    {
      id: 'choices',
      label: 'creation.featureChoices.title',
      shown: view.choiceSections.length > 0,
    },
    { id: 'spells', label: 'sheet.spells', shown: view.showSpells },
  ];
  return all.filter((step) => step.shown).map(({ id, label }) => ({ id, label }));
}

/** Null while the review is on screen; the class step if the picked one went away. */
export function shownSection(
  steps: readonly LevelUpStep[],
  picked: LevelUpStepId | null,
  reviewing: boolean
): LevelUpStepId | null {
  if (reviewing) return null;
  return steps.find((step) => step.id === picked)?.id ?? 'class';
}

/** Null at the last step. */
export function nextSection(
  steps: readonly LevelUpStep[],
  section: LevelUpStepId | null
): LevelUpStepId | null {
  if (section === null) return null;
  const index = steps.findIndex((step) => step.id === section);
  return steps[index + 1]?.id ?? null;
}

/** The steps as a stack of groups under the class choice. A subclass the level
 *  requires comes first. */
export function levelUpSections(view: LevelUpView): LevelUpStep[] {
  const sections = levelUpSteps(view).filter((step) => step.id !== 'class');
  if (view.plan.subclass?.required !== true) return sections;
  return [
    ...sections.filter((step) => step.id === 'subclass'),
    ...sections.filter((step) => step.id !== 'subclass'),
  ];
}

/** The group to show open: the picked one, or a required subclass before
 *  anything was picked. */
export function openDropdown(
  view: LevelUpView,
  picked: LevelUpStepId | null
): LevelUpStepId | null {
  if (picked !== null) return picked;
  if (view.plan.subclass?.required === true) return 'subclass';
  return null;
}

export function levelUpSelection(
  context: LevelUpContext,
  plan: LevelUpPlan,
  choices: LevelUpChoices
): LevelUpSelection {
  const draft = levelUpDraft(context, choices);
  return {
    hpRoll: choices.hpRoll,
    subclass: choices.subclassRef,
    ...levelUpGrants(plan, choices.grants),
    changedGrants: changedGrants(context.character, plan, choices.grants),
    ...levelUpSpells(context.character, plan.classRef, draft),
    featureChoices: draft.featureChoices,
  };
}

/** The character with the level's answers so far, and what the picks give. */
export function levelUpDraft(context: LevelUpContext, choices: LevelUpChoices): Character {
  const { character, sources } = context;
  const next: Character = {
    ...character,
    ...choices.grants,
    ...choices.spells,
    classes: character.classes.map((entry) => {
      if (entry.class !== choices.classRef) return entry;
      const subclass = choices.subclassRef ?? entry.subclass;
      return { ...entry, level: entry.level + 1, subclass };
    }),
  };
  // A pick made here goes with the feat or option that opened it.
  const kept = choices.featureChoices.filter((pick) => character.featureChoices.includes(pick));
  const made = choices.featureChoices.filter((pick) => !character.featureChoices.includes(pick));
  const withPicks = { ...next, featureChoices: choices.featureChoices };
  const open = syncFeatureChoices(made, featureScopes(sources, withPicks)).choices;
  const draft = projectChoices(
    { ...next, featureChoices: [...kept, ...open] },
    character.featureChoices,
    sources
  );
  return withoutLostBookSpells(context, choices.classRef, draft);
}

/** A spell prepared from a new book pick goes when that pick does. */
function withoutLostBookSpells(context: LevelUpContext, classRef: Ref, draft: Character): Character {
  const book = levelBook(context, classRef, draft);
  const stored = context.character.spells;
  const isLost = (row: Character['spells'][number]): boolean =>
    row.class === classRef &&
    row.inSpellbook &&
    !book.includes(row.spell) &&
    !stored.some((entry) => entry.class === row.class && entry.spell === row.spell);
  return { ...draft, spells: draft.spells.filter((row) => !isLost(row)) };
}

function levelBook(context: LevelUpContext, classRef: Ref, draft: Character): Ref[] {
  const entry = draft.classes.find((row) => row.class === classRef);
  if (entry === undefined) return [];
  return bookSpellsFor(context.sources, draft, entry);
}

/** The character the level leaves, with everything its new picks give. */
export function leveledCharacter(
  context: LevelUpContext,
  plan: LevelUpPlan,
  choices: LevelUpChoices,
  t: Translate
): Character {
  const selection = levelUpSelection(context, plan, choices);
  const next = applyLevelUp(context.character, plan, selection, t);
  return projectChoices(next, context.character.featureChoices, context.sources);
}

/** The class's own choices, then those of the feats, species and background. */
function levelUpChoiceSections(
  context: LevelUpContext,
  classRef: Ref,
  draft: Character
): ChoiceInputs[] {
  const { character, sources } = context;
  const sections = draft.classes
    .filter((entry) => entry.class === classRef)
    .map((entry) => classFeatureChoices(sources, draft, entry));
  const feats = featFeatureChoices(sources, draft);
  sections.push(
    { ...feats, features: feats.features.filter((feat) => !isStyleOfOther(draft, classRef, feat)) },
    speciesFeatureChoices(sources, draft),
    backgroundFeatureChoices(sources, draft)
  );
  return sections
    .map((inputs) => changeableChoices(inputs, character, 'level_up'))
    .filter((inputs) => inputs.features.length > 0);
}

/** A Fighting Style changes with the levels of the class that gave it. */
function isStyleOfOther(draft: Character, classRef: Ref, feat: FeatureDetail): boolean {
  return draft.grantPicks.some(
    (pick) => pick.kind === 'fighting_style' && pick.feat === feat.ref && pick.class !== classRef
  );
}

/** The picks this level opened and the content can answer. One the character
 *  already owed before the level is offered but does not hold it back. */
function openPickTotal(
  context: LevelUpContext,
  sections: readonly ChoiceInputs[],
  t: Translate
): number {
  let total = 0;
  for (const inputs of sections) {
    for (const { feature, groups } of featureChoiceGroups(inputs, t)) {
      for (const group of groups) {
        const missing = group.expected - group.picked.length;
        const offered = group.rows.filter((row) => row.ref !== '' && !row.disabled && !row.checked);
        const owed = missing - owedBefore(context, feature.ref, group.key);
        total += Math.max(0, Math.min(owed, offered.length));
      }
    }
  }
  return total;
}

function owedBefore(context: LevelUpContext, feature: Ref, key: string): number {
  const { character, sources } = context;
  const scope = featureScopes(sources, character).find((entry) => entry.feature.ref === feature);
  const choice = scope?.feature.choices?.find((entry) => entry.key === key);
  if (scope === undefined || choice === undefined) return 0;
  const made = character.featureChoices.filter(
    (pick) => pick.feature === feature && pick.choiceKey === key
  );
  return Math.max(
    0,
    expectedCount(choice, scope.level, scope.proficiencyBonus) - made.length
  );
}

function openPicksText(count: number, t: Translate): string | null {
  if (count === 0) return null;
  return t({ key: 'levelUp.openPicks', values: { count } });
}

function choiceRows(
  character: Character,
  sections: readonly ChoiceInputs[],
  t: Translate
): LevelUpRow[] {
  return sections.flatMap((inputs) => {
    const made = newPicks(character, inputs.choices);
    return inputs.features.flatMap((feature) =>
      (feature.choices ?? []).flatMap((choice) => choiceRow(inputs, feature.ref, choice, made, t))
    );
  });
}

function choiceRow(
  inputs: ChoiceInputs,
  feature: Ref,
  choice: FeatureChoiceDetail,
  made: readonly CharacterFeatureChoice[],
  t: Translate
): LevelUpRow[] {
  const names = pickNames(inputs, feature, choice, made, t);
  if (names.length === 0) return [];
  return [{ label: groupTitle(inputs, choice, t), value: names.join(', '), step: 'choices' }];
}

function levelUpPlan(
  context: LevelUpContext,
  choices: LevelUpChoices,
  t: Translate
): LevelUpPlan | null {
  const { classes, classOptions, content, speciesDetail } = context.sources;
  const classChoice = classes.find((entry) => entry.ref === choices.classRef);
  if (classChoice === undefined) return null;
  const entry = context.character.classes.find((row) => row.class === choices.classRef);
  const ref = choices.subclassRef ?? entry?.subclass ?? null;
  return planLevelUp(
    context.character,
    classChoice,
    classChoice.subclasses.find((subclass) => subclass.ref === ref) ?? null,
    classOptions[choices.classRef] ?? emptyClassOptions(),
    classes,
    t,
    classOptions,
    {
      speciesFeatures: speciesTraits(speciesDetail, context.character.variant),
      feats: content.feats ?? [],
      items: content.items,
    }
  );
}

function classLabels(context: LevelUpContext): { ref: Ref; label: string }[] {
  return context.character.classes.map((entry) => {
    const name = context.sources.classes.find((choice) => choice.ref === entry.class)?.name ?? entry.class;
    return { ref: entry.class, label: `${name} ${entry.level}` };
  });
}

function legalRoll(plan: LevelUpPlan, roll: number | null): roll is number {
  return roll !== null && Number.isInteger(roll) && roll >= 1 && roll <= plan.hitDie;
}

function hasHitPoints(character: Character, plan: LevelUpPlan, roll: number | null): boolean {
  if (character.rules.hpType !== 'rolled') return true;
  return legalRoll(plan, roll);
}

/** The level's hit points and what its features add, or 0 until a rolled die is
 *  legal. */
function hitPointsShown(
  character: Character,
  plan: LevelUpPlan,
  roll: number | null,
  bonus: number,
): number {
  const gain = hitPointGain(character, plan, roll);
  if (gain === 0) return 0;
  return gain + bonus;
}

function hitPointGain(character: Character, plan: LevelUpPlan, roll: number | null): number {
  if (character.rules.hpType !== 'rolled') return plan.hitPoints.fixed;
  if (!legalRoll(plan, roll)) return 0;
  return plan.hitPoints.rolled(roll);
}

function hitPointHint(
  character: Character,
  plan: LevelUpPlan,
  gain: number,
  bonus: number,
  t: Translate,
): string {
  if (character.rules.hpType === 'rolled' && bonus > 0) {
    return t({ key: 'levelUp.hpRolledBonusHint', values: { gain, bonus } });
  }
  if (character.rules.hpType === 'rolled') {
    return t({ key: 'levelUp.hpRolledHint', values: { gain } });
  }
  if (bonus > 0) {
    return t({
      key: 'levelUp.hpFixedBonusHint',
      values: { hitDie: plan.hitDie, gain, bonus },
    });
  }
  return t({ key: 'levelUp.hpFixedHint', values: { hitDie: plan.hitDie, gain } });
}

function chosenSubclass(
  plan: LevelUpPlan,
  picked: Ref | null,
  character: Character
): SubclassChoice | null {
  const ref = picked ?? plan.chosenSubclass?.ref ?? null;
  const subclass = plan.classChoice.subclasses.find((entry) => entry.ref === ref);
  if (subclass === undefined) return null;
  return withPickedGrants(subclass, character.featureChoices);
}

function grantClass(plan: LevelUpPlan): ClassChoice | null {
  const slots = [...plan.grantSlots, ...plan.changeableSlots];
  if (slots.length === 0) return null;
  return {
    ...plan.classChoice,
    grantSlots: plan.classChoice.grantSlots.filter((slot) =>
      slots.some((entry) => entry.level === slot.level && entry.kind === slot.kind)
    ),
  };
}

function pickFor(grants: GrantSelection, slot: ExpectedGrantSlot) {
  return grants.grantPicks.find((pick) => slotKey(pick) === slotKey(slot));
}

/** The picks of earlier levels that name something else now. */
function changedGrants(
  character: Character,
  plan: LevelUpPlan,
  grants: GrantSelection
): CharacterGrantPick[] {
  return plan.changeableSlots.flatMap((slot) => {
    const pick = pickFor(grants, slot);
    const stored = pickFor(character, slot);
    if (pick === undefined || pick.feat === null || pick.feat === stored?.feat) return [];
    return [pick];
  });
}

/** The feats the slots offer, and the ones the changeable slots hold now. */
function offeredFeats(character: Character, plan: LevelUpPlan): ClassOptions['feats'] {
  const held = plan.changeableSlots.map((slot) => pickFor(character, slot)?.feat);
  return [
    ...Object.values(plan.featPools).flat(),
    ...plan.options.feats.filter((feat) => held.includes(feat.ref)),
  ];
}

/** Picks still open that the content could fill. The increase is asked for on
 *  its own, because it needs no content. */
function openSlotCount(character: Character, plan: LevelUpPlan, grants: GrantSelection): number {
  const emptied = plan.changeableSlots.filter(
    (slot) => pickFor(character, slot) !== undefined && pickFor(grants, slot) === undefined
  );
  return emptied.length + plan.grantSlots.filter((slot) => {
    if (slot.kind === 'asi_or_feat') return false;
    const pick = pickFor(grants, slot);
    if (pick !== undefined && (pick.feat !== null || pick.item !== null)) return false;
    if (slot.kind === 'weapon_mastery') return plan.options.weapons.length > 0;
    return (plan.featPools[slot.kind] ?? []).length > 0;
  }).length;
}

function openIncreaseCount(plan: LevelUpPlan, asi: AsiOrFeatChoice | null): number {
  if (plan.asi.required && asi === null) return 1;
  return 0;
}

function openSlotsText(count: number, t: Translate): string | null {
  if (count === 0) return null;
  return t({ key: 'levelUp.openSlots', values: { count } });
}

function showsSpells(plan: LevelUpPlan): boolean {
  return plan.cantrips.to > 0 || plan.maxSpellLevel > 0 || plan.options.spells.length > 0;
}

/** Stored spells stay, except that a class which may replace one is free to
 *  give one up until it has. */
function keptSpells(character: Character, plan: LevelUpPlan, selection: LevelUpSelection): Ref[] {
  return lockedSpells(
    character,
    plan.classRef,
    { cantrips: oneIf(plan.cantripReplaceable), prepared: oneIf(plan.replaceable) },
    {
      cantrips: selection.replacedCantrips ?? [],
      prepared: selection.replacedSpells ?? [],
    }
  );
}

function oneIf(allowed: boolean): 'one' | 'none' {
  if (allowed) return 'one';
  return 'none';
}

function spellsHint(plan: LevelUpPlan, t: Translate): string | null {
  const parts: string[] = [];
  if (plan.cantrips.gained > 0 || plan.prepared.gained > 0) {
    parts.push(
      t({
        key: 'levelUp.spellsNew',
        values: { cantrips: plan.cantrips.gained, spells: plan.prepared.gained },
      }),
    );
  }
  if (plan.replaceable) parts.push(t({ key: 'levelUp.spellsReplace' }));
  if (plan.cantripReplaceable) parts.push(t({ key: 'levelUp.cantripReplace' }));
  if (parts.length === 0) return null;
  return parts.join(' ');
}

function reviewRows(
  plan: LevelUpPlan,
  choices: LevelUpChoices,
  asi: AsiOrFeatChoice | null,
  hpGain: number,
  chosen: SubclassChoice | null,
  t: Translate
): LevelUpRow[] {
  const rows: LevelUpRow[] = [
    {
      label: t({ key: 'levelUp.class' }),
      value: `${plan.className} ${plan.fromLevel} → ${plan.toLevel}`,
      step: 'class',
    },
    { label: t({ key: 'levelUp.hp' }), value: `+${hpGain}`, step: 'hp' },
  ];
  if (choices.subclassRef !== null) {
    rows.push({
      label: t({ key: 'levelUp.subclass' }),
      value: chosen?.name ?? choices.subclassRef,
      step: 'subclass',
    });
  }
  for (const slot of [...plan.grantSlots, ...plan.changeableSlots]) {
    rows.push({
      label: grantKindLabel(slot.kind, t),
      value: pickText(plan, choices.grants, slot, asi, t) ?? t({ key: 'levelUp.slotOpen' }),
      step: 'grants',
    });
  }
  return rows;
}

function pickText(
  plan: LevelUpPlan,
  grants: GrantSelection,
  slot: ExpectedGrantSlot,
  asi: AsiOrFeatChoice | null,
  t: Translate
): string | null {
  if (slot.kind === 'asi_or_feat') return asiText(plan, asi, t);
  const pick = pickFor(grants, slot);
  const item = pick?.item ?? null;
  if (item !== null) {
    return plan.options.weapons.find((weapon) => weapon.ref === item)?.name ?? item;
  }
  const feat = pick?.feat ?? null;
  if (feat === null) return null;
  return featName(plan, feat);
}

function asiText(plan: LevelUpPlan, asi: AsiOrFeatChoice | null, t: Translate): string | null {
  if (asi === null) return null;
  if (asi.kind === 'feat') return featName(plan, asi.feat);
  return asi.bonuses
    .map((bonus) => `${abilityShortLabel(bonus.ability, bonus.ability, t)} +${bonus.bonus}`)
    .join(', ');
}

function featName(plan: LevelUpPlan, ref: Ref): string {
  const feats = Object.values(plan.featPools).flat();
  return feats.find((feat) => feat.ref === ref)?.name ?? ref;
}
