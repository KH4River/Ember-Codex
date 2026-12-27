import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';

import { defaultPreference } from '@/characters/rollDefaults';
import { AdvantageService } from '@/data/advantage.service';
import type { MessageKey } from '@/i18n/en';
import type { Locale } from '@/i18n/messages';
import { ACCENT_COLOURS, ACCENT_LABELS } from '@/i18n/themeLabels';
import {
  ADVANTAGE_PREFERENCES,
  ROLL_KINDS,
  type AdvantagePreference,
  type RollKind,
} from '@/models/Advantage';
import type { Accent, Scheme } from '@/models/Theme';
import { LanguageService } from '@/locale/language.service';
import { LocaleService } from '@/locale/locale.service';
import { PacksService } from '@/packs/packs.service';
import { creditedPacks } from '@/packs/packsStore';
import { ThemePreferenceService } from '@/theme/theme-preference.service';
import { ThemeService } from '@/theme/theme.service';
import { AppMenu } from '@/components/app-menu/app-menu';

const CATEGORIES = [
  { id: 'appearance', label: 'settings.appearance' },
  { id: 'language', label: 'settings.language' },
  { id: 'advantage', label: 'advantage.title' },
] as const;

/** Device-level preferences. Today that is the interface language, the page
 *  brightness and the accent; the page is the place later settings join
 *  instead of crowding the navbar. */
@Component({
  selector: 'app-settings-page',
  imports: [AppMenu, MatButtonToggleModule, MatFormFieldModule, MatSelectModule],
  templateUrl: './settings-page.html',
  styleUrl: './settings-page.scss',
})
export class SettingsPage {
  protected readonly locale = inject(LocaleService);
  protected readonly theme = inject(ThemeService);
  private readonly language = inject(LanguageService);
  private readonly themePreference = inject(ThemePreferenceService);
  protected readonly advantage = inject(AdvantageService);
  private readonly packs = inject(PacksService).create();
  private readonly packState = signal(this.packs.state());
  /** The installed packs whose terms ask to be credited. */
  protected readonly credited = computed(() => creditedPacks(this.packState().packs));
  protected readonly rollKinds = ROLL_KINDS;
  protected readonly preferences = ADVANTAGE_PREFERENCES;
  protected readonly categories = CATEGORIES;
  readonly category = signal<(typeof CATEGORIES)[number]['id']>('appearance');
  protected readonly themes = (Object.keys(ACCENT_LABELS) as Accent[]).map((accent) => ({
    accent,
    label: ACCENT_LABELS[accent],
    colour: ACCENT_COLOURS[accent],
  }));
  protected readonly schemes = ['dark', 'light', 'system'] as const;

  constructor() {
    void this.advantage.load();
    inject(DestroyRef).onDestroy(
      this.packs.subscribe(() => this.packState.set(this.packs.state())),
    );
    void this.packs.load();
  }

  protected defaultFor(kind: RollKind): AdvantagePreference {
    return defaultPreference(this.advantage.defaults(), kind);
  }

  selectPreference(kind: RollKind, preference: AdvantagePreference): void {
    void this.advantage.setDefault(kind, preference);
  }

  protected schemeLabel(scheme: Scheme): string {
    return this.locale.t({ key: `scheme.${scheme}` });
  }

  protected kindLabel(kind: RollKind): string {
    return this.locale.t({ key: `advantage.kind.${kind}` });
  }

  protected preferenceLabel(preference: AdvantagePreference): string {
    return this.locale.t({ key: `advantage.${preference}` });
  }

  selectLocale(value: Locale): void {
    void this.language.switchTo(value);
  }

  selectScheme(value: Scheme): void {
    void this.themePreference.switchScheme(value);
  }

  selectAccent(value: Accent): void {
    void this.themePreference.switchAccent(value);
  }
}
