import { Component, computed, input, output } from '@angular/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';

import type {
  GrantedSpellChoice,
  SpeciesChoice,
  SpeciesDetail,
  SpeciesVariantDetail,
} from '@/models/Character';

export interface SpeciesSelection {
  species: string;
  variant: string | null;
}

/** The species and its variant. The list comes from imported content; the
 *  component only chooses and reports. The detail arrives after a choice, so
 *  the traits, languages and granted spells never load with the page. */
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
  detail = input<SpeciesDetail | null>(null);
  selectionChanged = output<SpeciesSelection>();

  readonly variants = computed(() => {
    const chosen = this.choices().find((entry) => entry.ref === this.species());
    return chosen?.variants ?? [];
  });

  readonly selectedVariant = computed<SpeciesVariantDetail | null>(() => {
    const detail = this.detail();
    if (detail === null) return null;
    return detail.variants.find((entry) => entry.ref === this.variant()) ?? null;
  });

  readonly grantedSpells = computed<GrantedSpellChoice[]>(() => {
    const detail = this.detail();
    if (detail === null) return [];
    const features = [
      ...detail.features,
      ...(this.selectedVariant()?.features ?? []),
    ];
    return features.flatMap((feature) => feature.grantedSpells);
  });

  choseSpecies(species: string): void {
    this.selectionChanged.emit({ species, variant: null });
  }

  choseVariant(variant: string | null): void {
    this.selectionChanged.emit({ species: this.species(), variant });
  }

  /** A granted spell is either innate or arrives at a class level. */
  grantLabel(grant: GrantedSpellChoice): string {
    if (grant.grantLevel === null) return 'Innate';
    return `From level ${grant.grantLevel}`;
  }
}
