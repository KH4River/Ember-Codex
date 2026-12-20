import { Component, computed, inject, input, output } from '@angular/core';

import {
  conditionRows,
  identityWith,
  languageRows,
  toggleCondition,
  toggleLanguage,
} from '@/characters/creationDetails';
import type { MessageRef } from '@/i18n/messages';
import { LocaleService } from '@/locale/locale.service';
import type {
  CharacterCondition,
  CharacterIdentity,
  CharacterLanguage,
  CreationContent,
} from '@/models/Character';

type Translate = (message: MessageRef) => string;

type IdentityField = keyof CharacterIdentity;

/** The step after equipment: the languages the player adds, the narrative
 *  identity fields, and any conditions the character starts with. */
@Component({
  selector: 'app-character-creator-details',
  templateUrl: './character-creator-details.html',
  styleUrl: './character-creator-details.scss',
})
export class CharacterCreatorDetails {
  protected readonly locale = inject(LocaleService);
  private readonly t: Translate = (message) => this.locale.t(message);

  content = input.required<CreationContent>();
  languages = input.required<CharacterLanguage[]>();
  identity = input.required<CharacterIdentity>();
  conditions = input.required<CharacterCondition[]>();

  languagesChanged = output<CharacterLanguage[]>();
  identityChanged = output<CharacterIdentity>();
  conditionsChanged = output<CharacterCondition[]>();

  readonly languageView = computed(() =>
    languageRows(this.content().languages, this.languages(), this.t),
  );

  readonly conditionView = computed(() =>
    conditionRows(this.content().conditions, this.conditions(), this.t),
  );

  toggleCondition(ref: string, checked: boolean): void {
    this.conditionsChanged.emit(toggleCondition(this.conditions(), ref, checked));
  }

  toggleLanguage(ref: string, checked: boolean): void {
    const next = toggleLanguage(this.languages(), ref, checked);
    if (next !== null) this.languagesChanged.emit(next);
  }

  setIdentity(field: IdentityField, value: string): void {
    this.identityChanged.emit(identityWith(this.identity(), field, value));
  }
}
