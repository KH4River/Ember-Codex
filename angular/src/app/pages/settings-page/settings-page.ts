import { Component, inject } from '@angular/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';

import type { Locale } from '@/i18n/messages';
import type { Accent, Scheme } from '@/models/Theme';
import { LanguageService } from '@/locale/language.service';
import { LocaleService } from '@/locale/locale.service';
import { ThemePreferenceService } from '@/theme/theme-preference.service';
import { ThemeService } from '@/theme/theme.service';

/** Device-level preferences. Today that is the interface language, the page
 *  brightness and the accent; the page is the place later settings join
 *  instead of crowding the navbar. */
@Component({
  selector: 'app-settings-page',
  imports: [MatFormFieldModule, MatSelectModule],
  templateUrl: './settings-page.html',
  styleUrl: './settings-page.scss',
})
export class SettingsPage {
  protected readonly locale = inject(LocaleService);
  protected readonly theme = inject(ThemeService);
  private readonly language = inject(LanguageService);
  private readonly themePreference = inject(ThemePreferenceService);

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
