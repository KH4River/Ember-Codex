import { Component, input, output } from '@angular/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';

import type { ClassChoice } from '@/models/Character';

/** The class choices come from imported content, so the selector cannot offer
 *  a class the database does not have. */
@Component({
  selector: 'app-character-creator-class-selector',
  imports: [MatFormFieldModule, MatSelectModule],
  templateUrl: './character-creator-class-selector.html',
  styleUrl: './character-creator-class-selector.scss',
})
export class CharacterCreatorClassSelector {
  classes = input.required<ClassChoice[]>();
  selected = input<string | null>(null);
  classChanged = output<ClassChoice | null>();

  choose(ref: string): void {
    this.classChanged.emit(this.classes().find((entry) => entry.ref === ref) ?? null);
  }
}
