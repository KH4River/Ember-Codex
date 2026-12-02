import { Component, computed, inject, input, output, signal } from '@angular/core';

import {
  ABILITY_SCORE_MAX,
  POINT_BUY_BUDGET,
  POINT_BUY_MAX,
  POINT_BUY_MIN,
  STANDARD_ARRAY,
  assignStandardArray,
  blankPointBuy,
  matchesStandardArray,
  pointBuyCost,
  pointBuySpent,
  rollAbilityScores,
} from '@/characters/abilityScores';
import { abilityModifier, effectiveAbilityScoreFor } from '@/characters/derive';
import { AbilitiesService } from '@/data/abilities.service';
import type {
  AbilityMethod,
  CharacterAbility,
  CharacterAsiBonus,
  CharacterBackgroundAsi,
} from '@/models/Character';
import type { AbilityCode } from '@/models/ContentPack';

interface MethodOption {
  readonly value: AbilityMethod;
  readonly label: string;
}

const METHOD_OPTIONS: readonly MethodOption[] = [
  { value: 'standard', label: 'Standard array' },
  { value: 'point-buy', label: 'Point buy' },
  { value: 'manual', label: 'Manual / rolled' },
];

/**
 * The six scores and the saving throws the class grants. The names are read
 * from the seeded ability table; the values live on the character the page
 * holds. The generation method decides how the values may be entered.
 */
@Component({
  selector: 'app-character-creator-abilities',
  templateUrl: './character-creator-abilities.html',
  styleUrl: './character-creator-abilities.scss',
})
export class CharacterCreatorAbilities {
  private readonly abilitiesService = inject(AbilitiesService);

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

  readonly methods = METHOD_OPTIONS;
  readonly standardArray = STANDARD_ARRAY;
  readonly pointBuyBudget = POINT_BUY_BUDGET;
  readonly pointBuyMin = POINT_BUY_MIN;
  readonly pointBuyMax = POINT_BUY_MAX;

  readonly pointBuyTotal = computed(() => {
    const spent = pointBuySpent(this.abilities().map((entry) => entry.base));
    return spent ?? 0;
  });

  readonly pointsLeft = computed(() => POINT_BUY_BUDGET - this.pointBuyTotal());

  constructor() {
    void this.load();
  }

  nameOf(code: string): string {
    return this.names()[code] ?? code;
  }

  toggle(ability: AbilityCode): void {
    if (this.expanded() === ability) {
      this.expanded.set(null);
      return;
    }
    this.expanded.set(ability);
  }

  isExpanded(ability: AbilityCode): boolean {
    return this.expanded() === ability;
  }

  explanation(ability: AbilityCode): string {
    return ABILITY_EXPLANATION[ability];
  }

  modifier(score: number): string {
    const modifier = abilityModifier(score);
    if (modifier >= 0) return `+${modifier}`;
    return `${modifier}`;
  }

  /** The editor writes the base score. The final score adds the background and
   *  ASI bonuses and is never editable here. */
  finalScore(ability: CharacterAbility): number {
    return effectiveAbilityScoreFor(
      ability.ability,
      ability.base,
      this.backgroundAsi(),
      this.asiBonuses(),
    );
  }

  backgroundBonusOf(ability: AbilityCode): number {
    return bonusOf(this.backgroundAsi(), ability);
  }

  asiBonusOf(ability: AbilityCode): number {
    return bonusOf(this.asiBonuses(), ability);
  }

  /** Fill all six scores as if each were 4d6 drop lowest. The player can still
   *  edit or reassign them. */
  roll(): void {
    const scores = rollAbilityScores();
    this.abilitiesChanged.emit(
      this.abilities().map((entry, index) => ({ ...entry, base: scores[index] ?? 10 })),
    );
  }

  setMethod(method: AbilityMethod): void {
    if (method === this.method()) return;
    this.methodChanged.emit(method);
    if (method === 'standard') this.assignStandardArray();
    if (method === 'point-buy') this.startPointBuy();
  }

  /** Manual and rolled scores are the same entry: the player types what the
   *  dice produced. A score above the cap is not a legal roll. */
  setBase(ability: CharacterAbility, value: string): void {
    const base = readManualScore(value, this.maxBaseScore(ability));
    if (base === null) return;
    this.emit(ability.ability, { base });
  }

  /** A background bonus is added to this score later, so it lowers the
   *  headroom here. Together they still stop at 20. */
  maxBaseScore(ability: CharacterAbility): number {
    const bonus = this.backgroundBonusOf(ability.ability);
    return Math.max(1, ABILITY_SCORE_MAX - bonus);
  }

  /** Each standard value is used once. Picking one that is already assigned
   *  swaps the two, so the set never changes. */
  setStandardValue(ability: CharacterAbility, value: string): void {
    const chosen = Number(value);
    if (!(STANDARD_ARRAY as readonly number[]).includes(chosen)) return;
    const current = this.abilities();
    const holder = current.find(
      (entry) => entry.ability !== ability.ability && entry.base === chosen,
    );
    const previous = ability.base;
    this.abilitiesChanged.emit(
      current.map((entry) => {
        if (entry.ability === ability.ability) return { ...entry, base: chosen };
        if (holder !== undefined && entry.ability === holder.ability) {
          return { ...entry, base: previous };
        }
        return entry;
      }),
    );
  }

  costOf(score: number): number {
    return pointBuyCost(score) ?? 0;
  }

  canRaise(ability: CharacterAbility): boolean {
    return this.canChangePointBuy(ability, ability.base + 1);
  }

  canLower(ability: CharacterAbility): boolean {
    return ability.base > POINT_BUY_MIN;
  }

  changePointBuy(ability: CharacterAbility, delta: number): void {
    const next = ability.base + delta;
    if (!this.canChangePointBuy(ability, next)) return;
    this.emit(ability.ability, { base: next });
  }

  private canChangePointBuy(ability: CharacterAbility, next: number): boolean {
    if (next < POINT_BUY_MIN || next > POINT_BUY_MAX) return false;
    if (next <= ability.base) return true;
    const current = pointBuyCost(ability.base);
    const cost = pointBuyCost(next);
    if (current === null || cost === null) return false;
    return cost - current <= this.pointsLeft();
  }

  private assignStandardArray(): void {
    const scores = this.abilities().map((entry) => entry.base);
    if (matchesStandardArray(scores)) return;
    this.abilitiesChanged.emit(assignStandardArray(this.abilities()));
  }

  private startPointBuy(): void {
    const spent = pointBuySpent(this.abilities().map((entry) => entry.base));
    if (spent !== null && spent <= POINT_BUY_BUDGET) return;
    this.abilitiesChanged.emit(blankPointBuy(this.abilities()));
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

/** An empty box or a non-integer is ignored; a value outside 1..max is
 *  pulled back to the nearest legal score rather than silently stored. */
function readManualScore(value: string, max: number): number | null {
  if (value.trim() === '') return null;
  const score = Number(value);
  if (!Number.isInteger(score)) return null;
  return Math.min(max, Math.max(1, score));
}

function bonusOf(
  bonuses: readonly { ability: AbilityCode; bonus: number }[],
  ability: AbilityCode,
): number {
  return bonuses
    .filter((entry) => entry.ability === ability)
    .reduce((sum, entry) => sum + entry.bonus, 0);
}

/** One line per ability, shown only when the player asks for it. */
const ABILITY_EXPLANATION: Record<AbilityCode, string> = {
  STR: 'Bodily power: lifting, carrying, shoving, and melee attacks with most weapons.',
  DEX: 'Agility: ranged and finesse attacks, armour class, initiative and Stealth.',
  CON: 'Endurance: hit points, endurance checks and concentration saves.',
  INT: 'Reasoning and memory: Arcana, History, Investigation and some spellcasting.',
  WIS: 'Awareness and insight: Perception, Insight, Survival and some spellcasting.',
  CHA: 'Force of personality: Deception, Intimidation, Persuasion and some spellcasting.',
};
