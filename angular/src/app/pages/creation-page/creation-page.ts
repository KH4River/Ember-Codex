import { viewChild, computed, Component, inject, signal } from '@angular/core';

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
  /** Items written during this visit, newest first. */
  protected readonly made = signal<string[]>([]);
  private readonly form = viewChild(HomebrewItemForm);
  protected readonly draft = computed(() => this.form()?.draft() ?? null);

  constructor() {
    void this.load();
  }

  protected onSaved(name: string): void {
    this.saved.set(true);
    this.made.update((made) => [name, ...made]);
  }

  private async load(): Promise<void> {
    this.options.set(await this.homebrew.itemFormOptions());
  }
}
