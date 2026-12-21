import { describe, expect, it } from 'vitest';

import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { ClassChoice, SpellChoice, SubclassChoice } from '../models/Character';
import type { SpellSchool } from '../models/ContentPack';
import {
  spellSearch,
  spellStepView,
  toggleSpell,
  toggleCantrip,
  togglePrepared,
  type SpellStepInputs,
} from './creationSpells';

const t = (message: MessageRef): string => translate(EN, message);

const wizardChoice = {
  ref: 'pack/wizard',
  name: 'Wizard',
  spellSlots: [{ level: 1, slotLevel: 1, count: 2 }],
  cantripCounts: [{ level: 1, count: 2 }],
  preparedCounts: [{ level: 1, maxPrepared: 1 }],
  features: [{ choices: [{ kind: 'spellbook' }] }],
} as unknown as ClassChoice;

const spell = (ref: string, level: number) => ({ ref, name: ref, level } as SpellChoice);

const inputs: SpellStepInputs = {
  classChoice: wizardChoice,
  level: 1,
  subclass: undefined,
  options: {
    feats: [],
    weapons: [],
    spells: [
      spell('pack/a', 0),
      spell('pack/b', 0),
      spell('pack/c', 0),
      spell('pack/booked', 1),
      spell('pack/unbooked', 1),
      spell('pack/high', 9),
    ],
  },
  spells: [],
  cantrips: [],
  bookSpells: ['pack/booked'],
};

const atCap: SpellStepInputs = {
  ...inputs,
  cantrips: [
    { spell: 'pack/a', class: 'pack/wizard' },
    { spell: 'pack/b', class: 'pack/wizard' },
  ],
};

const rowOf = (from: SpellStepInputs, ref: string) =>
  spellStepView(from)
    .groups.flatMap((group) => group.rows)
    .find((row) => row.spell.ref === ref);

describe('creationSpells', () => {
  it('splits the list and leaves out levels the class cannot cast', () => {
    const view = spellStepView(inputs);

    expect(view.cantrips.map((row) => row.spell.ref)).toEqual(['pack/a', 'pack/b', 'pack/c']);
    expect(view.groups.map((group) => [group.level, group.rows.length])).toEqual([[1, 2]]);
    expect(view.book.map((entry) => entry.ref)).toEqual(['pack/booked']);
    expect([view.cantripCount, view.preparedCount]).toEqual([0, 0]);
  });

  it('warns at the cantrip cap and unticks freely', () => {
    expect(toggleCantrip(atCap, 'pack/c', true, t)).toEqual({
      warning: expect.stringContaining('2'),
    });
    expect(spellStepView(atCap).cantrips.map((row) => row.disabled)).toEqual([false, false, true]);
    expect(toggleCantrip(atCap, 'pack/a', false, t)).toEqual({
      change: { spells: [], cantrips: [{ spell: 'pack/b', class: 'pack/wizard' }] },
    });
    expect(toggleCantrip(atCap, 'pack/a', true, t)).toBeNull();
  });

  it('refuses a spell the book does not hold', () => {
    expect(togglePrepared(inputs, 'pack/unbooked', true, t)).toHaveProperty('warning');
    expect(rowOf(inputs, 'pack/unbooked')).toMatchObject({ disabled: true, notInBook: true });
  });

  it('marks a prepared book spell, then stops at the cap', () => {
    const picked = {
      spell: 'pack/booked',
      class: 'pack/wizard',
      prepared: true,
      inSpellbook: true,
    };
    expect(togglePrepared(inputs, 'pack/booked', true, t)).toEqual({
      change: { spells: [picked], cantrips: [] },
    });

    const full = { ...inputs, spells: [picked], bookSpells: ['pack/booked', 'pack/unbooked'] };
    expect(togglePrepared(full, 'pack/booked', true, t)).toBeNull();
    expect(togglePrepared(full, 'pack/unbooked', true, t)).toHaveProperty('warning');
  });

  it('lists what the subclass grants by this level', () => {
    const subclass = {
      grantedSpells: [
        { spell: 'pack/now', grantLevel: null },
        { spell: 'pack/later', grantLevel: 3 },
      ],
    } as unknown as SubclassChoice;

    expect(spellStepView({ ...inputs, subclass }).granted.map((grant) => grant.spell)).toEqual([
      'pack/now',
    ]);
  });

  it('locks a spell that cannot be taken away', () => {
    const prepared = { spell: 'pack/booked', class: 'pack/wizard', prepared: true };
    const spells = [{ ...prepared, inSpellbook: true }];
    const kept = ['pack/booked', 'pack/a'];

    expect(rowOf({ ...inputs, spells }, 'pack/booked')?.disabled).toBe(false);
    expect(rowOf({ ...inputs, spells, kept }, 'pack/booked')?.disabled).toBe(true);
    const cantrips = spellStepView({ ...atCap, kept }).cantrips;
    expect(cantrips.find((row) => row.spell.ref === 'pack/a')?.disabled).toBe(true);
  });

  it('searches every level and dims what the class cannot take yet', () => {
    const all = spellSearch(inputs, { query: '', levels: [], schools: [] });
    const high = all.rows.find((row) => row.spell.ref === 'pack/high');

    expect(all.rows).toHaveLength(6);
    expect(all.levels).toEqual([0, 1, 9]);
    expect(high?.disabled).toBe(true);
    expect(all.rows.find((row) => row.spell.ref === 'pack/booked')?.disabled).toBe(false);
  });

  it('narrows a search by text, level and school together', () => {
    const list = [
      { ref: 'x/fire', name: 'Fire Bolt', level: 0, school: 'evocation' },
      { ref: 'x/ball', name: 'Fireball', level: 3, school: 'evocation' },
      { ref: 'x/fog', name: 'Fog Cloud', level: 1, school: 'conjuration' },
    ] as SpellChoice[];
    const from = { ...inputs, options: { ...inputs.options, spells: list } };
    const names = (query: string, levels: number[], schools: SpellSchool[]) =>
      spellSearch(from, { query, levels, schools }).rows.map((row) => row.spell.name);

    expect(names(' fire ', [], [])).toEqual(['Fire Bolt', 'Fireball']);
    expect(names('', [1, 3], ['evocation'])).toEqual(['Fireball']);
    expect(spellSearch(from, { query: '', levels: [], schools: [] }).schools).toEqual([
      'conjuration',
      'evocation',
    ]);
  });

  it('ticks a cantrip against the cantrips and any other spell against the prepared', () => {
    expect(toggleSpell(inputs, spell('pack/a', 0), true, t)).toEqual(
      toggleCantrip(inputs, 'pack/a', true, t)
    );
    expect(toggleSpell(inputs, spell('pack/booked', 1), true, t)).toEqual(
      togglePrepared(inputs, 'pack/booked', true, t)
    );
  });

  it('shows a spell a feature grants as ticked and locked', () => {
    const granted: SpellStepInputs = {
      ...inputs,
      spells: [
        {
          spell: 'pack/booked',
          class: 'pack/wizard',
          prepared: true,
          inSpellbook: false,
          granted: true,
        },
      ],
      cantrips: [{ spell: 'pack/c', class: 'pack/wizard', granted: true }],
    };

    expect(rowOf(granted, 'pack/booked')).toMatchObject({ checked: true, disabled: true });
    expect(spellStepView(granted).cantrips[2]).toMatchObject({ checked: true, disabled: true });
    expect([spellStepView(granted).cantripCount, spellStepView(granted).preparedCount]).toEqual([
      0, 0,
    ]);
  });
});
