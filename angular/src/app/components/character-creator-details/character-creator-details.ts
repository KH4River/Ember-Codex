import { Component, input, output } from '@angular/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';

import type {
  CharacterBackgroundAsi,
  CharacterCondition,
  CharacterItem,
  CharacterOriginFeat,
  CharacterSkill,
  CharacterTool,
  ContentChoice,
  CreationContent,
} from '@/models/Character';
import type { AbilityCode } from '@/models/ContentPack';

/** The steps after origin and class: background bonuses, the Origin feat,
 *  proficiencies, carried items and conditions. Every list is optional at
 *  creation, so an empty choice is a character with no rows there. */
@Component({
  selector: 'app-character-creator-details',
  imports: [MatFormFieldModule, MatSelectModule],
  templateUrl: './character-creator-details.html',
  styleUrl: './character-creator-details.scss',
})
export class CharacterCreatorDetails {
  content = input.required<CreationContent>();
  backgroundAbilities = input.required<AbilityCode[]>();
  originFeatChoices = input.required<ContentChoice[]>();
  backgroundAsi = input.required<CharacterBackgroundAsi[]>();
  originFeats = input.required<CharacterOriginFeat[]>();
  skills = input.required<CharacterSkill[]>();
  tools = input.required<CharacterTool[]>();
  items = input.required<CharacterItem[]>();
  conditions = input.required<CharacterCondition[]>();

  backgroundAsiChanged = output<CharacterBackgroundAsi[]>();
  originFeatsChanged = output<CharacterOriginFeat[]>();
  skillsChanged = output<CharacterSkill[]>();
  toolsChanged = output<CharacterTool[]>();
  itemsChanged = output<CharacterItem[]>();
  conditionsChanged = output<CharacterCondition[]>();

  isBackgroundAbility(code: AbilityCode): boolean {
    return this.backgroundAsi().some((entry) => entry.ability === code);
  }

  bonusFor(code: AbilityCode): number {
    return this.backgroundAsi().find((entry) => entry.ability === code)?.bonus ?? 1;
  }

  toggleBackgroundAbility(code: AbilityCode, checked: boolean): void {
    const current = this.backgroundAsi();
    if (!checked) {
      this.backgroundAsiChanged.emit(current.filter((entry) => entry.ability !== code));
      return;
    }
    if (current.length >= 3) return;
    this.backgroundAsiChanged.emit([...current, { ability: code, bonus: 1 }]);
  }

  setBackgroundBonus(code: AbilityCode, value: string): void {
    const bonus = Number(value);
    if (bonus !== 1 && bonus !== 2) return;
    const current = this.backgroundAsi();
    const anotherTwo = current.some(
      (entry) => entry.ability !== code && entry.bonus === 2,
    );
    if (bonus === 2 && anotherTwo) return;
    this.backgroundAsiChanged.emit(
      current.map((entry) => (entry.ability === code ? { ...entry, bonus } : entry)),
    );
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

  isSkill(ref: string): boolean {
    return this.skills().some((entry) => entry.skill === ref);
  }

  toggleSkill(ref: string, checked: boolean): void {
    const current = this.skills();
    if (checked) {
      this.skillsChanged.emit([...current, { skill: ref, proficient: true }]);
      return;
    }
    this.skillsChanged.emit(current.filter((entry) => entry.skill !== ref));
  }

  isTool(ref: string): boolean {
    return this.tools().some((entry) => entry.tool === ref);
  }

  toggleTool(ref: string, checked: boolean): void {
    const current = this.tools();
    if (checked) {
      this.toolsChanged.emit([...current, { tool: ref, proficient: true }]);
      return;
    }
    this.toolsChanged.emit(current.filter((entry) => entry.tool !== ref));
  }

  itemQuantity(ref: string): number {
    return this.items().find((entry) => entry.item === ref)?.quantity ?? 0;
  }

  setItemQuantity(ref: string, value: string): void {
    const quantity = Number(value);
    if (!Number.isInteger(quantity)) return;
    const current = this.items();
    if (quantity < 1) {
      this.itemsChanged.emit(current.filter((entry) => entry.item !== ref));
      return;
    }
    const existing = current.find((entry) => entry.item === ref);
    if (existing === undefined) {
      this.itemsChanged.emit([...current, { item: ref, quantity, equipped: false, attuned: false }]);
      return;
    }
    this.itemsChanged.emit(
      current.map((entry) => (entry.item === ref ? { ...entry, quantity } : entry)),
    );
  }

  isCondition(ref: string): boolean {
    return this.conditions().some((entry) => entry.condition === ref);
  }

  toggleCondition(ref: string, checked: boolean): void {
    const current = this.conditions();
    if (checked) {
      this.conditionsChanged.emit([
        ...current,
        { condition: ref, remainingRounds: null, severity: 1 },
      ]);
      return;
    }
    this.conditionsChanged.emit(current.filter((entry) => entry.condition !== ref));
  }
}
