import { Component, inject, signal } from '@angular/core';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';

import { defaultPreference } from '@/characters/rollDefaults';
import { AdvantageService } from '@/data/advantage.service';
import type { MessageKey } from '@/i18n/en';
import type { Locale } from '@/i18n/messages';
import {
  ADVANTAGE_PREFERENCES,
  ROLL_KINDS,
  type AdvantagePreference,
  type RollKind,
} from '@/models/Advantage';
import type { Accent, Scheme } from '@/models/Theme';
import { LanguageService } from '@/locale/language.service';
import { LocaleService } from '@/locale/locale.service';
import { ThemePreferenceService } from '@/theme/theme-preference.service';
import { ThemeService } from '@/theme/theme.service';
import { AppMenu } from '@/components/app-menu/app-menu';

/** Each theme's name and the colour that stands for it in the picker. */
const THEMES: Record<Accent, { label: MessageKey; colour: string }> = {
  ember: { label: 'theme.ember', colour: '#c2502f' },
  rose: { label: 'theme.rose', colour: '#ba005c' },
  'pastel-rose': { label: 'theme.pastelRose', colour: '#ffb7ce' },
  arcane: { label: 'theme.arcane', colour: '#7d00fa' },
  'pastel-arcane': { label: 'theme.pastelArcane', colour: '#e4c1f9' },
  grove: { label: 'theme.grove', colour: '#026e00' },
  'pastel-grove': { label: 'theme.pastelGrove', colour: '#d0e8b5' },
  storm: { label: 'theme.storm', colour: '#006a6a' },
  'pastel-storm': { label: 'theme.pastelStorm', colour: '#c3e4f7' },
  dawn: { label: 'theme.dawn', colour: '#9f7300' },
  'pastel-dawn': { label: 'theme.pastelDawn', colour: '#fff1b5' },
  tome: { label: 'theme.tome', colour: '#735545' },
  'pastel-tome': { label: 'theme.pastelTome', colour: '#f5e6d3' },
  'blood-moon': { label: 'theme.bloodMoon', colour: '#9b2f3c' },
  basic: { label: 'theme.basic', colour: '#8a8a8a' },
  'high-contrast': { label: 'theme.highContrast', colour: '#000000' },
};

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
  protected readonly rollKinds = ROLL_KINDS;
  protected readonly preferences = ADVANTAGE_PREFERENCES;
  protected readonly categories = CATEGORIES;
  readonly category = signal<(typeof CATEGORIES)[number]['id']>('appearance');
  protected readonly themes = (Object.keys(THEMES) as Accent[]).map((accent) => ({
    accent,
    ...THEMES[accent],
  }));
  protected readonly schemes = ['dark', 'light', 'system'] as const;

  constructor() {
    void this.advantage.load();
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
