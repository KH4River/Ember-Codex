import { Component, computed, inject, input, linkedSignal } from '@angular/core';

import { proseSections } from '@/characters/prose';
import { LocaleService } from '@/locale/locale.service';
import type { FeatureDetail } from '@/models/Character';

/** What the class gives: every feature by name, and the rules text of the one
 *  pressed, including the prepared-spell change cadence that differs by class. */
@Component({
  selector: 'app-character-creator-class-features',
  templateUrl: './character-creator-class-features.html',
  styleUrl: './character-creator-class-features.scss',
})
export class CharacterCreatorClassFeatures {
  protected readonly locale = inject(LocaleService);

  features = input.required<FeatureDetail[]>();

  private readonly picked = linkedSignal<FeatureDetail[], string>({
    source: this.features,
    computation: (features, previous) => {
      if (features.some((feature) => feature.ref === previous?.value)) return previous!.value;
      return features[0]?.ref ?? '';
    },
  });
  protected readonly selected = computed(() =>
    this.features().find((feature) => feature.ref === this.picked()),
  );
  protected readonly sections = computed(() => proseSections(this.selected()?.description ?? null));

  protected press(ref: string): void {
    this.picked.set(ref);
  }
}
