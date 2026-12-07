import { Component, computed, inject, input, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';

import { LocaleService } from '@/locale/locale.service';
import type { PremadeChoice } from '@/models/Character';
import type { Ref } from '@/models/ContentPack';

/** A pack's level-1 starting character. Quick Build fills the rest once a
 *  premade is chosen. */
@Component({
  selector: 'app-character-creator-premade',
  imports: [MatButtonModule, MatFormFieldModule, MatSelectModule],
  templateUrl: './character-creator-premade.html',
  styleUrl: './character-creator-premade.scss',
})
export class CharacterCreatorPremade {
  protected readonly locale = inject(LocaleService);

  premades = input.required<PremadeChoice[]>();
  busy = input(false);
  notes = input<string[]>([]);

  premadeRequested = output<PremadeChoice>();

  readonly selectedPremade = signal('');

  readonly canUsePremade = computed(
    () => this.premades().some((entry) => entry.ref === this.selectedPremade()),
  );

  readonly selectedPremadeDetail = computed(() =>
    this.premades().find((entry) => entry.ref === this.selectedPremade()),
  );

  choosePremade(ref: Ref): void {
    this.selectedPremade.set(ref);
  }

  usePremade(): void {
    const premade = this.premades().find(
      (entry) => entry.ref === this.selectedPremade(),
    );
    if (premade === undefined) return;
    this.premadeRequested.emit(premade);
  }
}
