import { Component, computed, input, output, signal } from '@angular/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';

import { ABILITY_SCORE_MAX } from '@/characters/abilityScores';
import type {
  BackgroundChoice,
  CharacterAbility,
  CharacterBackgroundAsi,
  CharacterOriginFeat,
  ContentChoice,
  FeatureDetail,
} from '@/models/Character';
import type { AbilityCode } from '@/models/ContentPack';

type Distribution = '2/1/1' | '1/1/1';

/** The background, the three ability bonuses it grants, and its Origin feat.
 *  The pools come from the background the player chose; a stale pick from a
 *  previous background is the page's to clear. */
@Component({
  selector: 'app-character-creator-background',
  imports: [MatFormFieldModule, MatSelectModule],
  templateUrl: './character-creator-background.html',
  styleUrl: './character-creator-background.scss',
})
export class CharacterCreatorBackground {
  backgrounds = input.required<BackgroundChoice[]>();
  background = input<string>('');
  abilities = input.required<CharacterAbility[]>();
  backgroundAbilities = input.required<AbilityCode[]>();
  originFeatChoices = input.required<ContentChoice[]>();
  backgroundAsi = input.required<CharacterBackgroundAsi[]>();
  originFeats = input.required<CharacterOriginFeat[]>();
  grantedSkills = input<ContentChoice[]>([]);
  grantedTools = input<ContentChoice[]>([]);
  features = input<FeatureDetail[]>([]);
  languages = input<ContentChoice[]>([]);

  backgroundChanged = output<string>();
  backgroundAsiChanged = output<CharacterBackgroundAsi[]>();
  originFeatsChanged = output<CharacterOriginFeat[]>();

  private readonly preferredDistribution = signal<Distribution | null>(null);
  readonly warning = signal<string | null>(null);

  readonly distribution = computed<Distribution>(() => {
    const preferred = this.preferredDistribution();
    if (preferred !== null) return preferred;
    return this.backgroundAsi().some((entry) => entry.bonus === 2) ? '2/1/1' : '1/1/1';
  });

  choseBackground(background: string): void {
    this.backgroundChanged.emit(background);
  }

  isBackgroundAbility(code: AbilityCode): boolean {
    return this.backgroundAsi().some((entry) => entry.ability === code);
  }

  plusTwoAbility(): AbilityCode | null {
    return this.backgroundAsi().find((entry) => entry.bonus === 2)?.ability ?? null;
  }

  setDistribution(distribution: Distribution): void {
    const current = this.backgroundAsi();
    if (current.length === 0) {
      this.preferredDistribution.set(distribution);
      return;
    }
    if (distribution === '1/1/1') {
      if (!this.allCanTake(current, 1)) {
        this.refuse();
        return;
      }
      this.warning.set(null);
      this.preferredDistribution.set(distribution);
      this.backgroundAsiChanged.emit(current.map((entry) => ({ ...entry, bonus: 1 })));
      return;
    }
    const plusTwo = this.pickPlusTwo(current);
    if (plusTwo === null) {
      this.refuse();
      return;
    }
    const rest = current.filter((entry) => entry.ability !== plusTwo);
    if (!this.allCanTake(rest, 1)) {
      this.refuse();
      return;
    }
    this.warning.set(null);
    this.preferredDistribution.set(distribution);
    this.backgroundAsiChanged.emit(
      current.map((entry) => ({
        ...entry,
        bonus: entry.ability === plusTwo ? 2 : 1,
      })),
    );
  }

  toggleBackgroundAbility(code: AbilityCode, checked: boolean): void {
    const current = this.backgroundAsi();
    if (!checked) {
      this.backgroundAsiChanged.emit(current.filter((entry) => entry.ability !== code));
      return;
    }
    if (current.length >= 3) return;
    const bonus = this.nextBackgroundBonus();
    if (!this.canTakeBackgroundBonus(code, bonus)) {
      this.refuse();
      return;
    }
    this.warning.set(null);
    this.backgroundAsiChanged.emit([...current, { ability: code, bonus }]);
  }

  setPlusTwo(code: AbilityCode): void {
    if (!this.canTakeBackgroundBonus(code, 2)) {
      this.refuse();
      return;
    }
    this.warning.set(null);
    this.backgroundAsiChanged.emit(
      this.backgroundAsi().map((entry) => ({
        ...entry,
        bonus: entry.ability === code ? 2 : 1,
      })),
    );
  }

  /** Disabled controls say why before the player clicks: a background bonus
   *  cannot raise a score above 20. */
  canAddBackgroundAbility(code: AbilityCode): boolean {
    if (this.isBackgroundAbility(code)) return true;
    if (this.backgroundAsi().length >= 3) return false;
    return this.canTakeBackgroundBonus(code, this.nextBackgroundBonus());
  }

  canUsePlusTwoDistribution(): boolean {
    const current = this.backgroundAsi();
    if (current.length === 0) return true;
    const plusTwo = this.pickPlusTwo(current);
    if (plusTwo === null) return false;
    return this.allCanTake(
      current.filter((entry) => entry.ability !== plusTwo),
      1,
    );
  }

  canUseEvenDistribution(): boolean {
    return this.allCanTake(this.backgroundAsi(), 1);
  }

  originFeat(): string | null {
    return this.originFeats()[0]?.feat ?? null;
  }

  choseOriginFeat(ref: string | null): void {
    if (ref === null) {
      this.originFeatsChanged.emit([]);
      return;
    }
    this.originFeatsChanged.emit([{ feat: ref, origin: 'background' }]);
  }

  private nextBackgroundBonus(): number {
    const wantsPlusTwo = this.distribution() === '2/1/1' && this.plusTwoAbility() === null;
    if (wantsPlusTwo) return 2;
    return 1;
  }

  private pickPlusTwo(current: readonly CharacterBackgroundAsi[]): AbilityCode | null {
    const chosen = this.plusTwoAbility();
    if (chosen !== null && this.canTakeBackgroundBonus(chosen, 2)) return chosen;
    for (const entry of current) {
      if (this.canTakeBackgroundBonus(entry.ability, 2)) return entry.ability;
    }
    return null;
  }

  private allCanTake(entries: readonly CharacterBackgroundAsi[], bonus: number): boolean {
    return entries.every((entry) => this.canTakeBackgroundBonus(entry.ability, bonus));
  }

  canTakeBackgroundBonus(code: AbilityCode, bonus: number): boolean {
    return this.baseScoreOf(code) + bonus <= ABILITY_SCORE_MAX;
  }

  private baseScoreOf(code: AbilityCode): number {
    return this.abilities().find((entry) => entry.ability === code)?.base ?? 10;
  }

  private refuse(): void {
    this.warning.set(
      `A background bonus cannot raise a score above ${ABILITY_SCORE_MAX}.`,
    );
  }
}
