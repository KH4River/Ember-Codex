import type { AbilityCode, FeatCategory, Ref } from '../models/ContentPack';
import type {
  CharacterAsiBonus,
  CharacterGrantPick,
  ClassChoice,
  ClassOptions,
  GrantKind,
} from '../models/Character';

/** The picks a class and level expect, and the problems with what is stored.
 *  Picks are incremental: a slot row opens `opens` picks at its class level,
 *  and the allowance at a higher level is every row reached. */

export interface ExpectedGrantSlot {
  class: Ref;
  className: string;
  level: number;
  kind: GrantKind;
  pickNo: number;
}

export interface GrantSelection {
  grantPicks: CharacterGrantPick[];
  asiBonuses: CharacterAsiBonus[];
}

const KIND_LABEL: Record<GrantKind, string> = {
  asi_or_feat: 'ability score improvement or feat',
  epic_boon: 'epic boon',
  fighting_style: 'fighting style',
  weapon_mastery: 'weapon mastery',
};

/** What kind of feat each grant kind offers. Weapon mastery picks a weapon, so
 *  it has no feat category. */
const FEAT_CATEGORY_BY_KIND = {
  asi_or_feat: 'general',
  epic_boon: 'epic_boon',
  fighting_style: 'fighting_style',
} as const satisfies Record<string, FeatCategory>;

export function grantKindLabel(kind: string): string {
  if (kind in KIND_LABEL) return KIND_LABEL[kind as GrantKind];
  return kind.replace(/_/g, ' ');
}

export function featCategoryFor(kind: string): FeatCategory | null {
  if (kind in FEAT_CATEGORY_BY_KIND) {
    return FEAT_CATEGORY_BY_KIND[kind as keyof typeof FEAT_CATEGORY_BY_KIND];
  }
  return null;
}

/** A feat whose name is also a feature the class gains at this level is that
 *  feature's own feat, not an alternative to it. The 2024 Ability Score
 *  Improvement is both a class feature and a general feat; the pickers route
 *  the feat to the ability-bonus branch instead of storing it as a plain feat.
 *  The pack supplies both names, so no content is named here. */
export function featureFeatRefs(
  features: readonly { name: string; level: number | null }[],
  level: number,
  feats: readonly { ref: Ref; name: string }[],
): ReadonlySet<Ref> {
  const names = new Set(
    features
      .filter((feature) => feature.level === level)
      .map((feature) => feature.name.toLowerCase()),
  );
  return new Set(
    feats
      .filter((feat) => names.has(feat.name.toLowerCase()))
      .map((feat) => feat.ref),
  );
}

/** One slot per pick the class has opened by this level. */
export function buildGrantPlan(
  classes: readonly { class: Ref; level: number }[],
  choices: readonly ClassChoice[],
): ExpectedGrantSlot[] {
  const plan: ExpectedGrantSlot[] = [];
  for (const entry of classes) {
    const choice = choices.find((candidate) => candidate.ref === entry.class);
    if (choice === undefined) continue;
    for (const rule of choice.grantSlots) {
      if (rule.level > entry.level) continue;
      for (let pickNo = 1; pickNo <= rule.opens; pickNo += 1) {
        plan.push({
          class: entry.class,
          className: choice.name,
          level: rule.level,
          kind: rule.kind,
          pickNo,
        });
      }
    }
  }
  return plan;
}

function slotKey(slot: {
  class: Ref;
  level: number;
  kind: string;
  pickNo: number;
}): string {
  return `${slot.class}|${slot.level}|${slot.kind}|${slot.pickNo}`;
}

function bonusSlotKey(slot: {
  class: Ref;
  level: number;
  pickNo: number;
}): string {
  return `${slot.class}|${slot.level}|${slot.pickNo}`;
}

function bonusesFor(
  slot: { class: Ref; level: number; pickNo: number },
  bonuses: readonly CharacterAsiBonus[],
): CharacterAsiBonus[] {
  return bonuses.filter((entry) => bonusSlotKey(entry) === bonusSlotKey(slot));
}

function slotName(slot: ExpectedGrantSlot): string {
  return `${slot.className} level ${slot.level}`;
}

/** Problems with the stored picks, as actions that read after "must". The
 *  class content checks (feat score gate, mastery weapon) need the database and
 *  live in `grantContentProblems`. A draft has missing picks by definition, so
 *  only the save-ready check asks for completeness. */
export function grantPlanProblems(
  plan: readonly ExpectedGrantSlot[],
  picks: readonly CharacterGrantPick[],
  asiBonuses: readonly CharacterAsiBonus[],
  requireComplete = true,
): string[] {
  const problems: string[] = [];
  const expected = new Map(plan.map((slot) => [slotKey(slot), slot]));
  const matched = new Set<string>();

  for (const pick of picks) {
    const slot = expected.get(slotKey(pick));
    if (slot === undefined) {
      problems.push(
        `replace the ${grantKindLabel(pick.kind)} pick at class level ${pick.level}, which no slot opens`,
      );
      continue;
    }
    matched.add(slotKey(pick));
    problems.push(...branchProblems(slot, pick, asiBonuses));
  }

  if (requireComplete) problems.push(...missingSlots(plan, matched));
  problems.push(...duplicateFeats(picks, expected));
  return problems;
}

function branchProblems(
  slot: ExpectedGrantSlot,
  pick: CharacterGrantPick,
  asiBonuses: readonly CharacterAsiBonus[],
): string[] {
  if (slot.kind === 'asi_or_feat') {
    return asiBranchProblems(slot, pick, bonusesFor(slot, asiBonuses));
  }
  if (slot.kind === 'weapon_mastery') {
    if (pick.item === null) return [`choose a weapon for the weapon mastery at ${slotName(slot)}`];
    return [];
  }
  if (pick.feat === null) {
    return [`choose a feat for the ${grantKindLabel(slot.kind)} at ${slotName(slot)}`];
  }
  return [];
}

function asiBranchProblems(
  slot: ExpectedGrantSlot,
  pick: CharacterGrantPick,
  bonuses: readonly CharacterAsiBonus[],
): string[] {
  if (pick.feat !== null && bonuses.length > 0) {
    return [`choose only one of a feat and ability bonuses at ${slotName(slot)}`];
  }
  if (pick.feat !== null) return [];
  if (bonuses.length === 0) {
    return [`choose an ability score improvement or a feat at ${slotName(slot)}`];
  }

  const problems: string[] = [];
  const total = bonuses.reduce((sum, entry) => sum + entry.bonus, 0);
  if (total !== 2) {
    problems.push(`make the ability bonuses total 2 at ${slotName(slot)}`);
  }
  const distinct = new Set(bonuses.map((entry) => entry.ability));
  if (distinct.size !== bonuses.length) {
    problems.push(`use a different ability for each bonus at ${slotName(slot)}`);
  }
  return problems;
}

/** One message per group of missing picks, because three identical weapon
 *  mastery lines say less than one line naming the count. */
function missingSlots(plan: readonly ExpectedGrantSlot[], matched: ReadonlySet<string>): string[] {
  const missing = new Map<string, { slot: ExpectedGrantSlot; count: number }>();
  for (const slot of plan) {
    if (matched.has(slotKey(slot))) continue;
    const groupKey = `${slot.class}|${slot.level}|${slot.kind}`;
    const group = missing.get(groupKey);
    if (group === undefined) {
      missing.set(groupKey, { slot, count: 1 });
      continue;
    }
    group.count += 1;
  }

  const problems: string[] = [];
  for (const { slot, count } of missing.values()) {
    problems.push(missingSlotMessage(slot, count));
  }
  return problems;
}

function missingSlotMessage(slot: ExpectedGrantSlot, count: number): string {
  if (slot.kind === 'asi_or_feat' && count === 1) {
    return `choose an ability score improvement or a feat at ${slotName(slot)}`;
  }
  const picks = count === 1 ? 'pick' : 'picks';
  return `choose ${count} ${grantKindLabel(slot.kind)} ${picks} at ${slotName(slot)}`;
}

function duplicateFeats(
  picks: readonly CharacterGrantPick[],
  expected: ReadonlyMap<string, ExpectedGrantSlot>,
): string[] {
  const problems: string[] = [];
  const seen = new Map<Ref, string>();
  for (const pick of picks) {
    if (pick.feat === null) continue;
    const slot = expected.get(slotKey(pick));
    const where = slot === undefined ? `class level ${pick.level}` : slotName(slot);
    const first = seen.get(pick.feat);
    if (first !== undefined) {
      problems.push(`take feat "${pick.feat}" only once (also at ${first})`);
      continue;
    }
    seen.set(pick.feat, where);
  }
  return problems;
}

/** Drops picks the new class or level no longer opens, and the ability bonuses
 *  that belonged to a dropped pick. Legal choices survive. */
export function syncGrants(
  plan: readonly ExpectedGrantSlot[],
  picks: readonly CharacterGrantPick[],
  asiBonuses: readonly CharacterAsiBonus[],
): GrantSelection {
  const expected = new Set(plan.map((slot) => slotKey(slot)));
  const keptPicks = picks.filter((pick) => expected.has(slotKey(pick)));
  const asiSlots = new Set(
    keptPicks
      .filter((pick) => pick.kind === 'asi_or_feat' && pick.feat === null)
      .map((pick) => bonusSlotKey(pick)),
  );
  return {
    grantPicks: keptPicks,
    asiBonuses: asiBonuses.filter((bonus) => asiSlots.has(bonusSlotKey(bonus))),
  };
}

/** Problems that need the class's content: the feat's ability gate and the
 *  weapons its mastery categories allow. The picker filters feats by category;
 *  an imported file's category is checked by the slot rule the class opens. */
export function grantContentProblems(
  picks: readonly CharacterGrantPick[],
  options: ReadonlyMap<Ref, ClassOptions>,
  scores: Readonly<Record<AbilityCode, number>>,
): string[] {
  const problems: string[] = [];
  for (const pick of picks) {
    const classOptions = options.get(pick.class);
    if (classOptions === undefined) continue;
    if (pick.feat !== null) {
      problems.push(...featProblems(pick, classOptions, scores));
    }
    if (pick.kind === 'weapon_mastery' && pick.item !== null) {
      const eligible = classOptions.weapons.some((weapon) => weapon.ref === pick.item);
      if (!eligible) {
        problems.push(
          `choose a mastery weapon for class "${pick.class}" instead of "${pick.item}"`,
        );
      }
    }
  }
  return problems;
}

function featProblems(
  pick: CharacterGrantPick,
  options: ClassOptions,
  scores: Readonly<Record<AbilityCode, number>>,
): string[] {
  const problems: string[] = [];
  const feat = options.feats.find((entry) => entry.ref === pick.feat);
  if (feat === undefined) {
    problems.push(`install feat "${pick.feat}" or choose another`);
    return problems;
  }

  for (const prereq of feat.prerequisites) {
    const score = scores[prereq.ability] ?? 10;
    if (score < prereq.minScore) {
      problems.push(
        `raise ${prereq.ability} to ${prereq.minScore} for feat "${feat.ref}", or choose another (currently ${score})`,
      );
    }
  }
  return problems;
}
