import { Component, computed, inject, input, output, signal } from '@angular/core';

import type {
  CharacterCantrip,
  CharacterSpell,
  ClassChoice,
  ClassOptions,
  GrantedSpellChoice,
  SpellChoice,
  SubclassChoice,
} from '@/models/Character';
import { proseSections, type ProseSection } from '@/characters/prose';
import { buildSpellPlan } from '@/characters/spells';
import { LocaleService } from '@/locale/locale.service';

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
  spells = input.required<CharacterSpell[]>();
  cantrips = input.required<CharacterCantrip[]>();
  /** The chosen subclass, when it adds spells or casting of its own. */
  subclass = input<SubclassChoice>();
  /** The spells the class's spellbook picks name. Empty for a class without a
   *  book. */
  bookSpells = input<readonly string[]>([]);
  spellsChanged = output<SpellSelection>();

  protected readonly locale = inject(LocaleService);

  readonly warning = signal<string | null>(null);

  /** One description is open at a time; the list is dense and the text is long.
   *  A spell can sit in the book and the prepared list, so the group is part of
   *  the key. */
  readonly expanded = signal<string | null>(null);

  readonly plan = computed(() =>
    buildSpellPlan(this.classChoice(), this.level(), this.subclass()),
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

  /** One group per spell level, so the preparation list reads like the sheet's
   *  Spells tab instead of one flat run of levels. */
  readonly preparedGroups = computed(() => {
    const groups = new Map<number, SpellChoice[]>();
    for (const spell of this.preparedChoices()) {
      const rows = groups.get(spell.level) ?? [];
      rows.push(spell);
      groups.set(spell.level, rows);
    }
    return [...groups.entries()]
      .sort(([left], [right]) => left - right)
      .map(([level, spells]) => ({ level, spells }));
  });

  /** The book is chosen on the class step, so this is a read-only view of it. */
  readonly bookChoices = computed(() => {
    const book = new Set(this.bookSpells());
    return this.preparedChoices().filter((spell) => book.has(spell.ref));
  });

  readonly classCantrips = computed(() =>
    this.cantrips().filter(
      (entry) => entry.class === this.classChoice().ref && entry.granted !== true,
    ),
  );

  readonly classSpells = computed(() =>
    this.spells().filter(
      (entry) => entry.class === this.classChoice().ref && entry.granted !== true,
    ),
  );

  readonly preparedCount = computed(
    () => this.classSpells().filter((entry) => entry.prepared).length,
  );

  hasCantrip(ref: string): boolean {
    return this.classCantrips().some((entry) => entry.spell === ref);
  }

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

  isPrepared(ref: string): boolean {
    return this.classSpells().some((entry) => entry.spell === ref && entry.prepared);
  }

  inBook(ref: string): boolean {
    return this.bookSpells().includes(ref);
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
        this.locale.t({
          key: 'creation.spells.cantripCap',
          values: {
            class: this.classChoice().name,
            cap: this.plan().cantripCap,
          },
        }),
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
    if (this.plan().spellbook && !this.inBook(ref)) {
      this.warning.set(
        this.locale.t({
          key: 'creation.spells.notInBook',
          values: {
            spell: this.spellName(ref),
            class: this.classChoice().name,
          },
        }),
      );
      return;
    }
    if (this.preparedCount() >= this.plan().preparedCap) {
      this.warning.set(
        this.locale.t({
          key: 'creation.spells.preparedCap',
          values: {
            class: this.classChoice().name,
            cap: this.plan().preparedCap,
          },
        }),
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
      [
        ...current,
        {
          spell: ref,
          class: classRef,
          prepared: true,
          inSpellbook: this.plan().spellbook,
        },
      ],
      this.cantrips(),
    );
  }

  private spellName(ref: string): string {
    return this.options().spells.find((spell) => spell.ref === ref)?.name ?? ref;
  }

  private emitSpells(
    spells: readonly CharacterSpell[],
    cantrips: readonly CharacterCantrip[],
  ): void {
    this.spellsChanged.emit({ spells: [...spells], cantrips: [...cantrips] });
  }
}
