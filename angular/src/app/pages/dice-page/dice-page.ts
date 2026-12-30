import { Component, computed, inject, signal, type OnDestroy } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';

import { signed } from '@/characters/derive';
import {
  addCustomDie,
  addDie,
  changeModifier,
  diceRows,
  emptyFreeRoll,
  loggedRolls,
  parseSides,
  poolFormula,
  removeDie,
  rollLine,
  rollPool,
} from '@/dice/freeRoll';
import { AppMenu } from '@/components/app-menu/app-menu';
import { RollLayer } from '@/components/roll-layer/roll-layer';
import { RollTumble } from '@/components/roll-layer/roll-tumble';
import { LocaleService } from '@/locale/locale.service';

/** Dice rolled with no character. */
@Component({
  selector: 'app-dice-page',
  imports: [AppMenu, RollLayer, MatButtonModule, MatFormFieldModule, MatInputModule],
  templateUrl: './dice-page.html',
  styleUrl: './dice-page.scss',
})
export class DicePage implements OnDestroy {
  protected readonly locale = inject(LocaleService);

  protected readonly state = signal(emptyFreeRoll());
  protected readonly sidesText = signal('');
  protected readonly rows = computed(() => diceRows(this.state()));
  protected readonly formula = computed(() => poolFormula(this.state()));
  protected readonly tumble = new RollTumble();
  protected readonly logged = computed(() => loggedRolls(this.state(), this.tumble.rolling()));
  protected readonly customReady = computed(() => parseSides(this.sidesText()) !== null);

  protected readonly signed = signed;
  protected readonly rollLine = rollLine;

  add(sides: number): void {
    this.state.update((state) => addDie(state, sides));
  }

  remove(sides: number): void {
    this.state.update((state) => removeDie(state, sides));
  }

  modify(step: number): void {
    this.state.update((state) => changeModifier(state, step));
  }

  addCustom(event: Event): void {
    event.preventDefault();
    if (!this.customReady()) return;
    this.state.update((state) => addCustomDie(state, this.sidesText()));
    this.sidesText.set('');
  }

  roll(): void {
    this.state.update((state) => rollPool(state));
    this.tumble.show(this.state().history[0]);
  }

  ngOnDestroy(): void {
    this.tumble.hide();
  }
}
