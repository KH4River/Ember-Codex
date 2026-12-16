import { Component, computed, inject, input, output, signal } from '@angular/core';

import type {
  CharacterCantrip,
  CharacterSpell,
  ClassChoice,
  ClassOptions,
  SubclassChoice,
} from '@/models/Character';
import {
  spellStepView,
  toggleCantrip,
  togglePrepared,
  type SpellStepInputs,
} from '@/characters/creationSpells';
import type { StepResult } from '@/characters/creationStep';
import { proseSections, type ProseSection } from '@/characters/prose';
import type { SpellSelection } from '@/characters/spells';
import type { MessageRef } from '@/i18n/messages';
import { LocaleService } from '@/locale/locale.service';

/** The class's cantrips, prepared spells and slots. The list is the class's own
 *  spell list, capped by the level's table values. Slots are read-only in
 *  creation: spending them belongs to the sheet. */
@Component({
  selector: 'app-character-creator-spells',
  templateUrl: './character-creator-spells.html',
  styleUrl: './character-creator-spells.scss',
})
export class CharacterCreatorSpells {
  classChoice = input.required<ClassChoice>();
  level = input.required<number>();
  options = input<ClassOptions>({ feats: [], spells: [], weapons: [] });
  spells = input.required<CharacterSpell[]>();
  cantrips = input.required<CharacterCantrip[]>();
  /** The chosen subclass, when it adds spells or casting of its own. */
  subclass = input<SubclassChoice>();
  /** The spells the class's spellbook picks name. Empty for a class without a
   *  book. */
  bookSpells = input<readonly string[]>([]);
  /** Spells the character already has and cannot drop here. */
  kept = input<readonly string[]>([]);
  spellsChanged = output<SpellSelection>();

  protected readonly locale = inject(LocaleService);

  readonly warning = signal<string | null>(null);

  /** One description is open at a time; the list is dense and the text is long.
   *  A spell can sit in the book and the prepared list, so the group is part of
   *  the key. */
  readonly expanded = signal<string | null>(null);

  private readonly inputs = computed<SpellStepInputs>(() => ({
    classChoice: this.classChoice(),
    level: this.level(),
    subclass: this.subclass(),
    options: this.options(),
    spells: this.spells(),
    cantrips: this.cantrips(),
    bookSpells: this.bookSpells(),
    kept: this.kept(),
  }));

  readonly view = computed(() => spellStepView(this.inputs()));

  private readonly t = (message: MessageRef): string => this.locale.t(message);

  sections(description: string | null): ProseSection[] {
    return proseSections(description);
  }

  toggle(group: string, ref: string): void {
    const key = `${group}:${ref}`;
    if (this.expanded() === key) {
      this.expanded.set(null);
      return;
    }
    this.expanded.set(key);
  }

  isExpanded(group: string, ref: string): boolean {
    return this.expanded() === `${group}:${ref}`;
  }

  toggleCantrip(ref: string, checked: boolean): void {
    this.apply(toggleCantrip(this.inputs(), ref, checked, this.t));
  }

  toggleSpell(ref: string, prepared: boolean): void {
    this.apply(togglePrepared(this.inputs(), ref, prepared, this.t));
  }

  private apply(result: StepResult<SpellSelection>): void {
    if (result === null) return;
    if ('warning' in result) {
      this.warning.set(result.warning);
      return;
    }
    this.warning.set(null);
    this.spellsChanged.emit(result.change);
  }
}
