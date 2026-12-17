import { Component, computed, inject, input, output } from '@angular/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';

import {
  chooseSpecies,
  sizeName,
  speciesView,
  type SpeciesSelection,
} from '@/characters/creationSpecies';
import { ListSearch } from '@/components/list-search/list-search';
import { LocaleService } from '@/locale/locale.service';
import type { SpeciesSize } from '@/models/ContentPack';
import type { SpeciesChoice, SpeciesDetail } from '@/models/Character';

/** The species and its variant. The list comes from imported content; the
 *  component only chooses and reports. The detail arrives after a choice, so
 *  the traits, languages and granted spells never load with the page. */
@Component({
  selector: 'app-character-creator-species',
  imports: [MatFormFieldModule, MatSelectModule, ListSearch],
  templateUrl: './character-creator-species.html',
  styleUrl: './character-creator-species.scss',
})
export class CharacterCreatorSpecies {
  protected readonly locale = inject(LocaleService);

  choices = input.required<SpeciesChoice[]>();
  species = input<string>('');
  variant = input<string | null>(null);
  detail = input<SpeciesDetail | null>(null);
  selectionChanged = output<SpeciesSelection>();

  readonly view = computed(() =>
    speciesView(this.choices(), this.species(), this.variant(), this.detail(), (message) =>
      this.locale.t(message),
    ),
  );

  readonly variants = computed(() => this.view().variants);

  readonly grantedSpells = computed(() => this.view().grantedSpells);

  sizeLabel(size: SpeciesSize): string {
    return sizeName(size, (message) => this.locale.t(message));
  }

  choseSpecies(species: string): void {
    this.selectionChanged.emit(chooseSpecies(species));
  }

  choseVariant(variant: string | null): void {
    this.selectionChanged.emit({ species: this.species(), variant });
  }
}
