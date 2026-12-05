import { Component, computed, inject, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';

import { LocaleService } from '@/locale/locale.service';
import type { ClassChoice } from '@/models/Character';

/** The class and subclass choices come from imported content, so the selector
 *  cannot offer a class or subclass the database does not have. */
@Component({
  selector: 'app-character-creator-class-selector',
  imports: [MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule],
  templateUrl: './character-creator-class-selector.html',
  styleUrl: './character-creator-class-selector.scss',
})
export class CharacterCreatorClassSelector {
  protected readonly locale = inject(LocaleService);

  classes = input.required<ClassChoice[]>();
  /** A heading that distinguishes one class row from another. */
  heading = input('');
  /** The row can be dropped while another class remains. */
  removable = input(false);
  selected = input<string | null>(null);
  subclass = input<string | null>(null);
  /** The character's level in this class, so a subclass that unlocks later is
   *  not offered early. */
  level = input<number>(1);
  classChanged = output<ClassChoice | null>();
  subclassChanged = output<string | null>();
  levelChanged = output<number>();
  removed = output<void>();

  readonly subclasses = computed(() => {
    const chosen = this.classes().find((entry) => entry.ref === this.selected());
    if (chosen === undefined) return [];
    return chosen.subclasses.filter((entry) => entry.unlockLevel <= this.level());
  });

  readonly headingLabel = computed(() => {
    if (this.heading() !== '') return this.heading();
    return this.locale.t({ key: 'creation.class.defaultHeading' });
  });

  /** The level at which the chosen class opens its subclass, when it is not
   *  open yet. Level-1 characters have no subclass in 2024. */
  readonly subclassUnlockLevel = computed<number | null>(() => {
    const chosen = this.classes().find((entry) => entry.ref === this.selected());
    if (chosen === undefined || chosen.subclasses.length === 0) return null;
    if (this.subclasses().length > 0) return null;
    return Math.min(...chosen.subclasses.map((entry) => entry.unlockLevel));
  });

  choose(ref: string): void {
    this.classChanged.emit(this.classes().find((entry) => entry.ref === ref) ?? null);
  }

  chooseSubclass(ref: string | null): void {
    this.subclassChanged.emit(ref);
  }

  setLevel(value: string): void {
    const level = Number(value);
    if (!Number.isInteger(level) || level < 1 || level > 20) return;
    this.levelChanged.emit(level);
  }

  remove(): void {
    this.removed.emit();
  }
}
