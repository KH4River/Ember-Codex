import { Injectable, computed, inject, signal } from '@angular/core';

import { LocaleService } from '@/locale/locale.service';
import type { ReviewKind } from '@/packs/review';
import { createReviewStore, rowsOf, type ReviewFilter } from '@/packs/reviewStore';
import { RulebookService } from '@/rulebook/rulebook.service';

/** The field a box on the page is read into: the one last typed in. */
export interface BoxTarget {
  label: string;
  /** Long text may take a box at its end. */
  long: boolean;
  write(text: string, append: boolean): void;
}

/** What the panes of the review screen share. */
@Injectable()
export class ReviewService {
  private readonly locale = inject(LocaleService);
  private readonly api = inject(RulebookService).api;
  /** Saves run one after another, so the last change is the one kept. */
  private saving: Promise<unknown> = Promise.resolve();
  readonly store = createReviewStore((draft) => {
    this.saving = this.saving.then(() => this.api?.saveDraft(draft));
  });
  readonly state = signal(this.store.state());
  readonly rows = computed(() => rowsOf(this.state()));
  readonly selected = computed(() => {
    const { draft, selected } = this.state();
    return draft?.entries.find((one) => one.id === selected) ?? null;
  });
  readonly target = signal<BoxTarget | null>(null);

  constructor() {
    this.store.subscribe(() => {
      if (this.store.state().selected !== this.state().selected) {
        this.target.set(null);
      }
      this.state.set(this.store.state());
    });
  }

  statusLabel(status: ReviewFilter): string {
    return this.locale.t({ key: `review.filter.${status}` });
  }

  kindLabel(kind: ReviewKind): string {
    return this.locale.t({ key: `review.kind.${kind}` });
  }

  label(field: string): string {
    return this.locale.tStored(`review.field.${field}`, null) ?? field;
  }
}
