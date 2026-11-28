import { Component, computed, input, output, signal } from '@angular/core';

import type {
  CharacterCantrip,
  CharacterSpell,
  ClassChoice,
  ClassOptions,
  GrantedSpellChoice,
  SubclassChoice,
} from '@/models/Character';
import { buildSpellPlan } from '@/characters/spells';

export interface SpellSelection {
  spells: CharacterSpell[];
  cantrips: CharacterCantrip[];
}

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
  castingModifier = input(0);
  spells = input.required<CharacterSpell[]>();
  cantrips = input.required<CharacterCantrip[]>();
  /** The chosen subclass, when it adds spells or casting of its own. */
  subclass = input<SubclassChoice>();
  spellsChanged = output<SpellSelection>();

  readonly warning = signal<string | null>(null);

  readonly plan = computed(() =>
    buildSpellPlan(
      this.classChoice(),
      this.level(),
      this.castingModifier(),
      this.subclass(),
    ),
  );

  /** Spells the chosen subclass grants outright: always available, never part
   *  of the pickable list. */
  readonly grantedSpells = computed<GrantedSpellChoice[]>(() => {
    const subclass = this.subclass();
    if (subclass === undefined) return [];
    return subclass.grantedSpells.filter(
      (spell) => spell.grantLevel === null || spell.grantLevel <= this.level(),
    );
  });

  readonly cantripChoices = computed(() =>
    this.options().spells.filter((spell) => spell.level === 0),
  );

  readonly preparedChoices = computed(() =>
    this.options().spells.filter(
      (spell) => spell.level > 0 && spell.level <= this.plan().maxSpellLevel,
    ),
  );

  readonly classCantrips = computed(() =>
    this.cantrips().filter((entry) => entry.class === this.classChoice().ref),
  );

  readonly classSpells = computed(() =>
    this.spells().filter((entry) => entry.class === this.classChoice().ref),
  );

  readonly preparedCount = computed(
    () => this.classSpells().filter((entry) => entry.prepared).length,
  );

  hasCantrip(ref: string): boolean {
    return this.classCantrips().some((entry) => entry.spell === ref);
  }

  isPrepared(ref: string): boolean {
    return this.classSpells().some((entry) => entry.spell === ref && entry.prepared);
  }

  toggleCantrip(ref: string, checked: boolean): void {
    const current = this.cantrips();
    const owned = (entry: CharacterCantrip): boolean =>
      entry.class === this.classChoice().ref && entry.spell === ref;

    if (!checked) {
      this.warning.set(null);
      this.emitSpells(
        this.spells(),
        current.filter((entry) => !owned(entry)),
      );
      return;
    }
    if (current.some(owned)) return;
    if (this.classCantrips().length >= this.plan().cantripCap) {
      this.warning.set(
        `A ${this.classChoice().name} knows at most ${this.plan().cantripCap} cantrips. Remove one first.`,
      );
      return;
    }
    this.warning.set(null);
    this.emitSpells(this.spells(), [
      ...current,
      { spell: ref, class: this.classChoice().ref },
    ]);
  }

  toggleSpell(ref: string, prepared: boolean): void {
    const classRef = this.classChoice().ref;
    const current = this.spells();
    const owned = (entry: CharacterSpell): boolean =>
      entry.class === classRef && entry.spell === ref;

    if (!prepared) {
      this.warning.set(null);
      this.emitSpells(
        current.filter((entry) => !owned(entry)),
        this.cantrips(),
      );
      return;
    }
    if (this.isPrepared(ref)) return;
    if (this.preparedCount() >= this.plan().preparedCap) {
      this.warning.set(
        `A ${this.classChoice().name} can prepare at most ${this.plan().preparedCap} spells. Unprepare one first.`,
      );
      return;
    }
    this.warning.set(null);
    const existing = current.find(owned);
    if (existing !== undefined) {
      this.emitSpells(
        current.map((entry) => (owned(entry) ? { ...entry, prepared: true } : entry)),
        this.cantrips(),
      );
      return;
    }
    this.emitSpells(
      [...current, { spell: ref, class: classRef, prepared: true, inSpellbook: true }],
      this.cantrips(),
    );
  }

  private emitSpells(
    spells: readonly CharacterSpell[],
    cantrips: readonly CharacterCantrip[],
  ): void {
    this.spellsChanged.emit({ spells: [...spells], cantrips: [...cantrips] });
  }
}
