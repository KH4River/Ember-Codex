import { Component, computed, input, output } from '@angular/core';

import {
  ABILITY_CODES,
  type CharacterAsiBonus,
  type CharacterGrantPick,
  type ClassChoice,
  type ClassOptions,
  type FeatChoice,
} from '@/models/Character';
import type { AbilityCode } from '@/models/ContentPack';
import {
  buildGrantPlan,
  featCategoryFor,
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

/** The picks one class level opens: a fighting style, weapon masteries, an
 *  ability score increase or general feat, and an epic boon. The pool is the
 *  class's own options, so no content is named here. */
@Component({
  selector: 'app-character-creator-grants',
  templateUrl: './character-creator-grants.html',
  styleUrl: './character-creator-grants.scss',
})
export class CharacterCreatorGrants {
  classChoice = input.required<ClassChoice>();
  level = input.required<number>();
  options = input<ClassOptions>({ feats: [], spells: [], weapons: [] });
  picks = input.required<CharacterGrantPick[]>();
  asiBonuses = input.required<CharacterAsiBonus[]>();
  grantsChanged = output<GrantSelection>();

  readonly abilityCodes = ABILITY_CODES;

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
    return grantKindLabel(kind);
  }

  /** The feats this slot's category offers. Weapon mastery has no feat pool. */
  kindFeats(kind: string): FeatChoice[] {
    const category = featCategoryFor(kind);
    if (category === null) return [];
    return this.options().feats.filter((feat) => feat.category === category);
  }

  asiChoice(row: GrantRow): string {
    if (row.pick === null) return '';
    if (row.pick.feat !== null) return row.pick.feat;
    return ASI_CHOICE;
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
    if (choice === ASI_CHOICE) {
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
