import { viewChild, computed, Component, inject, linkedSignal, signal } from '@angular/core';

import { itemGroups, itemType } from '@/characters/homebrewList';
import type { PackItem } from '@/models/ContentPack';

import type { ItemFormOptions } from '@/models/CustomItem';
import { HomebrewItemForm } from '@/components/homebrew-item-form/homebrew-item-form';
import { HomebrewService } from '@/homebrew/homebrew.service';
import { LocaleService } from '@/locale/locale.service';
import { AppMenu } from '@/components/app-menu/app-menu';
import { SidePanel } from '@/components/side-panel/side-panel';

/** The permanent home for the content forms. Today that is the item form; a
 *  later form joins this page rather than a second navbar entry. */
@Component({
  selector: 'app-creation-page',
  imports: [AppMenu, HomebrewItemForm, SidePanel],
  templateUrl: './creation-page.html',
  styleUrl: './creation-page.scss',
})
export class CreationPage {
  protected readonly locale = inject(LocaleService);
  private readonly homebrew = inject(HomebrewService);

  protected readonly options = signal<ItemFormOptions | null>(null);
  protected readonly saved = signal(false);
  protected readonly items = signal<PackItem[]>([]);
  protected readonly query = signal('');
  protected readonly groups = computed(() => itemGroups(this.items(), this.query()));
  private readonly form = viewChild(HomebrewItemForm);
  private readonly draft = computed(() => this.form()?.draft() ?? null);
  /** A pressed item shows until the form is typed in again. */
  protected readonly picked = linkedSignal<unknown, PackItem | null>({
    source: this.draft,
    computation: () => null,
  });
  protected readonly preview = computed(() => this.picked() ?? this.draft());
  protected readonly typeLabel = computed(() => {
    const item = this.preview();
    if (item === null || item.name === '') return null;
    return itemType(item as PackItem).label;
  });

  constructor() {
    void this.load();
    void this.readItems();
  }

  protected onSaved(): void {
    this.saved.set(true);
    void this.readItems();
  }

  private async readItems(): Promise<void> {
    this.items.set(await this.homebrew.items());
  }

  private async load(): Promise<void> {
    this.options.set(await this.homebrew.itemFormOptions());
  }
}
