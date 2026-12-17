import { Component, inject, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';

import { LocaleService } from '@/locale/locale.service';
import type { PremadeChoice } from '@/models/Character';

/** A pack's level-1 starting character. Quick Build fills the rest once a
 *  premade is chosen. */
@Component({
  selector: 'app-character-creator-premade',
  imports: [MatButtonModule],
  templateUrl: './character-creator-premade.html',
  styleUrl: './character-creator-premade.scss',
})
export class CharacterCreatorPremade {
  protected readonly locale = inject(LocaleService);

  premades = input.required<PremadeChoice[]>();
  busy = input(false);
  notes = input<string[]>([]);

  premadeRequested = output<PremadeChoice>();
}
