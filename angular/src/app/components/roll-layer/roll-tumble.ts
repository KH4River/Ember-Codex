import { signal } from '@angular/core';

import {
  randomFace,
  ROLL_TICK_MS,
  ROLL_TICKS,
  tumbles,
  type RollDie,
  type RollDisplay,
  type RollLine,
} from '@/characters/sheetDice';

/** The dice banner's state: the faces tumble for one second, then settle on
 *  what the roll already produced. The animation never changes the result. */
export class RollTumble {
  readonly display = signal<RollDisplay | null>(null);
  /** The faces currently on screen; the animation changes only these. */
  readonly shownDice = signal<RollDie[]>([]);
  /** The damage lines under the main roll, tumbling with it. */
  readonly shownExtra = signal<RollLine[]>([]);
  readonly rolling = signal(false);

  private timer: ReturnType<typeof setInterval> | null = null;
  private settled: (() => void) | null = null;

  /** `settled` writes what the tumble would answer early, once the dice stop. */
  show(display: RollDisplay, settled?: () => void): void {
    this.stop();
    this.display.set(display);
    this.tumble(display);
    this.rolling.set(true);
    this.settled = settled ?? null;
    let ticks = 0;
    this.timer = setInterval(() => {
      ticks += 1;
      if (ticks >= ROLL_TICKS) {
        this.stop();
        return;
      }
      this.tumble(display);
    }, ROLL_TICK_MS);
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    const display = this.display();
    if (display !== null) {
      this.shownDice.set(display.dice);
      this.shownExtra.set(display.extra);
    }
    this.rolling.set(false);
    const settled = this.settled;
    this.settled = null;
    if (settled !== null) settled();
  }

  hide(): void {
    this.stop();
    this.display.set(null);
    this.shownDice.set([]);
    this.shownExtra.set([]);
  }

  private tumble(display: RollDisplay): void {
    this.shownDice.set(
      display.dice.map((die) => ({ ...die, value: randomFace(die.sides, Math.random) })),
    );
    this.shownExtra.set(display.extra.map((line) => tumbles(line, Math.random)));
  }
}
