import { Component, computed, inject, input, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';

import { ABILITY_SCORE_MAX } from '@/characters/abilityScores';
import type { MessageRef } from '@/i18n/messages';
import { LocaleService } from '@/locale/locale.service';
import {
  abilityShortLabel as abilityShortLabelFn,
  languageLabel as languageLabelFn,
  skillLabel as skillLabelFn,
  toolLabel as toolLabelFn,
} from '@/locale/vocabulary';
import type {
  BackgroundChoice,
  CharacterAbility,
  CharacterBackgroundAsi,
  CharacterOriginFeat,
  ContentChoice,
  FeatureDetail,
} from '@/models/Character';
import type { AbilityCode } from '@/models/ContentPack';

type Translate = (message: MessageRef) => string;

type Distribution = '2/1' | '1/1/1';

/** The background, the three ability bonuses it grants, and its Origin feat.
 *  The pools come from the background the player chose; a stale pick from a
 *  previous background is the page's to clear. */
@Component({
  selector: 'app-character-creator-background',
  imports: [MatButtonModule, MatFormFieldModule, MatSelectModule],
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
  protected readonly locale = inject(LocaleService);
  private readonly t: Translate = (message) => this.locale.t(message);
  /** The three grants name rules vocabulary, so the catalogue speaks for the
   *  standard ones and a pack's own tool or language keeps its name. */
  skillLabel(choice: ContentChoice): string {
    return skillLabelFn(choice.ref, choice.name, this.t);
  }

  toolLabel(choice: ContentChoice): string {
    return toolLabelFn(choice.ref, choice.name, this.t);
  }

  languageLabel(choice: ContentChoice): string {
    return languageLabelFn(choice.ref, choice.name, this.t);
  }

  abilityShort(code: AbilityCode): string {
    return abilityShortLabelFn(code, code, this.t);
  }

  readonly warning = signal<string | null>(null);

  readonly distribution = computed<Distribution>(() => {
    const preferred = this.preferredDistribution();
    if (preferred !== null) return preferred;
    const rows = this.backgroundAsi();
    if (rows.length === 0) return '2/1';
    if (rows.length === 2) return '2/1';
    return rows.some((entry) => entry.bonus === 2) ? '2/1' : '1/1/1';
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
      if (!this.allCanTake(current.slice(0, 3), 1)) {
        this.refuse();
        return;
      }
      this.warning.set(null);
      this.preferredDistribution.set(distribution);
      this.backgroundAsiChanged.emit(
        current.slice(0, 3).map((entry) => ({ ...entry, bonus: 1 })),
      );
      return;
    }
    const selected = this.plusTwoPair(current);
    if (selected === null) {
      this.refuse();
      return;
    }
    this.warning.set(null);
    this.preferredDistribution.set(distribution);
    this.backgroundAsiChanged.emit(selected);
  }

  /** The two rows a legal +2/+1 shape can keep, preferring the current +2. */
  private plusTwoPair(
    current: readonly CharacterBackgroundAsi[],
  ): CharacterBackgroundAsi[] | null {
    const plusTwo =
      current.find((entry) => entry.bonus === 2 && this.canTakeBackgroundBonus(entry.ability, 2)) ??
      current.find((entry) => this.canTakeBackgroundBonus(entry.ability, 2));
    if (plusTwo === undefined) return null;
    const other = current.find(
      (entry) =>
        entry.ability !== plusTwo.ability &&
        this.canTakeBackgroundBonus(entry.ability, 1),
    );
    if (other === undefined) return null;
    return [
      { ability: plusTwo.ability, bonus: 2 },
      { ability: other.ability, bonus: 1 },
    ];
  }

  toggleBackgroundAbility(code: AbilityCode, checked: boolean): void {
    const current = this.backgroundAsi();
    if (!checked) {
      this.backgroundAsiChanged.emit(current.filter((entry) => entry.ability !== code));
      return;
    }
    if (current.length >= this.selectedLimit()) return;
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
    if (this.backgroundAsi().length >= this.selectedLimit()) return false;
    return this.canTakeBackgroundBonus(code, this.nextBackgroundBonus());
  }

  canUsePlusTwoDistribution(): boolean {
    const current = this.backgroundAsi();
    if (current.length === 0) return true;
    return this.plusTwoPair(current) !== null;
  }

  canUseEvenDistribution(): boolean {
    if (this.backgroundAsi().length > 3) return false;
    return this.allCanTake(this.backgroundAsi(), 1);
  }

  /** A stored or imported legacy character can carry +2/+1/+1. Keep it on
   *  screen and offer the two legal shapes instead of silently rewriting it. */
  hasLegacyDistribution(): boolean {
    const rows = this.backgroundAsi();
    return rows.length === 3 && rows.some((entry) => entry.bonus === 2);
  }

  repairAsPlusTwoOne(): void {
    const repaired = this.plusTwoPair(this.backgroundAsi());
    if (repaired === null) {
      this.refuse();
      return;
    }
    this.warning.set(null);
    this.preferredDistribution.set('2/1');
    this.backgroundAsiChanged.emit(repaired);
  }

  repairAsEven(): void {
    const rows = this.backgroundAsi();
    if (!this.allCanTake(rows, 1)) {
      this.refuse();
      return;
    }
    this.warning.set(null);
    this.preferredDistribution.set('1/1/1');
    this.backgroundAsiChanged.emit(rows.map((entry) => ({ ...entry, bonus: 1 })));
  }

  originFeat(): string | null {
    return this.originFeats()[0]?.feat ?? null;
  }

  /** The chosen Origin feat, with the rules text the pack read alongside it. */
  selectedOriginFeat(): ContentChoice | null {
    const ref = this.originFeat();
    if (ref === null) return null;
    return this.originFeatChoices().find((feat) => feat.ref === ref) ?? null;
  }

  readonly originFeatInfoOpen = signal(false);

  toggleOriginFeatInfo(): void {
    this.originFeatInfoOpen.update((open) => !open);
  }

  choseOriginFeat(ref: string | null): void {
    this.originFeatInfoOpen.set(false);
    if (ref === null) {
      this.originFeatsChanged.emit([]);
      return;
    }
    this.originFeatsChanged.emit([{ feat: ref, origin: 'background' }]);
  }

  private selectedLimit(): number {
    if (this.distribution() === '2/1') return 2;
    return 3;
  }

  private nextBackgroundBonus(): number {
    const wantsPlusTwo =
      this.distribution() === '2/1' && this.plusTwoAbility() === null;
    if (wantsPlusTwo) return 2;
    return 1;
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
      this.locale.t({
        key: 'creation.background.bonusCap',
        values: { max: ABILITY_SCORE_MAX },
      }),
    );
  }
}
