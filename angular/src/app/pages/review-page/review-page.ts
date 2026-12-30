import { Component, DestroyRef, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Router, RouterLink } from '@angular/router';

import { AppMenu } from '@/components/app-menu/app-menu';
import { LocaleService } from '@/locale/locale.service';
import { packFile, reviewCounts } from '@/packs/review';
import type { ReviewFilter } from '@/packs/reviewStore';
import type { DraftNote } from '@/pdf-import/types';
import { RulebookService } from '@/rulebook/rulebook.service';

import { ReviewForm } from './review-form';
import { ReviewList } from './review-list';
import { ReviewSheet } from './review-sheet';
import { ReviewService } from './review.service';
import { STATUS_ICONS } from './status-icons';

const FILTER_KEYS: Record<string, ReviewFilter | undefined> = {
  '1': 'good', '2': 'check', '3': 'missing', '4': 'all',
};

/** A read rulebook gone over against its pages, then imported. */
@Component({
  selector: 'app-review-page',
  imports: [AppMenu, MatButtonModule, MatProgressBarModule, RouterLink, ReviewForm, ReviewList, ReviewSheet],
  providers: [ReviewService],
  templateUrl: './review-page.html',
  styleUrl: './review-page.scss',
  host: { '(document:keydown)': 'onKey($event)' },
})
export class ReviewPage {
  protected readonly locale = inject(LocaleService);
  protected readonly icons = STATUS_ICONS;
  protected readonly statuses = ['good', 'check', 'missing'] as const;
  protected readonly review = inject(ReviewService);
  private readonly rulebook = inject(RulebookService);
  private readonly router = inject(Router);
  private readonly list = viewChild(ReviewList);
  private readonly form = viewChild(ReviewForm);
  protected readonly sheet = viewChild(ReviewSheet);
  protected readonly confirming = signal<'import' | 'discard' | null>(null);

  protected readonly draft = computed(() => this.review.state().draft);
  protected readonly counts = computed(() => reviewCounts(this.draft()?.entries ?? []));

  constructor() {
    void this.rulebook.api?.draft().then((draft) => {
      if (draft) {
        this.review.store.open(draft);
      } else {
        void this.router.navigate(['/packs']);
      }
    });
    inject(DestroyRef).onDestroy(() => this.review.target.set(null));
  }

  protected askImport(): void {
    if (this.counts().check > 0) {
      this.confirming.set('import');
    } else {
      this.importNow();
    }
  }

  /** The Packs page imports it, with its progress and its report. */
  protected importNow(): void {
    const { source, entries } = this.draft()!;
    this.rulebook.importing = { key: source.key, contents: JSON.stringify(packFile(source, entries)) };
    void this.router.navigate(['/packs']);
  }

  protected discard(): void {
    this.rulebook.clear();
    void this.router.navigate(['/packs']);
  }

  protected focusForm(): void {
    this.form()?.focusFirst();
  }

  protected showPage(page: number): void {
    this.sheet()?.go(page);
    this.sheet()?.focus();
  }

  protected showRule({ page, box }: DraftNote): void {
    this.sheet()?.show(page!, box);
  }

  protected onKey(event: KeyboardEvent): void {
    const { store } = this.review;
    const filter = FILTER_KEYS[event.key];
    if (event.altKey && filter) {
      store.setFilter(filter);
    } else if (event.altKey && event.key === 'ArrowDown') {
      store.move(1);
    } else if (event.altKey && event.key === 'ArrowUp') {
      store.move(-1);
    } else if (event.ctrlKey && event.key === 'Enter') {
      // The field being typed in is written first.
      (document.activeElement as HTMLElement | null)?.blur();
      // A missing entry has nothing to call good.
      if (this.review.selected()?.status !== 'missing') {
        store.markGood();
      }
    } else if (event.ctrlKey && event.key.toLowerCase() === 'f') {
      this.list()?.focusSearch();
    } else if (event.key === 'Escape') {
      this.confirming.set(null);
      return;
    } else {
      return;
    }
    event.preventDefault();
  }
}
