import { Injectable, inject, signal } from '@angular/core';

import { createRollDefaults } from '@/characters/rollDefaults';
import type { AdvantagePreference, RollKind } from '@/models/Advantage';
import { DatabaseService } from '@/shell/database.service';

/** The app's advantage habits as the settings page shows them. */
@Injectable({ providedIn: 'root' })
export class AdvantageService {
  private readonly store = createRollDefaults(inject(DatabaseService));
  private readonly values = signal(this.store.state());

  readonly defaults = this.values.asReadonly();

  constructor() {
    this.store.subscribe(() => this.values.set(this.store.state()));
  }

  load(): Promise<void> {
    return this.store.load();
  }

  setDefault(kind: RollKind, preference: AdvantagePreference): Promise<void> {
    return this.store.choose(kind, preference);
  }
}
