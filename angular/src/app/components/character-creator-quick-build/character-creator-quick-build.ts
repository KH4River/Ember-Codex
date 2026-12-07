import { Component, computed, inject, input, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';

import { LocaleService } from '@/locale/locale.service';
import type { ClassChoice, SpeciesChoice } from '@/models/Character';
import type { Ref } from '@/models/ContentPack';

/** The player's own choices for a generated character. Class and species are
 *  never randomized: Quick Build and Randomize both keep them. */
export interface QuickBuildChoice {
  classRef: Ref;
  speciesRef: Ref;
  /** A premade pins these; Quick Build and Randomize leave them unset. */
  backgroundRef?: Ref | null;
  variantRef?: Ref | null;
}

/** A small entry point for the quick-build mode. The result is ordinary page
 *  state, so the player can review and change every step before saving. */
@Component({
  selector: 'app-character-creator-quick-build',
  imports: [MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule],
  templateUrl: './character-creator-quick-build.html',
  styleUrl: './character-creator-quick-build.scss',
})
export class CharacterCreatorQuickBuild {
  protected readonly locale = inject(LocaleService);

  classes = input.required<ClassChoice[]>();
  species = input.required<SpeciesChoice[]>();
  name = input<string>('');
  busy = input(false);
  notes = input<string[]>([]);

  nameChanged = output<string>();
  buildRequested = output<QuickBuildChoice>();
  randomizeRequested = output<QuickBuildChoice>();

  readonly selectedClass = signal('');
  readonly selectedSpecies = signal('');

  readonly canBuild = computed(
    () =>
      this.name().trim() !== '' &&
      this.selectedClass() !== '' &&
      this.selectedSpecies() !== '',
  );

  updateName(value: string): void {
    this.nameChanged.emit(value);
  }

  chooseClass(ref: Ref): void {
    this.selectedClass.set(ref);
  }

  chooseSpecies(ref: Ref): void {
    this.selectedSpecies.set(ref);
  }

  build(): void {
    if (!this.canBuild()) return;
    this.buildRequested.emit(this.choice());
  }

  randomize(): void {
    if (!this.canBuild()) return;
    this.randomizeRequested.emit(this.choice());
  }

  private choice(): QuickBuildChoice {
    return {
      classRef: this.selectedClass(),
      speciesRef: this.selectedSpecies(),
    };
  }
}
