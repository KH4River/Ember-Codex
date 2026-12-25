import type { MessageKey } from '../i18n/en';
import { abilityShortLabel } from '../i18n/vocabulary';
import {
  type Character,
  type ClassChoice,
  type ClassOptions,
  type FeatChoice,
  type FeatureDetail,
  type ItemDetail,
  type SubclassChoice,
} from '../models/Character';
import type { Ref } from '../models/ContentPack';
import { emptyClassOptions, type Translate } from './creationSources';
import { grantKindLabel, type ExpectedGrantSlot, type GrantSelection } from './grants';
import {
  levelUpGrants,
  levelUpHpBonusGain,
  levelUpSpells,
  planLevelUp,
  type AsiOrFeatChoice,
  type LevelUpPlan,
  type LevelUpSelection,
} from './levelUp';
import type { SpellSelection } from './spells';

/** What a level-up reads once: the stored character, every installed class and
 *  the pools for the classes the character already has. */
export interface LevelUpContext {
  character: Character;
  /** The species and lineage traits, for the hit points they add each level. */
  speciesFeatures: FeatureDetail[];
  feats: FeatChoice[];
  items: ItemDetail[];
  classes: ClassChoice[];
  options: Record<string, ClassOptions>;
}

export interface LevelUpChoices {
  classRef: Ref;
  subclassRef: Ref | null;
  hpRoll: number | null;
  /** Every pick of the character, the new ones included. */
  grants: GrantSelection;
  /** Every spell and cantrip of the character, the new ones included. */
  spells: SpellSelection;
}

export type LevelUpStepId = 'class' | 'hp' | 'subclass' | 'features' | 'grants' | 'spells';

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
  showSpells: boolean;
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
  const selection = levelUpSelection(context, plan, choices);
  const hpBonus = levelUpHpBonusGain(context.character, plan, selection);
  const hpGain = hitPointsShown(context.character, plan, choices.hpRoll, hpBonus);
  const chosen = chosenSubclass(plan, choices.subclassRef);
  const subclassMissing = plan.subclass?.required === true && choices.subclassRef === null;
  const openSlots = openSlotCount(plan, choices.grants);
  const spellExtra =
    (selection.cantrips?.length ?? 0) > plan.cantrips.gained ||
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
    grantOptions: { ...plan.options, feats: Object.values(plan.featPools).flat() },
    openSlotsText: openSlotsText(openSlots, t),
    showSpells: showsSpells(plan),
    keptSpells: keptSpells(context.character, plan, selection.replacedSpells ?? []),
    spellsHint: spellsHint(plan, t),
    spellExtra,
    reviewRows: reviewRows(plan, choices, selection.asi ?? null, hpGain, chosen, t),
    ready:
      plan.problems.length === 0 &&
      !subclassMissing &&
      hasHitPoints(context.character, plan, choices.hpRoll) &&
      (!plan.asi.required || selection.asi !== null) &&
      !spellExtra &&
      openSlots === 0,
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
  return {
    hpRoll: choices.hpRoll,
    subclass: choices.subclassRef,
    ...levelUpGrants(plan, choices.grants),
    ...levelUpSpells(context.character, plan.classRef, choices.spells),
  };
}

function levelUpPlan(
  context: LevelUpContext,
  choices: LevelUpChoices,
  t: Translate
): LevelUpPlan | null {
  const classChoice = context.classes.find((entry) => entry.ref === choices.classRef);
  if (classChoice === undefined) return null;
  const entry = context.character.classes.find((row) => row.class === choices.classRef);
  const ref = choices.subclassRef ?? entry?.subclass ?? null;
  return planLevelUp(
    context.character,
    classChoice,
    classChoice.subclasses.find((subclass) => subclass.ref === ref) ?? null,
    context.options[choices.classRef] ?? emptyClassOptions(),
    context.classes,
    t,
    context.options,
    {
      speciesFeatures: context.speciesFeatures,
      feats: context.feats,
      items: context.items,
    }
  );
}

function classLabels(context: LevelUpContext): { ref: Ref; label: string }[] {
  return context.character.classes.map((entry) => {
    const name = context.classes.find((choice) => choice.ref === entry.class)?.name ?? entry.class;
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

function chosenSubclass(plan: LevelUpPlan, picked: Ref | null): SubclassChoice | null {
  const ref = picked ?? plan.chosenSubclass?.ref ?? null;
  return plan.classChoice.subclasses.find((entry) => entry.ref === ref) ?? null;
}

function grantClass(plan: LevelUpPlan): ClassChoice | null {
  if (plan.grantSlots.length === 0) return null;
  return {
    ...plan.classChoice,
    grantSlots: plan.classChoice.grantSlots.filter((slot) => slot.level === plan.toLevel),
  };
}

function pickFor(grants: GrantSelection, slot: ExpectedGrantSlot) {
  return grants.grantPicks.find(
    (pick) =>
      pick.class === slot.class &&
      pick.level === slot.level &&
      pick.kind === slot.kind &&
      pick.pickNo === slot.pickNo
  );
}

/** Picks still open that the content could fill. The increase is asked for on
 *  its own, because it needs no content. */
function openSlotCount(plan: LevelUpPlan, grants: GrantSelection): number {
  return plan.grantSlots.filter((slot) => {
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

/** Stored cantrips stay. Stored prepared spells stay too, except that a class
 *  which may replace one is free to give one up until it has. */
function keptSpells(character: Character, plan: LevelUpPlan, replaced: readonly Ref[]): Ref[] {
  const classRef = plan.classRef;
  const cantrips = character.cantrips.filter((row) => row.class === classRef);
  const prepared = character.spells.filter((row) => row.class === classRef && row.prepared);
  const spent = replaced.length > 0 || !plan.replaceable;
  const locked = prepared.filter((row) => row.granted === true || spent);
  return [...cantrips, ...locked].map((row) => row.spell);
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
  for (const slot of plan.grantSlots) {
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
