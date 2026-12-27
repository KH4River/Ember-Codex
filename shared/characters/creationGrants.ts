import {
  ABILITY_CODES,
  type CharacterAsiBonus,
  type CharacterGrantPick,
  type ClassChoice,
  type ClassOptions,
  type FeatChoice,
  type SubclassChoice,
} from '../models/Character';
import type { AbilityCode } from '../models/ContentPack';
import {
  classFeaturesKept,
  featNeedsMet,
  featureRefsReached,
  visibleClassFeatures,
} from './creationReplacement';
import type { Translate } from './creationSources';
import { plainProse } from './prose';
import {
  buildGrantPlan,
  featCategoriesFor,
  featureFeatRefs,
  grantKindLabel,
  type ExpectedGrantSlot,
  type GrantSelection,
} from './grants';

/** The value of the app's own "increase your scores" option. */
export const ASI_CHOICE = '__asi';

export type AsiMode = 'plus-two' | 'two-ones';

export interface GrantInputs {
  classChoice: ClassChoice;
  /** The chosen subclass, whose features may replace class ones. */
  subclass?: SubclassChoice | null;
  level: number;
  options: ClassOptions;
  picks: readonly CharacterGrantPick[];
  asiBonuses: readonly CharacterAsiBonus[];
  /** The slots, by key, whose pick cannot change here. */
  locked?: readonly string[];
}

/** The rules text a small "?" opens for the chosen feat. */
export interface GrantInfo {
  name: string;
  text: string;
}

export interface GrantRow {
  key: string;
  slot: ExpectedGrantSlot;
  pick: CharacterGrantPick | null;
  bonuses: CharacterAsiBonus[];
  kindLabel: string;
  feats: FeatChoice[];
  /** Empty, the increase, or a feat ref. */
  asiChoice: string;
  isAsi: boolean;
  isPlusTwo: boolean;
  info: GrantInfo | null;
  locked: boolean;
}

/** The grant kinds whose pick is a feat, so the explainer has rules text. */
const FEAT_KINDS = new Set(['asi_or_feat', 'epic_boon', 'fighting_style']);

export function grantSlotsFor(classChoice: ClassChoice, level: number): ExpectedGrantSlot[] {
  return buildGrantPlan([{ class: classChoice.ref, level }], [classChoice]);
}

export function grantRows(inputs: GrantInputs, t: Translate): GrantRow[] {
  return grantSlotsFor(inputs.classChoice, inputs.level).map((slot) => {
    const pick = inputs.picks.find((entry) => slotKey(entry) === slotKey(slot)) ?? null;
    const bonuses = bonusesFor(slot, inputs.asiBonuses);
    return {
      key: slotKey(slot),
      slot,
      pick,
      bonuses,
      kindLabel: grantKindLabel(slot.kind, t),
      feats: kindFeats(inputs, slot.kind),
      asiChoice: asiChoiceOf(inputs, pick),
      isAsi: asiChoiceOf(inputs, pick) === ASI_CHOICE,
      isPlusTwo: bonuses.some((entry) => entry.bonus === 2),
      info: infoFor(inputs, slot, pick, t),
      locked: (inputs.locked ?? []).includes(slotKey(slot)),
    };
  });
}

/** Slots with nothing picked, and increases with no score chosen. */
export function openGrantCount(rows: readonly GrantRow[]): number {
  return rows.filter((row) => row.pick === null || (row.isAsi && row.bonuses.length === 0)).length;
}

/** The pack's own feat carrying the name of a feature the class gains at this
 *  level. Choosing it runs the increase rather than storing an inert feat. */
export function asiFeatRef(inputs: GrantInputs): string | null {
  return [...featureFeats(inputs)][0] ?? null;
}

/** The feats a slot's category offers. The pack's own increase feat is left
 *  out: the app's increase option is the one way to take it. */
export function kindFeats(inputs: GrantInputs, kind: string): FeatChoice[] {
  const categories = featCategoriesFor(kind);
  if (categories.length === 0) return [];
  const own = featureFeats(inputs);
  const held = featureRefsReached(visibleClassFeatures(inputs.classChoice, inputs.subclass ?? null, inputs.level), inputs.level);
  return inputs.options.feats.filter(
    (feat) =>
      categories.includes(feat.category) && !own.has(feat.ref) && featNeedsMet(feat, held),
  );
}

/** Names the two selects of a +1/+1 pair. */
export function asiAbilityLabel(index: number, t: Translate): string {
  if (index === 0) return t({ key: 'creation.grants.firstAbility' });
  return t({ key: 'creation.grants.secondAbility' });
}

/** The other select in a +1/+1 pair cannot take the same ability. */
export function takenByOtherBonus(row: GrantRow, index: number, ability: AbilityCode): boolean {
  return row.bonuses.some((entry, at) => at !== index && entry.ability === ability);
}

export function pickFeat(
  inputs: GrantInputs,
  slot: ExpectedGrantSlot,
  ref: string
): GrantSelection {
  if (ref === '') return selectionWith(inputs, slot, null, []);
  return selectionWith(inputs, slot, pickOf(slot, ref, null), []);
}

export function pickWeapon(
  inputs: GrantInputs,
  slot: ExpectedGrantSlot,
  ref: string
): GrantSelection {
  if (ref === '') return selectionWith(inputs, slot, null, []);
  return selectionWith(inputs, slot, pickOf(slot, null, ref), []);
}

export function pickAsiChoice(
  inputs: GrantInputs,
  slot: ExpectedGrantSlot,
  choice: string
): GrantSelection {
  if (choice === '') return selectionWith(inputs, slot, null, []);
  if (choice === ASI_CHOICE || featureFeats(inputs).has(choice)) {
    return selectionWith(inputs, slot, pickOf(slot, null, null), []);
  }
  return selectionWith(inputs, slot, pickOf(slot, choice, null), []);
}

/** +2 to one score or +1 to two. Switching keeps the first ability. */
export function pickAsiMode(
  inputs: GrantInputs,
  slot: ExpectedGrantSlot,
  mode: AsiMode
): GrantSelection {
  const first = bonusesFor(slot, inputs.asiBonuses)[0]?.ability ?? 'STR';
  const pick = pickOf(slot, null, null);
  if (mode === 'plus-two') {
    return selectionWith(inputs, slot, pick, [{ ...bonusSlot(slot), ability: first, bonus: 2 }]);
  }
  const second = ABILITY_CODES.find((code) => code !== first) ?? 'DEX';
  return selectionWith(inputs, slot, pick, [
    { ...bonusSlot(slot), ability: first, bonus: 1 },
    { ...bonusSlot(slot), ability: second, bonus: 1 },
  ]);
}

export function pickAsiAbility(
  inputs: GrantInputs,
  slot: ExpectedGrantSlot,
  index: number,
  value: string
): GrantSelection | null {
  const ability = ABILITY_CODES.find((code) => code === value);
  if (ability === undefined) return null;
  const next = bonusesFor(slot, inputs.asiBonuses).map((entry, at) => {
    if (at !== index) return entry;
    return { ...entry, ability };
  });
  return selectionWith(inputs, slot, pickOf(slot, null, null), next);
}

function featureFeats(inputs: GrantInputs): ReadonlySet<string> {
  return featureFeatRefs(
    classFeaturesKept(inputs.classChoice, inputs.subclass ?? null, inputs.level),
    inputs.level,
    inputs.options.feats,
  );
}

/** A pick with no feat is the increase; so is one naming the feature's own
 *  feat, which an old character may have stored. */
function asiChoiceOf(inputs: GrantInputs, pick: CharacterGrantPick | null): string {
  if (pick === null) return '';
  if (pick.feat !== null && !featureFeats(inputs).has(pick.feat)) return pick.feat;
  return ASI_CHOICE;
}

function infoFor(
  inputs: GrantInputs,
  slot: ExpectedGrantSlot,
  pick: CharacterGrantPick | null,
  t: Translate
): GrantInfo | null {
  if (pick === null || !FEAT_KINDS.has(slot.kind)) return null;
  if (pick.feat !== null) return featInfo(inputs, pick.feat, t);
  const own = asiFeatRef(inputs);
  if (own !== null) return featInfo(inputs, own, t);
  return {
    name: t({ key: 'creation.grants.asi' }),
    text: t({ key: 'creation.grants.asiText' }),
  };
}

function featInfo(inputs: GrantInputs, ref: string, t: Translate): GrantInfo | null {
  const feat = inputs.options.feats.find((entry) => entry.ref === ref);
  if (feat === undefined) return null;
  return {
    name: feat.name,
    text: plainProse(feat.description ?? t({ key: 'creation.grants.noDescription' })),
  };
}

function pickOf(
  slot: ExpectedGrantSlot,
  feat: string | null,
  item: string | null
): CharacterGrantPick {
  return {
    class: slot.class,
    level: slot.level,
    kind: slot.kind,
    pickNo: slot.pickNo,
    feat,
    item,
  };
}

function selectionWith(
  inputs: GrantInputs,
  slot: ExpectedGrantSlot,
  pick: CharacterGrantPick | null,
  bonuses: readonly CharacterAsiBonus[]
): GrantSelection {
  const picks = inputs.picks.filter((entry) => slotKey(entry) !== slotKey(slot));
  if (pick !== null) picks.push(pick);
  const others = inputs.asiBonuses.filter((entry) => bonusSlotKey(entry) !== bonusSlotKey(slot));
  return {
    grantPicks: picks.sort((left, right) => slotKey(left).localeCompare(slotKey(right))),
    asiBonuses: sortBonuses([...others, ...bonuses]),
  };
}

function sortBonuses(bonuses: CharacterAsiBonus[]): CharacterAsiBonus[] {
  return bonuses.sort((left, right) => {
    const slot = bonusSlotKey(left).localeCompare(bonusSlotKey(right));
    if (slot !== 0) return slot;
    return ABILITY_CODES.indexOf(left.ability) - ABILITY_CODES.indexOf(right.ability);
  });
}

function slotKey(slot: { class: string; level: number; kind: string; pickNo: number }): string {
  return `${slot.class}|${slot.level}|${slot.kind}|${slot.pickNo}`;
}

function bonusSlotKey(slot: { class: string; level: number; pickNo: number }): string {
  return `${slot.class}|${slot.level}|${slot.pickNo}`;
}

function bonusesFor(
  slot: { class: string; level: number; pickNo: number },
  bonuses: readonly CharacterAsiBonus[]
): CharacterAsiBonus[] {
  return bonuses.filter((entry) => bonusSlotKey(entry) === bonusSlotKey(slot));
}

function bonusSlot(slot: ExpectedGrantSlot): Pick<CharacterAsiBonus, 'class' | 'level' | 'pickNo'> {
  return { class: slot.class, level: slot.level, pickNo: slot.pickNo };
}
