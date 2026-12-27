import { Injectable, signal } from '@angular/core';

import type { ReadingState } from '@/api/RulebookApi';
import type { Locale } from '@/i18n/messages';

/** The rulebook being read, as the desktop shell reports it. Elsewhere there
 *  is no reader and the state stays idle. */
@Injectable({ providedIn: 'root' })
export class RulebookService {
  readonly api = window.electronAPI?.rulebook;
  readonly available = this.api !== undefined;
  readonly state = signal<ReadingState>({ status: 'idle' });
  /** A reviewed pack on its way to the Packs page, which imports it. */
  importing: { key: string; contents: string } | null = null;

  constructor() {
    this.api?.onChange((state) => this.state.set(state));
    // A reading may have started before this window loaded.
    void this.api?.state().then((state) => this.state.set(state));
  }

  choose(locale: Locale): void {
    void this.api?.choose(locale);
  }

  clear(): void {
    void this.api?.clear();
  }
}
