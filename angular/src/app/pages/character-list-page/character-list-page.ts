import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';

import { CharacterListService } from '@/characters/character-list.service';
import { lineText, noticeText } from '@/characters/characterList';
import type { MessageRef } from '@/i18n/messages';
import { classText, matching, previewStats } from '@/characters/listRows';
import { CharactersService } from '@/characters/characters.service';
import type { CharacterSummary } from '@/models/Character';
import { LocaleService } from '@/locale/locale.service';
import { AppMenu } from '@/components/app-menu/app-menu';

/** The characters stored on this device. Import asks replace or keep-both by
 *  uuid, never by name; export writes one file per character and one bundle for
 *  the whole device. */
@Component({
  selector: 'app-character-list-page',
  imports: [AppMenu, MatButtonModule, RouterLink],
  templateUrl: './character-list-page.html',
  styleUrl: './character-list-page.scss',
})
export class CharacterListPage {
  protected readonly locale = inject(LocaleService);
  private readonly list = inject(CharacterListService).create();
  private readonly state = signal(this.list.state());
  private readonly t = (message: MessageRef) => this.locale.t(message);

  readonly characters = computed(() => this.state().characters);
  readonly problems = computed(() => this.state().problems.map((line) => lineText(line, this.t)));
  readonly warnings = computed(() => this.state().warnings.map((line) => lineText(line, this.t)));
  readonly notice = computed(() => {
    const { notice } = this.state();
    if (notice === null) return null;
    return noticeText(notice, this.t);
  });
  readonly busy = computed(() => this.state().busy);
  readonly pendingImport = computed(() => this.state().pendingImport);
  readonly confirmingRemoval = computed(() => this.state().confirmingRemoval);

  readonly classText = classText;
  readonly query = signal('');
  readonly shown = computed(() => matching(this.characters() ?? [], this.query()));
  private readonly picked = signal<string | null>(null);
  /** The previewed character: the picked one while the search still shows it. */
  readonly selected = computed<CharacterSummary | null>(
    () => this.shown().find(({ uuid }) => uuid === this.picked()) ?? this.shown()[0] ?? null,
  );

  private readonly sheets = inject(CharactersService);
  readonly stats = signal<ReturnType<typeof previewStats> | null>(null);
  private readonly selectedUuid = computed(() => this.selected()?.uuid ?? null);

  private async readStats(uuid: string, stale: () => boolean): Promise<void> {
    const sheet = await this.sheets.loadSheet(uuid);
    if (sheet !== null && !stale()) {
      this.stats.set(previewStats(sheet));
    }
  }

  select(character: CharacterSummary): void {
    this.picked.set(character.uuid);
  }

  constructor() {
    inject(DestroyRef).onDestroy(this.list.subscribe(() => this.state.set(this.list.state())));
    void this.list.load();
    effect((onCleanup) => {
      const uuid = this.selectedUuid();
      let stale = false;
      onCleanup(() => (stale = true));
      this.stats.set(null);
      if (uuid !== null) {
        void this.readStats(uuid, () => stale);
      }
    });
  }

  importPicked(): Promise<void> {
    return this.list.importPicked();
  }

  replaceInstalled(): Promise<void> {
    return this.list.replaceInstalled();
  }

  keepBoth(): Promise<void> {
    return this.list.keepBoth();
  }

  cancelImport(): void {
    this.list.cancelImport();
  }

  exportCharacter(character: CharacterSummary): Promise<void> {
    return this.list.exportCharacter(character);
  }

  exportBackup(): Promise<void> {
    return this.list.exportBackup();
  }

  restoreBackup(): Promise<void> {
    return this.list.restoreBackup();
  }

  askToRemove(character: CharacterSummary): void {
    this.list.askToRemove(character);
  }

  cancelRemoval(): void {
    this.list.cancelRemoval();
  }

  remove(character: CharacterSummary): Promise<void> {
    return this.list.remove(character);
  }
}
