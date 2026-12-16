import { Component, computed, inject, input, signal } from '@angular/core';

import { plainFeatures } from '@/characters/creationClass';
import { proseSections, type ProseSection } from '@/characters/prose';
import { LocaleService } from '@/locale/locale.service';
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
  protected readonly locale = inject(LocaleService);

  features = input.required<FeatureDetail[]>();

  readonly plainFeatures = computed(() => plainFeatures(this.features()));

  /** One feature's rules text is open at a time; a class page is otherwise a
   *  wall of prose the player did not ask for. */
  readonly expanded = signal<string | null>(null);

  sections(description: string | null): ProseSection[] {
    return proseSections(description);
  }

  toggle(ref: string): void {
    if (this.expanded() === ref) {
      this.expanded.set(null);
      return;
    }
    this.expanded.set(ref);
  }

  isExpanded(ref: string): boolean {
    return this.expanded() === ref;
  }
}
