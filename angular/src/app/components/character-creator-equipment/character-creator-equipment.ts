import { Component, computed, input, output, signal } from '@angular/core';

import type { CharacterItem, CreationContent } from '@/models/Character';

/** 2024: a creature can be attuned to at most three items at a time. */
export const ATTUNEMENT_CAP = 3;

/** Starting equipment: the items the character carries, with quantities and
 *  the equipped and attuned state the sheet reads. Which items a class or
 *  background grants is content the page supplies. */
@Component({
  selector: 'app-character-creator-equipment',
  templateUrl: './character-creator-equipment.html',
  styleUrl: './character-creator-equipment.scss',
})
export class CharacterCreatorEquipment {
  content = input.required<CreationContent>();
  items = input.required<CharacterItem[]>();
  itemsChanged = output<CharacterItem[]>();

  readonly itemFilter = signal('');
  readonly warning = signal<string | null>(null);
  readonly attunementCap = ATTUNEMENT_CAP;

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
      detail: this.content().items.find((entry) => entry.ref === item.item) ?? null,
    })),
  );

  readonly attunedCount = computed(
    () => this.items().filter((entry) => entry.attuned).length,
  );

  itemQuantity(ref: string): number {
    return this.items().find((entry) => entry.item === ref)?.quantity ?? 0;
  }

  setItemQuantity(ref: string, value: string): void {
    const quantity = Number(value);
    if (!Number.isInteger(quantity)) return;
    const current = this.items();
    if (quantity < 1) {
      this.itemsChanged.emit(current.filter((entry) => entry.item !== ref));
      return;
    }
    const existing = current.find((entry) => entry.item === ref);
    if (existing === undefined) {
      this.itemsChanged.emit([...current, { item: ref, quantity, equipped: false, attuned: false }]);
      return;
    }
    this.itemsChanged.emit(
      current.map((entry) => (entry.item === ref ? { ...entry, quantity } : entry)),
    );
  }

  setEquipped(ref: string, equipped: boolean): void {
    this.warning.set(null);
    this.emitItem(ref, { equipped });
  }

  /** A fourth attunement is refused here as well as by the disabled control,
   *  so a future caller cannot bypass the cap. */
  setAttuned(ref: string, attuned: boolean): void {
    const existing = this.items().find((entry) => entry.item === ref);
    if (existing === undefined) return;
    if (attuned && !existing.attuned && this.attunedCount() >= ATTUNEMENT_CAP) {
      this.warning.set(
        `A character can be attuned to at most ${ATTUNEMENT_CAP} items. Unattune one first.`,
      );
      return;
    }
    this.warning.set(null);
    this.emitItem(ref, { attuned });
  }

  private emitItem(ref: string, change: Partial<CharacterItem>): void {
    this.itemsChanged.emit(
      this.items().map((entry) =>
        entry.item === ref ? { ...entry, ...change } : entry,
      ),
    );
  }
}
