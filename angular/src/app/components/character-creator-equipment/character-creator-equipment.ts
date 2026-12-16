import { Component, computed, inject, input, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';

import type {
  CharacterItem,
  CharacterPurchase,
  CreationContent,
  ItemDetail,
  StartingEquipmentDetail,
  StartingEquipmentEntry,
} from '@/models/Character';
import type { Ref } from '@/models/ContentPack';
import type { ItemFormOptions } from '@/models/CustomItem';
import type { MessageRef } from '@/i18n/messages';
import { HomebrewItemForm } from '@/components/homebrew-item-form/homebrew-item-form';
import type { CreatedItem } from '@/models/CustomItem';
import { HomebrewService } from '@/homebrew/homebrew.service';
import { LocaleService } from '@/locale/locale.service';
import {
  choiceEntries,
  choiceKey,
  goldAfterPurchases,
  mergeItems,
  packageMoney,
  packageSelection,
  purchaseTotal,
} from '@/characters/equipment';

/** 2024: a creature can be attuned to at most three items at a time. */
export const ATTUNEMENT_CAP = 3;

/** What the equipment step writes: the carried items, the gold the packages
 *  leave, the chosen package refs and the custom-purchase ledger. */
export interface EquipmentState {
  items: CharacterItem[];
  goldCp: number;
  startingOptions: Ref[];
  purchases: CharacterPurchase[];
}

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

  equipmentChanged = output<EquipmentState>();
  allowCustomEquipmentChanged = output<boolean>();
  /** The ref of an item the player just wrote, so the host can reload the
   *  content and show it in the list. */
  itemCreated = output<Ref>();

  readonly itemFilter = signal('');
  readonly warning = signal<string | null>(null);
  readonly attunementCap = ATTUNEMENT_CAP;
  protected readonly locale = inject(LocaleService);
  private readonly dialog = inject(MatDialog);
  private readonly homebrew = inject(HomebrewService);
  private readonly translate = (message: MessageRef): string =>
    this.locale.t(message);
  /** A nested pick lives here while the step is open; the character stores
   *  only the resulting items. */
  private readonly picks = signal<Record<string, readonly Ref[]>>({});

  readonly manualFallback = computed(
    () =>
      this.classPackages().length === 0 || this.backgroundPackages().length === 0,
  );

  readonly customAllowed = computed(
    () => this.allowCustomEquipment() || this.manualFallback(),
  );

  readonly selectedPackages = computed(() => {
    const pools = [...this.classPackages(), ...this.backgroundPackages()];
    return this.startingOptions()
      .map((ref) => pools.find((pkg) => pkg.ref === ref))
      .filter((pkg): pkg is StartingEquipmentDetail => pkg !== undefined);
  });

  readonly packageGold = computed(() =>
    this.selectedPackages().reduce((sum, pkg) => sum + packageMoney(pkg), 0),
  );

  readonly selectedChoices = computed(() =>
    this.selectedPackages().flatMap((pkg) => choiceEntries(pkg)),
  );

  /** A declared package is not a blocker by default, but the step says which
   *  choice is still open. */
  readonly missingPackages = computed(() => {
    const missing: string[] = [];
    if (
      this.classPackages().length > 0 &&
      !this.selectedPackages().some((pkg) => pkg.ownerKind === 'class')
    ) {
      missing.push(this.locale.t({ key: 'creation.equipment.missingClass' }));
    }
    if (
      this.backgroundPackages().length > 0 &&
      !this.selectedPackages().some((pkg) => pkg.ownerKind === 'background')
    ) {
      missing.push(
        this.locale.t({ key: 'creation.equipment.missingBackground' }),
      );
    }
    return missing;
  });

  readonly missingPackagesLabel = computed(() => {
    const missing = this.missingPackages();
    if (missing.length === 2) {
      return this.locale.t({ key: 'creation.equipment.missingBoth' });
    }
    return missing[0] ?? '';
  });

  /** The package portion of the carried list, computed once per change rather
   *  than once per item in the filter. */
  readonly packageRows = computed(() =>
    packageSelection(this.selectedPackages(), this.content(), this.picks()).items,
  );

  readonly filteredItems = computed(() => {
    const query = this.itemFilter().trim().toLowerCase();
    if (query === '') return this.content().items;
    return this.content().items.filter((item) => item.name.toLowerCase().includes(query));
  });

  /** The carried rows with the item detail that says whether attunement is
   *  possible. */
  readonly carriedItems = computed(() =>
    this.items().map((item) => ({
      item,
      detail: this.detailFor(item.item),
    })),
  );

  readonly attunedCount = computed(
    () => this.items().filter((entry) => entry.attuned).length,
  );

  readonly goldLabel = computed(() =>
    formatCp(this.goldCp(), this.translate),
  );

  isSelected(ref: Ref): boolean {
    return this.startingOptions().includes(ref);
  }

  moneyLabel(pkg: StartingEquipmentDetail): string {
    const money = packageMoney(pkg);
    if (money === 0) {
      return this.locale.t({ key: 'creation.equipment.noGold' });
    }
    return formatCp(money, this.translate);
  }

  moneyLabelFor(item: ItemDetail): string {
    if (item.costCp === 0) {
      return this.locale.t({ key: 'creation.equipment.free' });
    }
    return this.locale.t({
      key: 'creation.equipment.each',
      values: { cost: formatCp(item.costCp, this.translate) },
    });
  }

  contentsLabel(pkg: StartingEquipmentDetail): string {
    const parts: string[] = [];
    for (const entry of pkg.entries) {
      if (entry.kind === 'item' && entry.name !== null) {
        parts.push(
          this.locale.t({
            key: 'creation.equipment.itemCount',
            values: { name: entry.name, quantity: entry.quantity ?? 1 },
          }),
        );
      }
      if (entry.kind === 'choice') {
        parts.push(
          this.locale.t({
            key: 'creation.equipment.chooseCount',
            values: { quantity: entry.quantity ?? 0 },
          }),
        );
      }
    }
    if (parts.length === 0) {
      return this.locale.t({ key: 'creation.equipment.noItem' });
    }
    return parts.join(', ');
  }

  selectPackage(kind: StartingEquipmentDetail['ownerKind'], ref: Ref): void {
    const pool = this.poolFor(kind);
    const options = this.startingOptions().filter(
      (option) => !pool.some((pkg) => pkg.ref === option),
    );
    options.push(ref);
    this.warning.set(null);
    this.publish(options, this.purchases());
  }

  isChosen(pkg: StartingEquipmentDetail, entry: StartingEquipmentEntry, ref: Ref): boolean {
    return this.currentPicks(pkg, entry).includes(ref);
  }

  toggleChoice(
    pkg: StartingEquipmentDetail,
    entry: StartingEquipmentEntry,
    ref: Ref,
    checked: boolean,
  ): void {
    const key = choiceKey(pkg, entry);
    const current = this.currentPicks(pkg, entry);
    const next = checked
      ? uniqueRefs([...current, ref])
      : current.filter((entryRef) => entryRef !== ref);
    if (next.length > (entry.quantity ?? 0)) {
      this.warning.set(
        this.locale.t({
          key: 'creation.equipment.packageQuantity',
          values: { package: pkg.name, quantity: entry.quantity ?? 0 },
        }),
      );
      return;
    }
    this.picks.set({ ...this.picks(), [key]: next });
    this.warning.set(null);
    this.publish(this.startingOptions(), this.purchases());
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

  packageQuantity(ref: Ref): number {
    return this.packageRows()
      .filter((entry) => entry.item === ref)
      .reduce((sum, entry) => sum + entry.quantity, 0);
  }

  purchaseQuantity(ref: Ref): number {
    return this.purchases()
      .filter((entry) => entry.item === ref)
      .reduce((sum, entry) => sum + entry.quantity, 0);
  }

  totalQuantity(ref: Ref): number {
    return this.packageQuantity(ref) + this.purchaseQuantity(ref);
  }

  /** Package items are free, so a quantity below the package amount is not a
   *  sale; dropping gear belongs to the sheet. Above it, the difference is a
   *  purchase recorded in the ledger. */
  setItemQuantity(ref: Ref, value: string): void {
    const quantity = Number(value);
    if (!Number.isInteger(quantity) || quantity < 0) return;
    if (this.manualFallback()) {
      this.warning.set(null);
      this.emitManualQuantity(ref, quantity);
      return;
    }
    const floor = this.packageQuantity(ref);
    if (quantity < floor) {
      this.warning.set(this.locale.t({ key: 'creation.equipment.packageFloor' }));
      return;
    }
    if (!this.customAllowed()) {
      this.warning.set(this.locale.t({ key: 'creation.equipment.customOff' }));
      return;
    }
    const detail = this.detailFor(ref);
    const added = quantity - floor;
    const unit = detail?.costCp ?? 0;
    const purchases = this.purchases().filter((entry) => entry.item !== ref);
    const remaining = Math.max(0, this.packageGold() - purchaseTotal(purchases));
    if (added * unit > remaining) {
      this.warning.set(
        this.locale.t({
          key: 'creation.equipment.cost',
          values: {
            cost: formatCp(added * unit, this.translate),
            remaining: formatCp(remaining, this.translate),
          },
        }),
      );
      return;
    }
    if (added > 0) purchases.push({ item: ref, quantity: added, costCp: added * unit });
    this.warning.set(null);
    this.publish(this.startingOptions(), purchases);
  }

  setEquipped(ref: Ref, equipped: boolean): void {
    this.warning.set(null);
    this.emitItem(ref, { equipped });
  }

  /** A fourth attunement is refused here as well as by the disabled control,
   *  so a future caller cannot bypass the cap. */
  setAttuned(ref: Ref, attuned: boolean): void {
    const existing = this.items().find((entry) => entry.item === ref);
    if (existing === undefined) return;
    if (attuned && !existing.attuned && this.attunedCount() >= ATTUNEMENT_CAP) {
      this.warning.set(
        this.locale.t({
          key: 'creation.equipment.attunementCap',
          values: { cap: ATTUNEMENT_CAP },
        }),
      );
      return;
    }
    this.warning.set(null);
    this.emitItem(ref, { attuned });
  }

  private poolFor(
    kind: StartingEquipmentDetail['ownerKind'],
  ): StartingEquipmentDetail[] {
    if (kind === 'class') return this.classPackages();
    return this.backgroundPackages();
  }

  /** A character whose content declares no package has no package gold to
   *  spend, so the manual list adds items free rather than refusing them. */
  private emitManualQuantity(ref: Ref, quantity: number): void {
    const rows = this.items().filter((entry) => entry.item !== ref);
    if (quantity > 0) {
      const detail = this.detailFor(ref);
      const existing = this.items().find((entry) => entry.item === ref);
      const equipped =
        existing?.equipped === true ||
        (detail !== undefined && (detail.armour !== null || detail.weapon !== null));
      rows.push({
        item: ref,
        quantity,
        equipped,
        attuned: existing?.attuned === true,
      });
    }
    this.equipmentChanged.emit({
      items: rows,
      goldCp: this.goldCp(),
      startingOptions: this.startingOptions(),
      purchases: this.purchases(),
    });
  }

  private currentPicks(
    pkg: StartingEquipmentDetail,
    entry: StartingEquipmentEntry,
  ): Ref[] {
    const recorded = this.picks()[choiceKey(pkg, entry)];
    if (recorded !== undefined) return [...recorded];
    return entry.from
      .filter((option) => this.items().some((item) => item.item === option.ref))
      .slice(0, entry.quantity ?? 0)
      .map((option) => option.ref);
  }

  private publish(
    startingOptions: readonly Ref[],
    purchases: readonly CharacterPurchase[],
  ): void {
    const selection = packageSelection(
      this.resolvePackages(startingOptions),
      this.content(),
      this.picks(),
    );
    this.equipmentChanged.emit({
      items: this.combine(selection.items, purchases),
      goldCp: goldAfterPurchases(selection.goldCp, purchases),
      startingOptions: [...startingOptions],
      purchases: [...purchases],
    });
  }

  private resolvePackages(
    refs: readonly Ref[],
  ): StartingEquipmentDetail[] {
    const pools = [...this.classPackages(), ...this.backgroundPackages()];
    const packages: StartingEquipmentDetail[] = [];
    for (const ref of refs) {
      const pkg = pools.find((entry) => entry.ref === ref);
      if (pkg !== undefined) packages.push(pkg);
    }
    return packages;
  }

  /** Package rows, purchased rows and anything the character already carried
   *  outside both. An imported or legacy item is kept, never dropped. */
  private combine(
    packageRows: readonly CharacterItem[],
    purchases: readonly CharacterPurchase[],
  ): CharacterItem[] {
    const managed = this.packageRefs();
    for (const purchase of this.purchases()) managed.add(purchase.item);
    const legacy = this.items().filter((item) => !managed.has(item.item));
    const purchased: CharacterItem[] = [];
    for (const purchase of purchases) {
      const detail = this.detailFor(purchase.item);
      const equipped =
        detail !== undefined && (detail.armour !== null || detail.weapon !== null);
      purchased.push({
        item: purchase.item,
        quantity: purchase.quantity,
        equipped,
        attuned: false,
      });
    }
    const merged = mergeItems([...packageRows, ...purchased, ...legacy]);
    return merged.map((item) => this.withCarriedState(item));
  }

  /** Every package the pools know about, not only the chosen ones, so a switch
   *  removes the old package's items. */
  private packageRefs(): Set<Ref> {
    const refs = new Set<Ref>();
    for (const pkg of [...this.classPackages(), ...this.backgroundPackages()]) {
      for (const entry of pkg.entries) {
        if (entry.kind === 'item' && entry.item !== null) refs.add(entry.item);
        if (entry.kind !== 'choice') continue;
        for (const option of entry.from) refs.add(option.ref);
      }
    }
    return refs;
  }

  private withCarriedState(item: CharacterItem): CharacterItem {
    const existing = this.items().find((entry) => entry.item === item.item);
    if (existing === undefined) return item;
    return { ...item, equipped: existing.equipped, attuned: existing.attuned };
  }

  private emitItem(ref: Ref, change: Partial<CharacterItem>): void {
    this.equipmentChanged.emit({
      items: this.items().map((entry) =>
        entry.item === ref ? { ...entry, ...change } : entry,
      ),
      goldCp: this.goldCp(),
      startingOptions: this.startingOptions(),
      purchases: this.purchases(),
    });
  }

  private detailFor(ref: Ref): ItemDetail | undefined {
    return this.content().items.find((entry) => entry.ref === ref);
  }
}

/** Coins are stored in copper; the step shows gold when it divides evenly. */
function formatCp(
  copper: number,
  t: (message: MessageRef) => string,
): string {
  if (copper % 100 === 0) {
    return t({
      key: 'creation.currency.gp',
      values: { amount: copper / 100 },
    });
  }
  return t({
    key: 'creation.currency.cp',
    values: { amount: copper },
  });
}

function uniqueRefs(refs: readonly Ref[]): Ref[] {
  return refs.filter((ref, index) => refs.indexOf(ref) === index);
}
