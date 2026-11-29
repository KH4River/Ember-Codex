import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';

import { CharactersService } from '@/characters/characters.service';
import {
  abilityModifier,
  concentrationSaveDc,
  durationToRounds,
  nextRound,
  nextTurn,
  rollD20,
  rollDice,
  tickEffects,
} from '@/characters/combat';
import { effectiveAbilityScore } from '@/characters/derive';
import type { SheetData } from '@/models/Sheet';
import type { CharacterRollLogEntry } from '@/models/Character';
import type { AbilityCode } from '@/models/ContentPack';

/** The local sheet. It rolls what the content declares and tracks the state a
 *  player would otherwise keep on paper; it never decides whether an attack
 *  hits or whether a reaction is legal. */
@Component({
  selector: 'app-character-sheet-page',
  imports: [MatButtonModule, RouterLink],
  templateUrl: './character-sheet-page.html',
  styleUrl: './character-sheet-page.scss',
})
export class CharacterSheetPage implements OnInit {
  private readonly characters = inject(CharactersService);
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  readonly uuid = input.required<string>();
  readonly sheet = signal<SheetData | null>(null);
  readonly problems = signal<string[]>([]);
  readonly notice = signal<string | null>(null);
  readonly damageAmount = signal(0);

  readonly character = computed(() => this.sheet()?.character ?? null);

  constructor() {}

  ngOnInit(): void {
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      const sheet = await this.characters.loadSheet(this.uuid());
      if (sheet === null) {
        this.problems.set([`no character with uuid "${this.uuid()}" is stored`]);
        return;
      }
      this.sheet.set(sheet);
    } catch (error) {
      this.problems.set([messageOf(error)]);
    }
  }

  // ---- resources ----

  resourceMax(resource: SheetData['resources'][number]): number | null {
    if (resource.maxOverride !== null) return resource.maxOverride;
    const character = this.character();
    if (character === null) return null;
    const level = character.classes.reduce((sum, entry) => sum + entry.level, 0);
    let total = 0;
    for (const term of resource.terms) {
      if (term.kind === 'manual') return null;
      const multiplier = term.multiplier ?? 1;
      if (term.kind === 'constant') total += (term.amount ?? 0) * multiplier;
      if (term.kind === 'character_level') total += level * multiplier;
      if (term.kind === 'half_level') total += Math.floor(level / 2) * multiplier;
      if (term.kind === 'proficiency_bonus') {
        total += (2 + Math.floor((level - 1) / 4)) * multiplier;
      }
      if (term.kind === 'class_level') {
        const classLevel = character.classes.find(
          (entry) => term.class === undefined || entry.class === term.class,
        )?.level ?? 0;
        total += classLevel * multiplier;
      }
      if (term.kind === 'ability_modifier' && term.ability !== undefined) {
        total += abilityModifier(effectiveAbilityScore(character, term.ability)) * multiplier;
      }
    }
    return Math.max(0, total);
  }

  resourceRemaining(resource: SheetData['resources'][number]): string {
    const max = this.resourceMax(resource);
    if (max === null) return `${resource.spent} spent`;
    return `${max - resource.spent}/${max}`;
  }

  spend(resource: SheetData['resources'][number], amount: number): void {
    this.update((sheet) => ({
      ...sheet,
      resources: sheet.resources.map((entry) =>
        entry.ref === resource.ref
          ? { ...entry, spent: Math.max(0, entry.spent + amount) }
          : entry,
      ),
    }));
  }

  regain(resource: SheetData['resources'][number], amount: number): void {
    this.spend(resource, -amount);
  }

  // ---- turn and rest ----

  endTurn(): void {
    this.update((sheet) => {
      const ticked = tickEffects(sheet.activeEffects, 'turn_end');
      const endedConcentration = this.endsConcentration(ticked.expired, sheet);
      return {
        ...sheet,
        activeEffects: ticked.remaining,
        concentration: endedConcentration ? null : sheet.concentration,
        combat: nextTurn(sheet.combat),
        rollLog: this.appendLogs(
          sheet.rollLog,
          ticked.expired.map((effect) => logEntry(`Ended: ${effect.name}`, 'other')),
        ),
      };
    });
  }

  startTurn(): void {
    this.update((sheet) => {
      const ticked = tickEffects(sheet.activeEffects, 'turn_start');
      const endedConcentration = this.endsConcentration(ticked.expired, sheet);
      return {
        ...sheet,
        activeEffects: ticked.remaining,
        concentration: endedConcentration ? null : sheet.concentration,
        rollLog: this.appendLogs(
          sheet.rollLog,
          ticked.expired.map((effect) => logEntry(`Ended: ${effect.name}`, 'other')),
        ),
      };
    });
  }

  newRound(): void {
    this.update((sheet) => ({ ...sheet, combat: nextRound(sheet.combat) }));
  }

  private endsConcentration(
    expired: { concentration: boolean; name: string }[],
    sheet: SheetData,
  ): boolean {
    if (sheet.concentration === null) return false;
    return expired.some(
      (effect) => effect.concentration && effect.name === sheet.concentration?.name,
    );
  }

  shortRest(): void {
    this.update((sheet) => ({
      ...sheet,
      character: {
        ...sheet.character,
        rests: {
          ...sheet.character.rests,
          short: sheet.character.rests.short + 1,
        },
      },
      resources: sheet.resources.map((resource) => ({
        ...resource,
        spent: recovered(resource, 'short_rest'),
        shortRestGeneration: resource.shortRestGeneration + 1,
      })),
      uses: sheet.uses.map((use) => ({
        ...use,
        shortRestGeneration: use.shortRestGeneration + 1,
      })),
      spellSlots: sheet.spellSlots.map((slot) =>
        slot.pool === 'pact'
          ? { ...slot, spent: 0, shortRestGeneration: slot.shortRestGeneration + 1 }
          : slot,
      ),
    }));
  }

  longRest(): void {
    this.update((sheet) => ({
      ...sheet,
      character: {
        ...sheet.character,
        rests: {
          ...sheet.character.rests,
          long: sheet.character.rests.long + 1,
        },
        hp: {
          ...sheet.character.hp,
          current: sheet.character.hp.max,
          temp: 0,
        },
      },
      resources: sheet.resources.map((resource) => ({
        ...resource,
        spent: recovered(resource, 'long_rest'),
        longRestGeneration: resource.longRestGeneration + 1,
      })),
      uses: sheet.uses.map((use) => ({
        ...use,
        usesSpent: 0,
        longRestGeneration: use.longRestGeneration + 1,
      })),
      spellSlots: sheet.spellSlots.map((slot) => ({
        ...slot,
        spent: 0,
        longRestGeneration: slot.longRestGeneration + 1,
      })),
      concentration: null,
      activeEffects: sheet.activeEffects.filter(
        (effect) =>
          effect.durationKind !== 'until_rest' && effect.durationKind !== 'rounds',
      ),
      rollLog: this.appendLogs(sheet.rollLog, [logEntry('Long rest', 'other')]),
    }));
  }

  // ---- concentration ----

  endConcentration(): void {
    this.update((sheet) => ({
      ...sheet,
      concentration: null,
      rollLog: this.appendLogs(
        sheet.rollLog,
        sheet.concentration === null
          ? []
          : [logEntry(`Ended concentration: ${sheet.concentration.name}`, 'other')],
      ),
    }));
  }

  // ---- hit points ----

  setDamage(value: string): void {
    const amount = Number(value);
    if (Number.isFinite(amount) && amount >= 0) this.damageAmount.set(Math.floor(amount));
  }

  takeDamage(): void {
    const amount = this.damageAmount();
    if (amount <= 0) return;
    this.update((sheet) => this.applyDamage(sheet, amount));
  }

  heal(): void {
    const amount = this.damageAmount();
    if (amount <= 0) return;
    this.update((sheet) => ({
      ...sheet,
      character: {
        ...sheet.character,
        hp: {
          ...sheet.character.hp,
          current: Math.min(
            sheet.character.hp.max,
            sheet.character.hp.current + amount,
          ),
        },
      },
    }));
  }

  private applyDamage(sheet: SheetData, amount: number): SheetData {
    const hp = sheet.character.hp;
    const temp = Math.max(0, hp.temp - amount);
    const overflow = Math.max(0, amount - hp.temp);
    const current = Math.max(0, hp.current - overflow);
    const character = sheet.character;
    let concentration = sheet.concentration;
    const logs: CharacterRollLogEntry[] = [logEntry(`Damage: ${amount}`, 'other')];

    if (concentration !== null) {
      const dc = concentrationSaveDc(amount);
      const ability: AbilityCode = 'CON';
      const save = rollD20(this.saveModifier(character, ability));
      logs.push({
        ...logEntry(`Concentration save (DC ${dc})`, 'save'),
        formula: 'd20',
        total: save.total,
        detail: `CON ${save.total >= dc ? 'success' : 'failure'}`,
      });
      if (save.total < dc) {
        logs.push(logEntry(`Concentration broken: ${concentration.name}`, 'other'));
        concentration = null;
      }
    }

    return {
      ...sheet,
      character: { ...character, hp: { ...hp, temp, current } },
      concentration,
      rollLog: this.appendLogs(sheet.rollLog, logs),
    };
  }

  saveModifier(character: SheetData['character'], ability: AbilityCode): number {
    const entry = character.abilities.find((row) => row.ability === ability);
    const modifier = abilityModifier(effectiveAbilityScore(character, ability));
    return entry?.proficient === true ? modifier + this.proficiencyBonus(character) : modifier;
  }

  proficiencyBonus(character: SheetData['character']): number {
    const level = character.classes.reduce((sum, entry) => sum + entry.level, 0);
    return 2 + Math.floor((level - 1) / 4);
  }

  // ---- actions and rolls ----

  rollStep(action: SheetData['actions'][number], step: SheetData['actions'][number]['steps'][number]): void {
    const character = this.character();
    if (character === null) return;
    const entry = this.rollFor(character, action, step);
    if (entry === null) return;
    this.update((sheet) => ({
      ...sheet,
      rollLog: this.appendLogs(sheet.rollLog, [entry]),
    }));
  }

  private rollFor(
    character: SheetData['character'],
    action: SheetData['actions'][number],
    step: SheetData['actions'][number]['steps'][number],
  ): CharacterRollLogEntry | null {
    if (step.kind === 'note') {
      return logEntry(`${action.name}: ${step.label}`, 'other');
    }
    if (step.kind === 'attack') {
      const modifier =
        step.ability === null ? step.bonus : this.saveModifier(character, step.ability) + step.bonus;
      const roll = rollD20(modifier);
      return {
        ...logEntry(`${action.name} attack`, 'attack'),
        formula: 'd20',
        total: roll.total,
        detail: roll.natural === 20 ? 'natural 20' : roll.natural === 1 ? 'natural 1' : null,
      };
    }
    if (step.kind === 'save' || step.kind === 'check') {
      const modifier = step.ability === null ? step.bonus : this.saveModifier(character, step.ability);
      const roll = rollD20(modifier);
      return {
        ...logEntry(`${action.name} ${step.kind}`, step.kind === 'save' ? 'save' : 'check'),
        formula: 'd20',
        total: roll.total,
        detail: step.dc === null ? null : `DC ${step.dc}`,
      };
    }
    if (step.kind === 'damage' || step.kind === 'heal') {
      if (step.dice === null) return null;
      const roll = rollDice(step.dice);
      if (roll === null) return null;
      return {
        ...logEntry(`${action.name} ${step.kind}`, 'damage'),
        formula: step.dice,
        total: roll.total,
        detail: roll.dice.join(', '),
      };
    }
    if (step.kind === 'spend' || step.kind === 'regain') {
      return logEntry(`${action.name}: ${step.label}`, 'other');
    }
    if (step.kind === 'apply_effect') {
      return logEntry(`${action.name}: ${step.label}`, 'other');
    }
    return null;
  }

  durationOf(step: SheetData['actions'][number]['steps'][number]): number | null {
    if (step.duration === null) return null;
    return durationToRounds(step.duration);
  }

  // ---- save ----

  private update(update: (sheet: SheetData) => SheetData): void {
    const current = this.sheet();
    if (current === null) return;
    const next = update(current);
    this.sheet.set(next);
    this.scheduleSave(next);
  }

  private scheduleSave(sheet: SheetData): void {
    if (this.saveTimer !== null) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.characters
        .saveCombatState(this.uuid(), {
          hp: sheet.character.hp,
          inspiration: sheet.character.inspiration,
          rests: sheet.character.rests,
          resources: sheet.resources.map((resource) => ({
            resource: resource.ref,
            spent: resource.spent,
            maxOverride: resource.maxOverride,
            shortRestGeneration: resource.shortRestGeneration,
            longRestGeneration: resource.longRestGeneration,
          })),
          activeEffects: sheet.activeEffects,
          concentration: sheet.concentration,
          combat: sheet.combat,
          conditions: sheet.conditions,
          uses: sheet.uses,
          spellSlots: sheet.spellSlots,
          rollLog: sheet.rollLog,
        })
        .catch((error) => this.problems.set([messageOf(error)]));
    }, 400);
  }

  private appendLogs(
    log: readonly CharacterRollLogEntry[],
    entries: readonly CharacterRollLogEntry[],
  ): CharacterRollLogEntry[] {
    return [...log, ...entries].slice(-200);
  }
}

function recovered(
  resource: SheetData['resources'][number],
  event: 'short_rest' | 'long_rest',
): number {
  const recovery = resource.recovery.find((entry) => entry.event === event);
  if (recovery === undefined) return resource.spent;
  if (recovery.amount === undefined) return 0;
  return Math.max(0, resource.spent - recovery.amount);
}

function logEntry(
  label: string,
  kind: CharacterRollLogEntry['kind'],
): CharacterRollLogEntry {
  return {
    id: 0,
    createdAt: new Date().toISOString(),
    label,
    kind,
    formula: null,
    total: null,
    detail: null,
    seed: null,
    sourceName: null,
  };
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return 'the sheet could not be saved';
}
