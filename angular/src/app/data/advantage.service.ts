import { Injectable, inject, signal } from '@angular/core';

import type { AdvantagePreference, RollKind, RollPreferences } from '@/models/Advantage';
import { DatabaseService } from '@/shell/database.service';

/** The app's advantage habits, shared by the settings page that edits them and
 *  the sheet that rolls with them. */
@Injectable({ providedIn: 'root' })
export class AdvantageService {
  private readonly database = inject(DatabaseService);
  private readonly values = signal<RollPreferences>({});

  readonly defaults = this.values.asReadonly();

  async load(): Promise<void> {
    const settings = await this.database.getSettings();
    this.values.set(settings.rollPreferences ?? {});
  }

  async setDefault(kind: RollKind, preference: AdvantagePreference): Promise<void> {
    this.values.update((current) => ({ ...current, [kind]: preference }));
    await this.database.setRollPreference(kind, preference);
  }
}
