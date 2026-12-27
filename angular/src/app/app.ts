import { Component, afterNextRender, effect, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { MatIconRegistry } from '@angular/material/icon';

import { BootScreen } from './boot/boot-screen';
import { BootService } from './boot/boot.service';
import { RulebookStatus } from './components/rulebook-status/rulebook-status';
import { LanguageService } from './locale/language.service';
import { ThemePreferenceService } from './theme/theme-preference.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, BootScreen, RulebookStatus],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  private _matIconRegistry = inject(MatIconRegistry);
  private readonly language = inject(LanguageService);
  private readonly theme = inject(ThemePreferenceService);
  protected readonly boot = inject(BootService);

  constructor() {
    // The boot screen paints first; only then may the first-launch seed start.
    // `afterNextRender` is the one hook that runs after that paint.
    afterNextRender(() => {
      console.info('boot: loading-visible');
      void this.boot.start();
    });

    // The stored language and theme are mirrored once the database can answer,
    // so the settings table does not depend on which page the player happens
    // to visit.
    effect(() => {
      if (this.boot.status() === 'ready') {
        void this.language.init();
        void this.theme.init();
      }
    });
  }

  ngOnInit() {
    this._matIconRegistry.setDefaultFontSetClass('material-symbols-outlined');
  }
}
