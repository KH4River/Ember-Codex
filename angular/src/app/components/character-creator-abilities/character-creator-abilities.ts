import { Component, inject, input, output, signal } from '@angular/core';

import { AbilitiesService } from '@/data/abilities.service';
import type { CharacterAbility } from '@/models/Character';

/**
 * The six scores and their saving-throw proficiency. The names are read from
 * the seeded ability table; the values live on the character the page holds.
 */
@Component({
  selector: 'app-character-creator-abilities',
  templateUrl: './character-creator-abilities.html',
  styleUrl: './character-creator-abilities.scss',
})
export class CharacterCreatorAbilities {
  private readonly abilitiesService = inject(AbilitiesService);

  abilities = input.required<CharacterAbility[]>();
  abilitiesChanged = output<CharacterAbility[]>();

  readonly names = signal<Record<string, string>>({});
  readonly error = signal<string | null>(null);

  constructor() {
    void this.load();
  }

  nameOf(code: string): string {
    return this.names()[code] ?? code;
  }

  setBase(ability: CharacterAbility, value: string): void {
    const base = Number(value);
    if (!Number.isInteger(base)) return;
    this.emit(ability.ability, { base });
  }

  setProficient(ability: CharacterAbility, event: Event): void {
    const target = event.target as HTMLInputElement;
    this.emit(ability.ability, { proficient: target.checked });
  }

  private emit(ability: CharacterAbility['ability'], change: Partial<CharacterAbility>): void {
    this.abilitiesChanged.emit(
      this.abilities().map((entry) =>
        entry.ability === ability ? { ...entry, ...change } : entry,
      ),
    );
  }

  private async load(): Promise<void> {
    try {
      const abilities = await this.abilitiesService.list();
      const names: Record<string, string> = {};
      for (const ability of abilities) names[ability.code] = ability.name;
      this.names.set(names);
    } catch (cause) {
      this.error.set(cause instanceof Error ? cause.message : 'Database unavailable');
    }
  }
}
