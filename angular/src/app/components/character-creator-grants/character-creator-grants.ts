import { Component, computed, inject, input, output, signal } from '@angular/core';

import {
  ABILITY_CODES,
  type CharacterAsiBonus,
  type CharacterGrantPick,
  type ClassChoice,
  type ClassOptions,
  type FeatChoice,
} from '@/models/Character';
import type { AbilityCode } from '@/models/ContentPack';
import { LocaleService } from '@/locale/locale.service';
import { abilityShortLabel } from '@/locale/vocabulary';
import {
  buildGrantPlan,
  featCategoriesFor,
  featureFeatRefs,
  grantKindLabel,
  type ExpectedGrantSlot,
  type GrantSelection,
} from '@/characters/grants';

interface GrantRow {
  key: string;
  slot: ExpectedGrantSlot;
  pick: CharacterGrantPick | null;
  bonuses: CharacterAsiBonus[];
}

type AsiMode = 'plus-two' | 'two-ones';

const ASI_CHOICE = '__asi';

/** The rules text a small "?" opens for the chosen feat. */
interface InfoEntry {
  name: string;
  text: string;
}

/** The grant kinds whose pick is a feat, so the explainer has rules text. A
 *  weapon mastery pick has a weapon, not a feat. */
const FEAT_KINDS = new Set(['asi_or_feat', 'epic_boon', 'fighting_style']);

/** The picks one class level opens: a fighting style, weapon masteries, an
 *  ability score increase or general feat, and an epic boon. The pool is the
 *  class's own options, so no content is named here. */
@Component({
  selector: 'app-character-creator-grants',
  templateUrl: './character-creator-grants.html',
  styleUrl: './character-creator-grants.scss',
})
export class CharacterCreatorGrants {
  protected readonly locale = inject(LocaleService);

  classChoice = input.required<ClassChoice>();
  level = input.required<number>();
  options = input<ClassOptions>({ feats: [], spells: [], weapons: [] });
  picks = input.required<CharacterGrantPick[]>();
  asiBonuses = input.required<CharacterAsiBonus[]>();
  grantsChanged = output<GrantSelection>();

  readonly abilityCodes = ABILITY_CODES;

  /** One explanation is open at a time. The trigger is a small "?" beside the
   *  picker, so the rules text never pushes the choice itself away. */
  readonly infoKey = signal<string | null>(null);

  readonly slots = computed(() =>
    buildGrantPlan(
      [{ class: this.classChoice().ref, level: this.level() }],
      [this.classChoice()],
    ),
  );

  readonly rows = computed<GrantRow[]>(() =>
    this.slots().map((slot) => ({
      key: slotKey(slot),
      slot,
      pick: this.pickFor(slot),
      bonuses: bonusesFor(slot, this.asiBonuses()),
    })),
  );

  kindLabel(kind: string): string {
    return grantKindLabel(kind, (message) => this.locale.t(message));
  }

  abilityShort(code: AbilityCode): string {
    return abilityShortLabel(code, code, (message) => this.locale.t(message));
  }

  abilityLabel(index: number): string {
    if (index === 0) {
      return this.locale.t({ key: 'creation.grants.firstAbility' });
    }
    return this.locale.t({ key: 'creation.grants.secondAbility' });
  }

  /** The feat that carries the name of a feature this class gains at this
   *  level, if the pack ships one. Selecting it runs the ASI branch rather
   *  than storing a second, inert feat pick; when the pack ships none, the
   *  picker offers the app's own ASI option instead. */
  private readonly featureFeats = computed<ReadonlySet<string>>(() =>
    featureFeatRefs(
      this.classChoice().features,
      this.level(),
      this.options().feats,
    ),
  );

  /** The pack's own ASI feat, when it has one. */
  asiFeatRef(): string | null {
    return [...this.featureFeats()][0] ?? null;
  }

  /** The feats this slot's category offers. Weapon mastery has no feat pool,
   *  and the pack's own ASI feat is dropped: the app's ASI branch is the one
   *  way to take the improvement, so the list cannot offer it twice. */
  kindFeats(kind: string): FeatChoice[] {
    const categories = featCategoriesFor(kind);
    if (categories.length === 0) return [];
    return this.options().feats.filter(
      (feat) =>
        categories.includes(feat.category) && !this.featureFeats().has(feat.ref),
    );
  }

  /** A pick with no feat is the ASI branch; a pick naming the feature's own
   *  feat is too, so an old character that stored it still gets the shapes. */
  isAsiBranch(row: GrantRow): boolean {
    if (row.pick === null) return false;
    if (row.pick.feat === null) return true;
    return this.featureFeats().has(row.pick.feat);
  }

  asiChoice(row: GrantRow): string {
    if (row.pick === null) return '';
    if (row.pick.feat !== null && !this.featureFeats().has(row.pick.feat)) {
      return row.pick.feat;
    }
    return ASI_CHOICE;
  }

  /** The rules text of what this row currently holds, or null when nothing is
   *  chosen. The ASI branch falls back to the app's own wording when the pack
   *  ships no ASI feat. */
  infoFor(row: GrantRow): InfoEntry | null {
    if (row.pick === null) return null;
    if (!FEAT_KINDS.has(row.slot.kind)) return null;
    if (row.pick.feat !== null) return this.featInfo(row.pick.feat);
    const asiRef = this.asiFeatRef();
    if (asiRef !== null) return this.featInfo(asiRef);
    return {
      name: this.locale.t({ key: 'creation.grants.asi' }),
      text: this.locale.t({ key: 'creation.grants.asiText' }),
    };
  }

  private featInfo(ref: string): InfoEntry | null {
    const feat = this.options().feats.find((entry) => entry.ref === ref);
    if (feat === undefined) return null;
    return {
      name: feat.name,
      text:
        feat.description ??
        this.locale.t({ key: 'creation.grants.noDescription' }),
    };
  }

  toggleInfo(row: GrantRow): void {
    const open = this.infoKey() === row.key;
    this.infoKey.set(open ? null : row.key);
  }

  isInfoOpen(row: GrantRow): boolean {
    return this.infoKey() === row.key;
  }

  closeInfo(): void {
    this.infoKey.set(null);
  }

  isPlusTwo(row: GrantRow): boolean {
    return row.bonuses.some((entry) => entry.bonus === 2);
  }

  /** The other select in a +1/+1 pair cannot take the same ability. */
  otherBonusHas(row: GrantRow, index: number, ability: AbilityCode): boolean {
    return row.bonuses.some(
      (entry, at) => at !== index && entry.ability === ability,
    );
  }

  chooseFeat(slot: ExpectedGrantSlot, ref: string): void {
    if (ref === '') {
      this.emit(slot, null, []);
      return;
    }
    this.emit(slot, this.pickOf(slot, ref, null), []);
  }

  chooseWeapon(slot: ExpectedGrantSlot, ref: string): void {
    if (ref === '') {
      this.emit(slot, null, []);
      return;
    }
    this.emit(slot, this.pickOf(slot, null, ref), []);
  }

  chooseAsiChoice(slot: ExpectedGrantSlot, choice: string): void {
    if (choice === '') {
      this.emit(slot, null, []);
      return;
    }
    if (choice === ASI_CHOICE || this.featureFeats().has(choice)) {
      this.emit(slot, this.pickOf(slot, null, null), []);
      return;
    }
    this.emit(slot, this.pickOf(slot, choice, null), []);
  }

  /** +2 to one score or +1 to two. Switching keeps the first ability. */
  chooseAsiMode(slot: ExpectedGrantSlot, mode: AsiMode): void {
    const current = bonusesFor(slot, this.asiBonuses());
    const first = current[0]?.ability ?? 'STR';
    if (mode === 'plus-two') {
      this.emit(slot, this.pickOf(slot, null, null), [
        { ...bonusSlot(slot), ability: first, bonus: 2 },
      ]);
      return;
    }
    const second = ABILITY_CODES.find((code) => code !== first) ?? 'DEX';
    this.emit(slot, this.pickOf(slot, null, null), [
      { ...bonusSlot(slot), ability: first, bonus: 1 },
      { ...bonusSlot(slot), ability: second, bonus: 1 },
    ]);
  }

  setAsiAbility(slot: ExpectedGrantSlot, index: number, value: string): void {
    const ability = abilityCode(value);
    if (ability === null) return;
    const current = bonusesFor(slot, this.asiBonuses());
    const next = current.map((entry, at) =>
      at === index ? { ...entry, ability } : entry,
    );
    this.emit(slot, this.pickOf(slot, null, null), next);
  }

  private pickFor(slot: ExpectedGrantSlot): CharacterGrantPick | null {
    const pick = this.picks().find((entry) => sameSlot(entry, slot));
    return pick ?? null;
  }

  private pickOf(
    slot: ExpectedGrantSlot,
    feat: string | null,
    item: string | null,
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

  private emit(
    slot: ExpectedGrantSlot,
    pick: CharacterGrantPick | null,
    bonuses: CharacterAsiBonus[],
  ): void {
    const picks = this.picks().filter((entry) => !sameSlot(entry, slot));
    if (pick !== null) picks.push(pick);
    const others = this.asiBonuses().filter(
      (entry) => !sameBonusSlot(entry, slot),
    );
    this.grantsChanged.emit({
      grantPicks: sortPicks(picks),
      asiBonuses: sortBonuses([...others, ...bonuses]),
    });
  }
}

function slotKey(slot: {
  class: string;
  level: number;
  kind: string;
  pickNo: number;
}): string {
  return `${slot.class}|${slot.level}|${slot.kind}|${slot.pickNo}`;
}

function bonusSlotKey(slot: {
  class: string;
  level: number;
  pickNo: number;
}): string {
  return `${slot.class}|${slot.level}|${slot.pickNo}`;
}

function sameSlot(
  pick: { class: string; level: number; kind: string; pickNo: number },
  slot: { class: string; level: number; kind: string; pickNo: number },
): boolean {
  return slotKey(pick) === slotKey(slot);
}

function sameBonusSlot(
  bonus: { class: string; level: number; pickNo: number },
  slot: { class: string; level: number; pickNo: number },
): boolean {
  return bonusSlotKey(bonus) === bonusSlotKey(slot);
}

function bonusesFor(
  slot: { class: string; level: number; pickNo: number },
  bonuses: readonly CharacterAsiBonus[],
): CharacterAsiBonus[] {
  return bonuses.filter((entry) => sameBonusSlot(entry, slot));
}

function bonusSlot(slot: {
  class: string;
  level: number;
  pickNo: number;
}): Pick<CharacterAsiBonus, 'class' | 'level' | 'pickNo'> {
  return { class: slot.class, level: slot.level, pickNo: slot.pickNo };
}

function abilityCode(value: string): AbilityCode | null {
  if ((ABILITY_CODES as readonly string[]).includes(value)) {
    return value as AbilityCode;
  }
  return null;
}

function sortPicks(picks: readonly CharacterGrantPick[]): CharacterGrantPick[] {
  return [...picks].sort((left, right) =>
    slotKey(left).localeCompare(slotKey(right)),
  );
}

function sortBonuses(
  bonuses: readonly CharacterAsiBonus[],
): CharacterAsiBonus[] {
  return [...bonuses].sort((left, right) => {
    const slot = bonusSlotKey(left).localeCompare(bonusSlotKey(right));
    if (slot !== 0) return slot;
    return (
      ABILITY_CODES.indexOf(left.ability) - ABILITY_CODES.indexOf(right.ability)
    );
  });
}
