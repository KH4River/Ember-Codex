import { Component, computed, input } from '@angular/core';

import type { FeatureDetail } from '@/models/Character';

/** A class feature's rules text, including the prepared-spell change cadence
 *  that differs by class. Features carrying a choice are rendered by the
 *  picker, so this leaves them out and the two never print one twice. */
@Component({
  selector: 'app-character-creator-class-features',
  templateUrl: './character-creator-class-features.html',
  styleUrl: './character-creator-class-features.scss',
})
export class CharacterCreatorClassFeatures {
  features = input.required<FeatureDetail[]>();

  readonly plainFeatures = computed(() =>
    this.features().filter((feature) => (feature.choices ?? []).length === 0),
  );
}
