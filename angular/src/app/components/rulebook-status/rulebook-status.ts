import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter, map } from 'rxjs';

import { readingLines } from '@/packs/readingText';
import { LocaleService } from '@/locale/locale.service';
import { RulebookService } from '@/rulebook/rulebook.service';

/** A card in the corner of every screen while a rulebook is read, so the rest
 *  of the app stays in use. */
@Component({
  selector: 'app-rulebook-status',
  imports: [MatButtonModule, MatProgressBarModule, RouterLink],
  templateUrl: './rulebook-status.html',
  styleUrl: './rulebook-status.scss',
})
export class RulebookStatus {
  protected readonly locale = inject(LocaleService);
  protected readonly rulebook = inject(RulebookService);
  protected readonly state = this.rulebook.state;
  protected readonly lines = computed(() => readingLines(this.state()).map((line) => this.locale.t(line)));
  private readonly router = inject(Router);
  private readonly url = toSignal(this.router.events.pipe(
    filter((event) => event instanceof NavigationEnd), map((event) => event.urlAfterRedirects)));
  /** The review screen says it all itself. */
  protected readonly reviewing = computed(() => this.url() === '/packs/review');
  protected readonly percent = computed(() => {
    const state = this.state();
    if (state.status !== 'running' || state.total === 0) {
      return null;
    }
    return (100 * state.done) / state.total;
  });
}
