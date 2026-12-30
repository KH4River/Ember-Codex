import { Component, computed, inject, input, output } from '@angular/core';

import { signed } from '@/characters/derive';
import { diceSum, spokenPair, type RollDie, type RollLine } from '@/characters/sheetDice';
import { LocaleService } from '@/locale/locale.service';

import type { RollTumble } from './roll-tumble';

/** The banner every roll of the app lands on. */
@Component({
  selector: 'app-roll-layer',
  templateUrl: './roll-layer.html',
  styleUrl: './roll-layer.scss',
})
export class RollLayer {
  protected readonly locale = inject(LocaleService);

  readonly tumble = input.required<RollTumble>();
  readonly dismiss = output();

  protected readonly rolling = computed(() => this.tumble().rolling());
  protected readonly shownDice = computed(() => this.tumble().shownDice());
  protected readonly shownExtra = computed(() => this.tumble().shownExtra());
  /** The faces as they read, so the arithmetic on screen matches the dice
   *  during the tumble and not only after it settles. */
  protected readonly shownTotal = computed(() => diceSum(this.shownDice()));
  protected readonly pairRolled = computed(() => this.shownDice().some((die) => die.kept));

  protected readonly signed = signed;

  protected lineFaces(line: RollLine): number {
    return diceSum(line.dice);
  }

  protected spokenPair(dice: readonly RollDie[]): string {
    return spokenPair(dice, (message) => this.locale.t(message));
  }
}
