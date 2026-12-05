import { Component, inject, input, output } from '@angular/core';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';

import { LocaleService } from '@/locale/locale.service';
import { CharacterCreationRules } from '@/models/Character';

@Component({
  selector: 'app-character-creator-rules',
  // No MatSelectModule: the privacy dropdown was removed, and MatSelect
  // pulls the CDK overlay/listbox machinery into the initial bundle for
  // nothing. Re-add it alongside a mat-select if one is ever needed.
  imports: [MatButtonToggleModule, MatSlideToggleModule],
  templateUrl: './character-creator-rules.html',
  styleUrl: './character-creator-rules.scss',
})
export class CharacterCreatorRules {
  protected readonly locale = inject(LocaleService);

  rules = input.required<CharacterCreationRules>();
  /** The overrides exist only for a stored character, so a new one does not
   *  show a field it has nothing to put in. */
  editing = input(true);
  ruleUpdated = output<CharacterCreationRules>();

  updateRule(
    field: keyof CharacterCreationRules,
    value: CharacterCreationRules[keyof CharacterCreationRules]
  ) {
    this.ruleUpdated.emit({
      ...this.rules(),
      [field]: value,
    });
  }

  /** An empty field clears the override, so the sheet goes back to its own
   *  derivation. A negative or non-numeric entry is ignored. */
  updateNumber(
    field: 'armourClassOverride' | 'speedOverride',
    value: string
  ) {
    if (value.trim() === '') {
      this.ruleUpdated.emit({ ...this.rules(), [field]: undefined });
      return;
    }
    const number = Number(value);
    if (!Number.isFinite(number) || number < 0) return;
    this.ruleUpdated.emit({ ...this.rules(), [field]: Math.floor(number) });
  }
}
