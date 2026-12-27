import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressBarModule } from '@angular/material/progress-bar';

import { lineText } from '@/characters/characterList';
import type { MessageRef } from '@/i18n/messages';
import type { PackSummary } from '@/models/PackSummary';
import type { ImportCount } from '@/packs/importPack';
import { PacksService } from '@/packs/packs.service';
import {
  countLine,
  hasOwnDetails,
  packLabel,
  packsNoticeText,
  suggestedKey,
  totalsText,
  type ImportReport,
} from '@/packs/packsStore';
import type { PackDetails } from '@/models/Authoring';
import { LocaleService } from '@/locale/locale.service';
import { AppMenu } from '@/components/app-menu/app-menu';
import { RulebookService } from '@/rulebook/rulebook.service';
import { PackDetailsFields } from '@/components/pack-details/pack-details';

/** The installed packs: import one or a translation of one, export, remove. */
@Component({
  selector: 'app-packs-page',
  imports: [AppMenu, MatButtonModule, MatProgressBarModule, PackDetailsFields, RouterLink],
  templateUrl: './packs-page.html',
  styleUrl: './packs-page.scss',
})
export class PacksPage {
  protected readonly locale = inject(LocaleService);
  private readonly store = inject(PacksService).create();
  protected readonly rulebook = inject(RulebookService);
  private readonly state = signal(this.store.state());
  private readonly t = (message: MessageRef) => this.locale.t(message);

  readonly packs = computed(() => this.state().packs);
  readonly problems = computed(() => this.state().problems.map((line) => lineText(line, this.t)));
  readonly notice = computed(() => {
    const { notice } = this.state();
    if (notice === null) return null;
    return packsNoticeText(notice, this.t);
  });
  readonly busy = computed(() => this.state().busy);
  readonly pendingImport = computed(() => this.state().pendingImport);
  readonly confirmingRemoval = computed(() => this.state().confirmingRemoval);
  readonly newKey = computed(() => this.state().newKey);
  readonly lastImport = computed(() => this.state().lastImport);
  readonly importProgress = computed(() => this.state().importProgress);
  readonly writing = computed(() => this.state().writing);
  readonly suggestedKey = suggestedKey;
  readonly hasOwnDetails = hasOwnDetails;
  readonly label = (pack: PackSummary) => packLabel(pack, this.t);
  private readonly picked = signal<string | null>(null);
  readonly selected = computed<PackSummary | null>(() => {
    const packs = this.packs() ?? [];
    return packs.find(({ slug }) => slug === this.picked()) ?? packs[0] ?? null;
  });

  select(pack: PackSummary): void {
    this.picked.set(pack.slug);
  }

  constructor() {
    inject(DestroyRef).onDestroy(this.store.subscribe(() => this.state.set(this.store.state())));
    void this.store.load().then(() => this.importReviewed());
  }

  totalsText(report: ImportReport): string {
    return totalsText(report, this.t);
  }

  countLine(count: ImportCount): string {
    return countLine(count, this.t);
  }

  importPicked(): Promise<void> {
    return this.store.importPicked();
  }

  readPdf(): void {
    this.rulebook.choose(this.locale.locale());
  }

  /** The draft is dropped only once the pack has it: a refusal keeps it. */
  private async importReviewed(): Promise<void> {
    const reviewed = this.rulebook.importing;
    if (!reviewed) {
      return;
    }
    this.rulebook.importing = null;
    this.picked.set(reviewed.key);
    await this.store.importDrafted(reviewed.contents);
    if (this.lastImport()?.status === 'imported' || this.pendingImport() !== null) {
      this.rulebook.clear();
    }
  }

  importTranslation(): Promise<void> {
    return this.store.importTranslation();
  }

  setNewKey(key: string): void {
    this.store.setNewKey(key);
  }

  replaceInstalled(): Promise<void> {
    return this.store.replaceInstalled();
  }

  keepBoth(): Promise<void> {
    return this.store.keepBoth();
  }

  cancelImport(): void {
    this.store.cancelImport();
  }

  exportPack(slug: string): Promise<void> {
    return this.store.exportPack(slug);
  }

  newPack(): void {
    this.store.newPack();
  }

  editDetails(pack: PackSummary): void {
    this.store.editDetails(pack);
  }

  writeDetails(change: Partial<PackDetails>): void {
    this.store.writeDetails(change);
  }

  cancelDetails(): void {
    this.store.cancelDetails();
  }

  saveDetails(): Promise<void> {
    return this.store.saveDetails();
  }

  askToRemove(pack: PackSummary): void {
    this.store.askToRemove(pack);
  }

  cancelRemoval(): void {
    this.store.cancelRemoval();
  }

  remove(pack: PackSummary): Promise<void> {
    return this.store.remove(pack);
  }
}
