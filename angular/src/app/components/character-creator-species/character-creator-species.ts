import { Component, computed, input, output } from '@angular/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';

import type { SpeciesChoice } from '@/models/Character';

export interface SpeciesSelection {
  species: string;
  variant: string | null;
}

/** The species and its variant. The list comes from imported content; the
 *  component only chooses and reports. */
@Component({
  selector: 'app-character-creator-species',
  imports: [MatFormFieldModule, MatSelectModule],
  templateUrl: './character-creator-species.html',
  styleUrl: './character-creator-species.scss',
})
export class CharacterCreatorSpecies {
  choices = input.required<SpeciesChoice[]>();
  species = input<string>('');
  variant = input<string | null>(null);
  selectionChanged = output<SpeciesSelection>();

  readonly variants = computed(() => {
    const chosen = this.choices().find((entry) => entry.ref === this.species());
    return chosen?.variants ?? [];
  });

  choseSpecies(species: string): void {
    this.selectionChanged.emit({ species, variant: null });
  }

  choseVariant(variant: string | null): void {
    this.selectionChanged.emit({ species: this.species(), variant });
  }
}
