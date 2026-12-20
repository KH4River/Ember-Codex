import { Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatSelect } from '@angular/material/select';

import { matchesName } from '@/characters/listRows';
import { LocaleService } from '@/locale/locale.service';

/** The keys a select still needs while its search field has the focus. */
const MOVING_KEYS = ['ArrowUp', 'ArrowDown', 'Escape'];
const CHOOSING_KEYS = ['Enter', 'Tab'];

/** A search field above a list of names. Inside a `mat-select` it sits at the
 *  top of the panel: unmatched options are hidden rather than removed, so the
 *  select keeps its chosen one. */
@Component({
  selector: 'app-list-search',
  templateUrl: './list-search.html',
  styleUrl: './list-search.scss',
})
export class ListSearch {
  protected readonly locale = inject(LocaleService);
  private readonly select = inject(MatSelect, { optional: true });
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  readonly query = signal('');

  constructor() {
    this.select?.openedChange
      .pipe(takeUntilDestroyed())
      .subscribe((open) => this.listToggled(open));
  }

  matches(name: string): boolean {
    return matchesName(name, this.query());
  }

  protected clear(): void {
    this.query.set('');
    this.field().nativeElement.focus();
  }

  protected keydown(event: KeyboardEvent): void {
    if (this.select === null || this.reachesSelect(event.key)) return;
    event.stopPropagation();
  }

  private listToggled(open: boolean): void {
    if (!open) {
      this.query.set('');
      return;
    }
    this.select?._keyManager.skipPredicate((option) => option._getHostElement().hidden);
    this.field().nativeElement.focus();
  }

  private reachesSelect(key: string): boolean {
    if (CHOOSING_KEYS.includes(key)) {
      // The highlight can rest on an option the search has hidden.
      return this.select?._keyManager.activeItem?._getHostElement().hidden === false;
    }
    return MOVING_KEYS.includes(key);
  }
}
