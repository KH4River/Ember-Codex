import { Component, inject, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';

import { LocaleService } from '@/locale/locale.service';

/** How a new character enters the creation page. Step by step is the ordinary
 *  tabbed flow; the other two produce a level-1 character first. */
export type CreationMode = 'step-by-step' | 'quick-build' | 'premade';

/** The first step of a new character: pick a starting point before any of the
 *  creation tabs appear. */
@Component({
  selector: 'app-character-creator-start',
  imports: [MatButtonModule],
  templateUrl: './character-creator-start.html',
  styleUrl: './character-creator-start.scss',
})
export class CharacterCreatorStart {
  protected readonly locale = inject(LocaleService);

  hasPremades = input(false);

  modeChosen = output<CreationMode>();

  choose(mode: CreationMode): void {
    if (mode === 'premade' && !this.hasPremades()) return;
    this.modeChosen.emit(mode);
  }
}
