import { Component, ElementRef, Injector, afterNextRender, afterRenderEffect, computed, inject, output, signal, viewChild } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';

import { SidePanel } from '@/components/side-panel/side-panel';
import { LocaleService } from '@/locale/locale.service';
import { groupOf, REVIEW_KINDS, type ReviewEntry, type ReviewKind } from '@/packs/review';
import type { ReviewFilter } from '@/packs/reviewStore';

import { ReviewService } from './review.service';
import { STATUS_ICONS } from './status-icons';

const FILTERS: ReviewFilter[] = ['good', 'confirm', 'check', 'missing', 'all'];
const WIDE = 1360;
/** Rows moved by Page Up and Page Down. */
const PAGE_STEP = 10;
const STEPS: Record<string, number | undefined> = {
  ArrowUp: -1, ArrowDown: 1, PageUp: -PAGE_STEP, PageDown: PAGE_STEP, Home: -Infinity, End: Infinity,
};

/** The draft's entries: one kind, one filter, a line each. */
@Component({
  selector: 'app-review-list',
  imports: [MatButtonModule, MatFormFieldModule, MatSelectModule, SidePanel],
  templateUrl: './review-list.html',
  styleUrl: './review-list.scss',
})
export class ReviewList {
  protected readonly locale = inject(LocaleService);
  protected readonly review = inject(ReviewService);
  protected readonly state = this.review.state;
  protected readonly icons = STATUS_ICONS;
  protected readonly statuses = ['good', 'check', 'missing'] as const;
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** Set by a key, so the focus follows the selection. */
  private focusRow = false;
  /** Enter on a row: on to its fields. */
  readonly enter = output();
  private readonly search = viewChild<ElementRef<HTMLInputElement>>('search');

  /** Folded on a narrow window, where the page needs the room. */
  protected readonly open = signal(window.innerWidth >= WIDE);

  private readonly entries = computed(() => this.state().draft?.entries ?? []);
  protected readonly kinds = computed(() => REVIEW_KINDS
    .map((kind) => ({ kind, count: this.entries().filter((one) => one.kind === kind).length }))
    .filter(({ count }) => count > 0));
  private readonly ofKind = computed(() => this.entries().filter((one) => one.kind === this.state().kind));

  /** Confirm is offered only where a model has proposed something. */
  protected readonly filters = computed(() => {
    if (this.entries().some((one) => groupOf(one) === 'confirm') || this.state().filter === 'confirm') {
      return FILTERS;
    }
    return FILTERS.filter((filter) => filter !== 'confirm');
  });

  protected count(filter: ReviewFilter): number {
    return this.ofKind().filter((one) => filter === 'all' || groupOf(one) === filter).length;
  }

  protected emptyText(): string {
    const { filter, search, kind } = this.state();
    if (filter === 'check' && !search) {
      return this.locale.t({ key: 'review.noneToCheck', values: { kind: this.review.kindLabel(kind).toLowerCase() } });
    }
    return this.locale.t({ key: 'review.none' });
  }

  protected setKind(kind: ReviewKind): void {
    this.review.store.setKind(kind);
  }

  protected select(row: ReviewEntry): void {
    this.review.store.select(row.id);
  }

  constructor() {
    afterRenderEffect(() => {
      this.state();
      this.reveal();
    });
  }

  /** A folded list opens first: its search cannot take focus hidden. */
  focusSearch(): void {
    this.open.set(true);
    afterNextRender(() => this.search()?.nativeElement.focus(), { injector: this.injector });
  }

  protected onKey(event: KeyboardEvent): void {
    const step = STEPS[event.key];
    if (step !== undefined && !event.altKey) {
      event.preventDefault();
      this.review.store.move(step);
      this.focusRow = true;
    } else if (event.key === 'Enter') {
      event.preventDefault();
      this.enter.emit();
    }
  }

  /** Keeps the selected row in view, however it was reached. */
  private reveal(): void {
    const row = this.host.nativeElement.querySelector<HTMLElement>('.review-row.current');
    row?.scrollIntoView?.({ block: 'nearest' });
    if (this.focusRow) {
      this.focusRow = false;
      row?.focus();
    }
  }
}
