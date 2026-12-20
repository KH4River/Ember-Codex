import { Component, computed, inject, input, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';

import { canQuickBuild, type QuickBuildChoice } from '@/characters/quickBuild';
import { ListSearch } from '@/components/list-search/list-search';
import { LocaleService } from '@/locale/locale.service';
import type { ClassChoice, SpeciesChoice } from '@/models/Character';
import type { Ref } from '@/models/ContentPack';

/** A small entry point for the quick-build mode. The result is ordinary page
 *  state, so the player can review and change every step before saving. */
@Component({
  selector: 'app-character-creator-quick-build',
  imports: [MatButtonModule, MatFormFieldModule, MatInputModule, ListSearch],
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

  readonly canBuild = computed(() => canQuickBuild(this.name(), this.choice()));

  readonly groups = computed(() => [
    {
      label: 'creation.quick.class' as const,
      entries: this.classes(),
      picked: this.selectedClass(),
      pick: (ref: Ref) => this.chooseClass(ref),
    },
    {
      label: 'creation.quick.species' as const,
      entries: this.species(),
      picked: this.selectedSpecies(),
      pick: (ref: Ref) => this.chooseSpecies(ref),
    },
  ]);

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
