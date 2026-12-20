import { Component, computed, inject, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';

import { classRowView, readClassLevel } from '@/characters/creationClass';
import { heroStartNotice } from '@/characters/creationHero';
import { ListSearch } from '@/components/list-search/list-search';
import { LocaleService } from '@/locale/locale.service';
import type { ClassChoice } from '@/models/Character';

/** The class and subclass choices come from imported content, so the selector
 *  cannot offer a class or subclass the database does not have. */
@Component({
  selector: 'app-character-creator-class-selector',
  imports: [MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, ListSearch],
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
  /** The character's total level, which a hero class's start level is measured
   *  against. */
  characterLevel = input.required<number>();
  classChanged = output<ClassChoice | null>();
  subclassChanged = output<string | null>();
  levelChanged = output<number>();
  removed = output<void>();

  private readonly row = computed(() =>
    classRowView(this.classes(), this.selected(), this.level()),
  );

  readonly subclasses = computed(() => this.row().subclasses);

  readonly headingLabel = computed(() => {
    if (this.heading() !== '') return this.heading();
    return this.locale.t({ key: 'creation.class.defaultHeading' });
  });

  readonly subclassUnlockLevel = computed(() => this.row().unlockLevel);

  readonly heroNotice = computed(() =>
    heroStartNotice(
      this.classes(),
      this.selected(),
      this.subclass(),
      this.characterLevel(),
    ),
  );

  choose(ref: string): void {
    this.classChanged.emit(this.classes().find((entry) => entry.ref === ref) ?? null);
  }

  chooseSubclass(ref: string | null): void {
    this.subclassChanged.emit(ref);
  }

  setLevel(value: string): void {
    const level = readClassLevel(value);
    if (level === null) return;
    this.levelChanged.emit(level);
  }

  remove(): void {
    this.removed.emit();
  }
}
