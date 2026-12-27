import { Component, computed, inject, input, output, signal } from '@angular/core';

import {
  featureChoiceGroups,
  toggleFeatureChoice,
  type ChoiceInputs,
  type ChoiceRow,
} from '@/characters/creationFeatureChoices';
import type { MessageRef } from '@/i18n/messages';
import { LocaleService } from '@/locale/locale.service';
import type { CharacterFeatureChoice, FeatureDetail } from '@/models/Character';
import type { Ref } from '@/models/ContentPack';

type Translate = (message: MessageRef) => string;

/** One control per feature-declared choice. An open pool uses the installed
 *  content for its kind, so a pack that says "any skill" still gets a list the
 *  player can answer; a kind this version does not know is shown as its text. */
@Component({
  selector: 'app-character-creator-feature-choices',
  templateUrl: './character-creator-feature-choices.html',
  styleUrl: './character-creator-feature-choices.scss',
})
export class CharacterCreatorFeatureChoices {
  protected readonly locale = inject(LocaleService);
  private readonly t: Translate = (message) => this.locale.t(message);

  /** Off where the rules text is already on screen beside the picks. */
  describe = input(true);

  inputs = input.required<ChoiceInputs>();

  choicesChanged = output<CharacterFeatureChoice[]>();

  /** One option's text is open at a time; the picker is a scan, not a wall of
   *  prose. */
  readonly expanded = signal<string | null>(null);

  readonly groups = computed(() => featureChoiceGroups(this.inputs(), this.t));

  toggle(
    feature: FeatureDetail,
    key: string,
    row: Pick<ChoiceRow, 'kind' | 'ref' | 'pickNo'>,
    checked: boolean,
  ): void {
    const next = toggleFeatureChoice(
      this.inputs(),
      feature.ref,
      key,
      row.kind,
      row.ref,
      checked,
      row.pickNo,
    );
    if (next !== null) this.choicesChanged.emit(next);
  }

  toggleRow(feature: Ref, key: string, target: string): void {
    const open = rowKey(feature, key, target);
    if (this.expanded() === open) {
      this.expanded.set(null);
      return;
    }
    this.expanded.set(open);
  }

  isOpen(feature: Ref, key: string, target: string): boolean {
    return this.expanded() === rowKey(feature, key, target);
  }
}

function rowKey(feature: Ref, key: string, target: string): string {
  return `${feature}|${key}|${target}`;
}
