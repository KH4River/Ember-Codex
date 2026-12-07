import { Component, computed, inject, input, output } from '@angular/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';

import { LocaleService } from '@/locale/locale.service';
import { languageLabel } from '@/locale/vocabulary';
import type { MessageKey } from '@/i18n/en';
import type { SpeciesSize } from '@/models/ContentPack';
import type {
  ContentChoice,
  GrantedSpellChoice,
  SpeciesChoice,
  SpeciesDetail,
  SpeciesVariantDetail,
} from '@/models/Character';

/** The size is a content code, not a word: the catalogue names it so the
 *  creator reads `Mediano` under a Spanish interface. */
const SIZE_NAMES: Record<SpeciesSize, MessageKey> = {
  tiny: 'size.tiny',
  small: 'size.small',
  medium: 'size.medium',
  large: 'size.large',
  huge: 'size.huge',
  gargantuan: 'size.gargantuan',
};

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
  protected readonly locale = inject(LocaleService);

  choices = input.required<SpeciesChoice[]>();
  species = input<string>('');
  variant = input<string | null>(null);
  detail = input<SpeciesDetail | null>(null);
  selectionChanged = output<SpeciesSelection>();

  readonly variants = computed(() => {
    const chosen = this.choices().find((entry) => entry.ref === this.species());
    return chosen?.variants ?? [];
  });

  sizeLabel(size: SpeciesSize): string {
    return this.locale.t({ key: SIZE_NAMES[size] });
  }

  languageName(language: ContentChoice): string {
    return languageLabel(language.ref, language.name, (message) => this.locale.t(message));
  }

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
    if (grant.grantLevel === null) {
      return this.locale.t({ key: 'creation.species.innate' });
    }
    return this.locale.t({
      key: 'creation.species.fromLevel',
      values: { level: grant.grantLevel },
    });
  }
}
