import { Component, computed, inject, input, output, signal } from '@angular/core';

import {
  ASI_CHOICE,
  asiAbilityLabel,
  asiFeatRef,
  grantRows,
  grantSlotsFor,
  kindFeats,
  pickAsiAbility,
  pickAsiChoice,
  pickAsiMode,
  pickFeat,
  pickWeapon,
  takenByOtherBonus,
  type AsiMode,
  type GrantInputs,
  type GrantRow,
} from '@/characters/creationGrants';
import type { ExpectedGrantSlot, GrantSelection } from '@/characters/grants';
import { abilityShortLabel } from '@/i18n/vocabulary';
import { LocaleService } from '@/locale/locale.service';
import {
  ABILITY_CODES,
  type CharacterAsiBonus,
  type CharacterGrantPick,
  type ClassChoice,
  type ClassOptions,
  type FeatChoice,
  type SubclassChoice,
} from '@/models/Character';
import type { AbilityCode } from '@/models/ContentPack';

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
  subclass = input<SubclassChoice | null | undefined>(null);
  level = input.required<number>();
  options = input<ClassOptions>({ feats: [], spells: [], weapons: [] });
  picks = input.required<readonly CharacterGrantPick[]>();
  asiBonuses = input.required<readonly CharacterAsiBonus[]>();
  /** Off where the section around the picks already has its own heading. */
  heading = input(true);
  /** The slots, by key, whose pick cannot change here. */
  locked = input<readonly string[]>([]);
  grantsChanged = output<GrantSelection>();

  readonly abilityCodes = ABILITY_CODES;
  readonly asiOption = ASI_CHOICE;

  /** One explanation is open at a time. The trigger is a small "?" beside the
   *  picker, so the rules text never pushes the choice itself away. */
  readonly infoKey = signal<string | null>(null);

  private readonly inputs = computed<GrantInputs>(() => ({
    classChoice: this.classChoice(),
    subclass: this.subclass(),
    level: this.level(),
    options: this.options(),
    picks: this.picks(),
    asiBonuses: this.asiBonuses(),
    locked: this.locked(),
  }));

  readonly slots = computed(() => grantSlotsFor(this.classChoice(), this.level()));

  readonly rows = computed(() => grantRows(this.inputs(), (message) => this.locale.t(message)));

  abilityShort(code: AbilityCode): string {
    return abilityShortLabel(code, code, (message) => this.locale.t(message));
  }

  abilityLabel(index: number): string {
    return asiAbilityLabel(index, (message) => this.locale.t(message));
  }

  asiFeatRef(): string | null {
    return asiFeatRef(this.inputs());
  }

  kindFeats(kind: string): FeatChoice[] {
    return kindFeats(this.inputs(), kind);
  }

  isAsiBranch(row: GrantRow): boolean {
    return row.isAsi;
  }

  asiChoice(row: GrantRow): string {
    return row.asiChoice;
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

  otherBonusHas(row: GrantRow, index: number, ability: AbilityCode): boolean {
    return takenByOtherBonus(row, index, ability);
  }

  chooseFeat(slot: ExpectedGrantSlot, ref: string): void {
    this.grantsChanged.emit(pickFeat(this.inputs(), slot, ref));
  }

  chooseWeapon(slot: ExpectedGrantSlot, ref: string): void {
    this.grantsChanged.emit(pickWeapon(this.inputs(), slot, ref));
  }

  chooseAsiChoice(slot: ExpectedGrantSlot, choice: string): void {
    this.grantsChanged.emit(pickAsiChoice(this.inputs(), slot, choice));
  }

  chooseAsiMode(slot: ExpectedGrantSlot, mode: AsiMode): void {
    this.grantsChanged.emit(pickAsiMode(this.inputs(), slot, mode));
  }

  setAsiAbility(slot: ExpectedGrantSlot, index: number, value: string): void {
    const selection = pickAsiAbility(this.inputs(), slot, index, value);
    if (selection !== null) this.grantsChanged.emit(selection);
  }
}
