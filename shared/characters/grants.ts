import { EN } from '../i18n/en';
import type { MessageKey } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { AbilityCode, FeatCategory, Ref } from '../models/ContentPack';
import type {
  CharacterAsiBonus,
  CharacterGrantPick,
  ClassChoice,
  ClassOptions,
  FeatChoice,
  GrantKind,
} from '../models/Character';

type Translate = (message: MessageRef) => string;

const defaultTranslate: Translate = (message) => translate(EN, message);

const KIND_KEYS: Record<GrantKind, MessageKey> = {
  asi_or_feat: 'grant.asiOrFeat',
  epic_boon: 'grant.epicBoon',
  fighting_style: 'grant.fightingStyle',
  weapon_mastery: 'grant.weaponMastery',
};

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



/** What kind of feat each grant kind offers. An Ability Score Improvement
 *  takes a General or an Origin feat; a Fighting Style or an Epic Boon takes
 *  only its own category. Weapon mastery picks a weapon, so it has no feat
 *  pool. */
const FEAT_CATEGORIES_BY_KIND = {
  asi_or_feat: ['general', 'origin'],
  epic_boon: ['epic_boon'],
  fighting_style: ['fighting_style'],
} as const satisfies Record<string, readonly FeatCategory[]>;

export function grantKindLabel(
  kind: string,
  t: Translate = defaultTranslate,
): string {
  if (kind in KIND_KEYS) return t({ key: KIND_KEYS[kind as GrantKind] });
  return kind.replace(/_/g, ' ');
}

export function featCategoriesFor(kind: string): readonly FeatCategory[] {
  if (kind in FEAT_CATEGORIES_BY_KIND) {
    return FEAT_CATEGORIES_BY_KIND[kind as keyof typeof FEAT_CATEGORIES_BY_KIND];
  }
  return [];
}

/** A feat whose name is also a feature the class has by this level is that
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
      .filter((feature) => feature.level !== null && feature.level <= level)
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

export function slotKey(slot: {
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

function slotName(slot: ExpectedGrantSlot, t: Translate): string {
  return t({
    key: 'problem.grant.slot',
    values: { class: slot.className, level: slot.level },
  });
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
  t: Translate = defaultTranslate,
  repeatable: ReadonlySet<Ref> = new Set(),
): string[] {
  const problems: string[] = [];
  const expected = new Map(plan.map((slot) => [slotKey(slot), slot]));
  const matched = new Set<string>();

  for (const pick of picks) {
    const slot = expected.get(slotKey(pick));
    if (slot === undefined) {
      problems.push(
        t({
          key: 'problem.grant.noSlot',
          values: { kind: grantKindLabel(pick.kind, t), level: pick.level },
        }),
      );
      continue;
    }
    matched.add(slotKey(pick));
    problems.push(...branchProblems(slot, pick, asiBonuses, t));
  }

  if (requireComplete) problems.push(...missingSlots(plan, matched, t));
  const once = picks.filter((pick) => pick.feat === null || !repeatable.has(pick.feat));
  problems.push(...duplicateFeats(once, expected, t));
  return problems;
}

function branchProblems(
  slot: ExpectedGrantSlot,
  pick: CharacterGrantPick,
  asiBonuses: readonly CharacterAsiBonus[],
  t: Translate,
): string[] {
  if (slot.kind === 'asi_or_feat') {
    return asiBranchProblems(slot, pick, bonusesFor(slot, asiBonuses), t);
  }
  if (slot.kind === 'weapon_mastery') {
    if (pick.item === null) {
      return [t({ key: 'problem.grant.weaponMastery', values: { slot: slotName(slot, t) } })];
    }
    return [];
  }
  if (pick.feat === null) {
    return [
      t({
        key: 'problem.grant.chooseFeat',
        values: { kind: grantKindLabel(slot.kind, t), slot: slotName(slot, t) },
      }),
    ];
  }
  return [];
}

function asiBranchProblems(
  slot: ExpectedGrantSlot,
  pick: CharacterGrantPick,
  bonuses: readonly CharacterAsiBonus[],
  t: Translate,
): string[] {
  if (pick.feat !== null && bonuses.length > 0) {
    return [t({ key: 'problem.grant.oneBranch', values: { slot: slotName(slot, t) } })];
  }
  if (pick.feat !== null) return [];
  if (bonuses.length === 0) {
    return [
      t({ key: 'problem.grant.chooseAsiAt', values: { slot: slotName(slot, t) } }),
    ];
  }

  const problems: string[] = [];
  const total = bonuses.reduce((sum, entry) => sum + entry.bonus, 0);
  if (total !== 2) {
    problems.push(t({ key: 'problem.grant.totalTwo', values: { slot: slotName(slot, t) } }));
  }
  const distinct = new Set(bonuses.map((entry) => entry.ability));
  if (distinct.size !== bonuses.length) {
    problems.push(t({ key: 'problem.grant.distinct', values: { slot: slotName(slot, t) } }));
  }
  return problems;
}

/** One message per group of missing picks, because three identical weapon
 *  mastery lines say less than one line naming the count. */
function missingSlots(
  plan: readonly ExpectedGrantSlot[],
  matched: ReadonlySet<string>,
  t: Translate,
): string[] {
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
    problems.push(missingSlotMessage(slot, count, t));
  }
  return problems;
}

function missingSlotMessage(
  slot: ExpectedGrantSlot,
  count: number,
  t: Translate,
): string {
  if (slot.kind === 'asi_or_feat' && count === 1) {
    return t({ key: 'problem.grant.chooseAsiAt', values: { slot: slotName(slot, t) } });
  }
  const word = t({
    key: count === 1 ? 'problem.grant.pickOne' : 'problem.grant.pickMany',
  });
  return t({
    key: 'problem.grant.chooseMany',
    values: {
      count,
      kind: grantKindLabel(slot.kind, t),
      word,
      slot: slotName(slot, t),
    },
  });
}

function duplicateFeats(
  picks: readonly CharacterGrantPick[],
  expected: ReadonlyMap<string, ExpectedGrantSlot>,
  t: Translate,
): string[] {
  const problems: string[] = [];
  const seen = new Map<Ref, string>();
  for (const pick of picks) {
    if (pick.feat === null) continue;
    const slot = expected.get(slotKey(pick));
    const where =
      slot === undefined
        ? t({ key: 'problem.grant.classLevel', values: { level: pick.level } })
        : slotName(slot, t);
    const first = seen.get(pick.feat);
    if (first !== undefined) {
      problems.push(
        t({ key: 'problem.grant.duplicateFeat', values: { feat: pick.feat, first } }),
      );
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
  t: Translate = defaultTranslate,
): string[] {
  const problems: string[] = [];
  for (const pick of picks) {
    const classOptions = options.get(pick.class);
    if (classOptions === undefined) continue;
    if (pick.feat !== null) {
      problems.push(...featProblems(pick, classOptions, scores, t));
    }
    if (pick.kind === 'weapon_mastery' && pick.item !== null) {
      const eligible = classOptions.weapons.some((weapon) => weapon.ref === pick.item);
      if (!eligible) {
        problems.push(
          t({
            key: 'problem.grant.masteryWeapon',
            values: { class: pick.class, item: pick.item },
          }),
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
  t: Translate,
): string[] {
  const featRef = pick.feat;
  if (featRef === null) return [];
  const problems: string[] = [];
  const feat = options.feats.find((entry) => entry.ref === featRef);
  if (feat === undefined) {
    problems.push(t({ key: 'problem.grant.installFeat', values: { feat: featRef } }));
    return problems;
  }

  if (scoresMeetFeat(feat, scores)) return problems;
  for (const prereq of feat.prerequisites) {
    const score = scores[prereq.ability] ?? 10;
    if (score < prereq.minScore) {
      problems.push(
        t({
          key: 'problem.grant.raiseAbility',
          values: {
            ability: prereq.ability,
            min: prereq.minScore,
            feat: feat.ref,
            score,
          },
        }),
      );
    }
  }
  return problems;
}

/** Whether the scores meet the feat's ability prerequisites: each of them, or
 *  one of them where the feat reads "Strength or Dexterity 13+". */
export function scoresMeetFeat(
  feat: FeatChoice,
  scores: Readonly<Partial<Record<AbilityCode, number>>>,
): boolean {
  if (feat.prerequisites.length === 0) return true;
  const met = feat.prerequisites.map(
    (prereq) => (scores[prereq.ability] ?? 10) >= prereq.minScore,
  );
  if (feat.prerequisiteMode === 'any') return met.includes(true);
  return !met.includes(false);
}
