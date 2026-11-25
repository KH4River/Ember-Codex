import { Component, computed, input, output } from '@angular/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';

import type { OriginChoices } from '@/models/Character';

export interface OriginSelection {
  species: string;
  variant: string | null;
  background: string;
}

/** Species, its variant and the background. The lists come from imported
 *  content; the component only chooses and reports. */
@Component({
  selector: 'app-character-creator-origin',
  imports: [MatFormFieldModule, MatSelectModule],
  templateUrl: './character-creator-origin.html',
  styleUrl: './character-creator-origin.scss',
})
export class CharacterCreatorOrigin {
  choices = input.required<OriginChoices>();
  species = input<string>('');
  variant = input<string | null>(null);
  background = input<string>('');
  selectionChanged = output<OriginSelection>();

  readonly variants = computed(() => {
    const chosen = this.choices().species.find((entry) => entry.ref === this.species());
    return chosen?.variants ?? [];
  });

  choseSpecies(species: string): void {
    this.selectionChanged.emit({ species, variant: null, background: this.background() });
  }

  choseVariant(variant: string | null): void {
    this.selectionChanged.emit({
      species: this.species(),
      variant,
      background: this.background(),
    });
  }

  choseBackground(background: string): void {
    this.selectionChanged.emit({
      species: this.species(),
      variant: this.variant(),
      background,
    });
  }
}
