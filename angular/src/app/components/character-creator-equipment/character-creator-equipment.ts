import { Component, computed, inject, input, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';

import type {
  CharacterItem,
  CharacterPurchase,
  CreationContent,
  StartingEquipmentDetail,
} from '@/models/Character';
import type { Ref } from '@/models/ContentPack';
import type { ItemType } from '@/characters/homebrewList';
import type { EquipmentState } from '@/characters/creationChanges';
import {
  applyEquipment,
  ATTUNEMENT_CAP,
  equipmentView,
  selectPackage,
  setAttuned,
  setEquipped,
  stepItem,
  togglePackageChoice,
  type EquipmentInputs,
  type EquipmentMemory,
  type EquipmentResult,
} from '@/characters/creationEquipment';
import type { ItemFormOptions } from '@/models/CustomItem';
import type { MessageRef } from '@/i18n/messages';
import { HomebrewItemForm } from '@/components/homebrew-item-form/homebrew-item-form';
import type { CreatedItem } from '@/models/CustomItem';
import { HomebrewService } from '@/homebrew/homebrew.service';
import { LocaleService } from '@/locale/locale.service';

/** Starting equipment: one class package and one background package. A pack
 *  that declares none falls back to a manual list, so a homebrew class is not
 *  blocked. Custom purchases are a preference; the package is the default. */
@Component({
  selector: 'app-character-creator-equipment',
  imports: [MatButtonModule],
  templateUrl: './character-creator-equipment.html',
  styleUrl: './character-creator-equipment.scss',
})
export class CharacterCreatorEquipment {
  content = input.required<CreationContent>();
  classPackages = input.required<StartingEquipmentDetail[]>();
  backgroundPackages = input.required<StartingEquipmentDetail[]>();
  items = input.required<CharacterItem[]>();
  goldCp = input.required<number>();
  startingOptions = input.required<Ref[]>();
  purchases = input.required<CharacterPurchase[]>();
  allowCustomEquipment = input.required<boolean>();
  attunementCap = input(ATTUNEMENT_CAP);

  equipmentChanged = output<EquipmentState>();
  allowCustomEquipmentChanged = output<boolean>();
  /** The ref of an item the player just wrote, so the host can reload the
   *  content and show it in the list. */
  itemCreated = output<Ref>();

  readonly itemFilter = signal('');
  private readonly openGroups = signal<ReadonlySet<ItemType>>(new Set(['weapon']));
  protected readonly locale = inject(LocaleService);
  private readonly dialog = inject(MatDialog);
  private readonly homebrew = inject(HomebrewService);
  private readonly translate = (message: MessageRef): string =>
    this.locale.t(message);
  private readonly memory = signal<EquipmentMemory>({ picks: {}, warning: null });
  readonly warning = computed(() => this.memory().warning);

  private readonly inputs = computed<EquipmentInputs>(() => ({
    content: this.content(),
    classPackages: this.classPackages(),
    backgroundPackages: this.backgroundPackages(),
    items: this.items(),
    goldCp: this.goldCp(),
    startingOptions: this.startingOptions(),
    purchases: this.purchases(),
    allowCustomEquipment: this.allowCustomEquipment(),
    attunementCap: this.attunementCap(),
    picks: this.memory().picks,
  }));

  readonly view = computed(() =>
    equipmentView(this.inputs(), this.itemFilter(), this.translate),
  );

  readonly manualFallback = computed(() => this.view().manualFallback);

  readonly customAllowed = computed(() => this.view().customAllowed);

  /** The carried rows with the item detail behind them. */
  readonly carriedItems = computed(() =>
    this.items().map((item) => ({
      item,
      detail: this.content().items.find((entry) => entry.ref === item.item),
    })),
  );

  selectPackage(kind: StartingEquipmentDetail['ownerKind'], ref: Ref): void {
    this.apply(selectPackage(this.inputs(), kind, ref));
  }

  toggleChoice(pkg: Ref, entryNo: number, ref: Ref, checked: boolean): void {
    this.apply(
      togglePackageChoice(this.inputs(), pkg, entryNo, ref, checked, this.translate),
    );
  }

  setCustomEquipment(checked: boolean): void {
    this.allowCustomEquipmentChanged.emit(checked);
  }

  /** The item form, over this step. The view owns the dialog; the form only
   *  writes the row. */
  async newItem(): Promise<void> {
    const options = await this.homebrew.itemFormOptions();
    const ref = this.dialog.open<HomebrewItemForm, ItemFormOptions, CreatedItem>(
      HomebrewItemForm,
      { data: options, width: '44rem', maxWidth: '95vw' },
    );
    const created = await firstValueFrom(ref.afterClosed());
    if (created === undefined || created === null) return;
    this.itemCreated.emit(created.ref);
  }

  isOpen(type: ItemType): boolean {
    return this.view().searching || this.openGroups().has(type);
  }

  chevron(type: ItemType): string {
    if (this.isOpen(type)) return 'expand_less';
    return 'expand_more';
  }

  toggleGroup(type: ItemType): void {
    const next = new Set(this.openGroups());
    if (next.has(type)) {
      next.delete(type);
    } else {
      next.add(type);
    }
    this.openGroups.set(next);
  }

  stepItem(ref: Ref, delta: number): void {
    this.apply(stepItem(this.inputs(), ref, delta, this.translate));
  }

  setEquipped(ref: Ref, equipped: boolean): void {
    this.apply(setEquipped(this.inputs(), ref, equipped));
  }

  setAttuned(ref: Ref, attuned: boolean): void {
    this.apply(setAttuned(this.inputs(), ref, attuned, this.translate));
  }

  private apply(result: EquipmentResult): void {
    const next = applyEquipment(this.memory(), result);
    this.memory.set(next.memory);
    if (next.change !== null) this.equipmentChanged.emit(next.change);
  }
}
