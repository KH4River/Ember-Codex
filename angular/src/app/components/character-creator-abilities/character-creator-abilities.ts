import { Component, computed, inject, input, output, signal } from '@angular/core';

import {
  POINT_BUY_BUDGET,
  POINT_BUY_MAX,
  POINT_BUY_MIN,
  STANDARD_ARRAY,
} from '@/characters/abilityScores';
import {
  ABILITY_METHODS,
  abilityCards,
  manualScore,
  modifierText,
  pointBuyStep,
  pointBuyTally,
  rolledScores,
  scoresForMethod,
  standardScore,
} from '@/characters/creationAbilities';
import { effectiveAbilityScoreFor } from '@/characters/derive';
import { AbilitiesService } from '@/data/abilities.service';
import type { MessageRef } from '@/i18n/messages';
import { LocaleService } from '@/locale/locale.service';
import type {
  AbilityMethod,
  CharacterAbility,
  CharacterAsiBonus,
  CharacterBackgroundAsi,
} from '@/models/Character';
import type { AbilityCode } from '@/models/ContentPack';

/**
 * The six scores and the saving throws the class grants. The ability codes are
 * closed vocabulary, so the catalogue names them; the values live on the
 * character the page holds. The generation method decides how the values may
 * be entered.
 */
@Component({
  selector: 'app-character-creator-abilities',
  templateUrl: './character-creator-abilities.html',
  styleUrl: './character-creator-abilities.scss',
})
export class CharacterCreatorAbilities {
  private readonly abilitiesService = inject(AbilitiesService);
  protected readonly locale = inject(LocaleService);
  private readonly t = (message: MessageRef): string => this.locale.t(message);

  abilities = input.required<CharacterAbility[]>();
  backgroundAsi = input<CharacterBackgroundAsi[]>([]);
  asiBonuses = input<CharacterAsiBonus[]>([]);
  method = input<AbilityMethod>('manual');
  abilitiesChanged = output<CharacterAbility[]>();
  methodChanged = output<AbilityMethod>();

  readonly names = signal<Record<string, string>>({});
  readonly error = signal<string | null>(null);
  /** One ability's explanation is open at a time; the card itself stays
   *  readable on a phone when the prose is folded away. */
  readonly expanded = signal<AbilityCode | null>(null);

  readonly methods = ABILITY_METHODS;
  readonly standardArray = STANDARD_ARRAY;
  readonly pointBuyBudget = POINT_BUY_BUDGET;

  readonly pointBuy = computed(() => pointBuyTally(this.abilities()));

  readonly cards = computed(() =>
    abilityCards(
      {
        abilities: this.abilities(),
        backgroundAsi: this.backgroundAsi(),
        asiBonuses: this.asiBonuses(),
      },
      this.names(),
      this.t,
    ),
  );

  constructor() {
    void this.load();
  }

  toggle(ability: AbilityCode): void {
    if (this.expanded() === ability) {
      this.expanded.set(null);
      return;
    }
    this.expanded.set(ability);
  }

  modifier(score: number): string {
    return modifierText(score);
  }

  finalScore(ability: CharacterAbility): number {
    return effectiveAbilityScoreFor(
      ability.ability,
      ability.base,
      this.backgroundAsi(),
      this.asiBonuses(),
    );
  }

  backgroundBonusOf(ability: AbilityCode): number {
    return this.cardOf(ability)?.backgroundBonus ?? 0;
  }

  asiBonusOf(ability: AbilityCode): number {
    return this.cardOf(ability)?.asiBonus ?? 0;
  }

  /** Fill all six scores as if each were 4d6 drop lowest. The player can still
   *  edit or reassign them. */
  roll(): void {
    this.abilitiesChanged.emit(rolledScores(this.abilities()));
  }

  setMethod(method: AbilityMethod): void {
    if (method === this.method()) return;
    this.methodChanged.emit(method);
    this.emit(scoresForMethod(this.abilities(), method));
  }

  /** Manual and rolled scores are the same entry: the player types what the
   *  dice produced. */
  setBase(ability: Pick<CharacterAbility, 'ability'>, value: string): void {
    this.emit(manualScore(this.abilities(), this.backgroundAsi(), ability.ability, value));
  }

  setStandardValue(ability: Pick<CharacterAbility, 'ability'>, value: string): void {
    this.emit(standardScore(this.abilities(), ability.ability, value));
  }

  changePointBuy(ability: Pick<CharacterAbility, 'ability'>, delta: 1 | -1): void {
    this.emit(pointBuyStep(this.abilities(), ability.ability, delta));
  }

  private cardOf(ability: AbilityCode) {
    return this.cards().find((card) => card.ability === ability);
  }

  private emit(abilities: CharacterAbility[] | null): void {
    if (abilities !== null) this.abilitiesChanged.emit(abilities);
  }

  private async load(): Promise<void> {
    try {
      const abilities = await this.abilitiesService.list();
      const names: Record<string, string> = {};
      for (const ability of abilities) names[ability.code] = ability.name;
      this.names.set(names);
    } catch (cause) {
      this.error.set(
        cause instanceof Error
          ? cause.message
          : this.locale.t({ key: 'creation.abilities.databaseUnavailable' }),
      );
    }
  }
}
