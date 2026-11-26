import { Component, computed, input, output } from '@angular/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';

import type { ClassChoice } from '@/models/Character';

/** The class and subclass choices come from imported content, so the selector
 *  cannot offer a class or subclass the database does not have. */
@Component({
  selector: 'app-character-creator-class-selector',
  imports: [MatFormFieldModule, MatSelectModule],
  templateUrl: './character-creator-class-selector.html',
  styleUrl: './character-creator-class-selector.scss',
})
export class CharacterCreatorClassSelector {
  classes = input.required<ClassChoice[]>();
  selected = input<string | null>(null);
  subclass = input<string | null>(null);
  /** The character's level in this class, so a subclass that unlocks later is
   *  not offered early. */
  level = input<number>(1);
  classChanged = output<ClassChoice | null>();
  subclassChanged = output<string | null>();

  readonly subclasses = computed(() => {
    const chosen = this.classes().find((entry) => entry.ref === this.selected());
    if (chosen === undefined) return [];
    return chosen.subclasses.filter((entry) => entry.unlockLevel <= this.level());
  });

  choose(ref: string): void {
    this.classChanged.emit(this.classes().find((entry) => entry.ref === ref) ?? null);
  }

  chooseSubclass(ref: string | null): void {
    this.subclassChanged.emit(ref);
  }
}
