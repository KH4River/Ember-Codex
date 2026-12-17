import { Injectable, inject } from '@angular/core';

import type { CustomItemInput, ItemFormOptions } from '@/models/CustomItem';
import type { CustomItemResult } from '@/characters/customItems';
import { customItems } from '@/characters/homebrewList';
import type { PackItem } from '@/models/ContentPack';

import { DatabaseService } from '@/shell/database.service';
import { LocaleService } from '@/locale/locale.service';

/** The authoring entry point for content the player writes. It reads the item
 *  form's vocabulary and writes one item; the views own the dialogs, because a
 *  controller service composes repositories and never opens a window. */
@Injectable({ providedIn: 'root' })
export class HomebrewService {
  private readonly database = inject(DatabaseService);
  private readonly locale = inject(LocaleService);
  private options: Promise<ItemFormOptions> | undefined;

  /** Seeded vocabulary and installed ammunition, read once: neither changes
   *  while the app is running. */
  itemFormOptions(): Promise<ItemFormOptions> {
    this.options ??= this.database.listItemFormOptions();
    return this.options;
  }

  /** Every item written so far; read again after each save. */
  items(): Promise<PackItem[]> {
    return customItems(this.database);
  }

  create(input: CustomItemInput): Promise<CustomItemResult> {
    return this.database.createCustomItem(input, this.locale.locale());
  }
}
