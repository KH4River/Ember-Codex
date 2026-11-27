import { Component, computed, input, output, signal } from '@angular/core';

import type { CharacterItem, CreationContent } from '@/models/Character';

/** Starting equipment: the items the character carries, with quantities.
 *  Which items a class or background grants is content the page supplies. */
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

  readonly filteredItems = computed(() => {
    const query = this.itemFilter().trim().toLowerCase();
    if (query === '') return this.content().items;
    return this.content().items.filter((item) => item.name.toLowerCase().includes(query));
  });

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
}
