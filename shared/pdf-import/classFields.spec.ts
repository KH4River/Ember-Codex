import { describe, expect, it } from 'vitest';

import { readTableFields, readTraits } from './classFields';
import type { Line } from './types';

const lines = (...texts: string[]): Line[] => texts.map((text) => ({ text, page: 1, indent: false, size: 9.5 }));
const skills = ['arcana', 'animal-handling', 'history', 'perception'];

describe('readTraits', () => {
  const read = readTraits(lines(
    'Primary Ability Strength',
    'Hit Point Die D10 per Lamplighter level',
    'Saving Throw Strength and Constitution',
    'Proficiencies',
    'Skill Proficiencies Choose 2: Animal',
    'Handling, History, or Percep-',
    'tion',
    'Weapon Proficiencies Simple and Martial weapons',
    'Armor Training Light and Medium armor and',
    'Shields',
    'Starting Equipment Choose A or B: (A) Heavy Crossbow',
  ), skills);

  it('reads the hit die, saving throws and training', () => {
    expect(read.values).toEqual({
      hitDie: 10,
      savingThrows: ['STR', 'CON'],
      skillChoice: { choose: 2, from: ['srd-5.2.1/animal-handling', 'srd-5.2.1/history', 'srd-5.2.1/perception'] },
      weaponCategories: ['simple_melee', 'simple_ranged', 'martial_melee', 'martial_ranged'],
      armourTypes: ['light', 'medium', 'shield'],
    });
    expect(read.notes).toEqual([]);
  });

  it('reads a hit die whose 1 a scan took for an l', () => {
    expect(readTraits(lines('Hit Point Die Dl2 per level'), skills).values.hitDie).toBe(12);
  });

  it('takes every skill when any may be chosen', () => {
    const any = readTraits(lines('Skill Proficiencies Choose any 3 skills'), skills);
    expect(any.values.skillChoice!.from).toHaveLength(4);
  });

  it('notes what it cannot find', () => {
    expect(readTraits(lines('Armor Training None'), skills).notes.map((note) => note.field))
      .toEqual(['hitDie', 'savingThrows', 'skillChoice', 'weaponCategories']);
  });
});

const column = (name: string, ...values: string[]) =>
  ({ name, values: Array.from({ length: 20 }, (_, i) => values[i] ?? values.at(-1)!) });

describe('readTableFields', () => {
  const features = Array.from({ length: 20 }, () => '—');
  features[3] = 'Ability Score Improvement';
  features[18] = 'Epic Boon';

  it('reads cantrips, prepared spells and slots of a full caster', () => {
    const slots = ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((name) => column(name, name === '1' ? '2' : '—', '1'));
    const read = readTableFields({
      columns: [column('Cantrips', '3'), column('Prepared Spells', '4', '5'), ...slots], features, used: new Set(),
    });
    expect(read.castingProgression).toBe('full');
    expect(read.slotRecovery).toBe('long_rest');
    expect(read.cantripCounts![0]).toEqual({ level: 1, cantrips: 3 });
    expect(read.preparedCounts![1]).toEqual({ level: 2, maxPrepared: 5 });
    expect(read.spellSlots![0]).toEqual({ level: 1, slotLevel: 1, slotCount: 2 });
    expect(read.spellSlots!.filter((slot) => slot.level === 1)).toHaveLength(1);
  });

  it('reads pact slots from their count and level columns', () => {
    const read = readTableFields({
      columns: [column('Spell Slots', '1', '2'), column('Slot Level', '1', '2')], features, used: new Set(),
    });
    expect(read.castingProgression).toBe('pact');
    expect(read.slotRecovery).toBe('short_rest');
    expect(read.spellSlots![1]).toEqual({ level: 2, slotLevel: 2, slotCount: 2 });
  });

  it('opens a weapon mastery at each level its column rises', () => {
    const read = readTableFields({
      columns: [column('Weapon Mastery', '3', '3', '3', '4')], features, used: new Set(),
    });
    expect(read.grants!.filter((grant) => grant.kind === 'weapon_mastery'))
      .toEqual([{ level: 1, kind: 'weapon_mastery', opens: 3 }, { level: 4, kind: 'weapon_mastery', opens: 1 }]);
  });

  it('reads the feat levels of a class that casts nothing', () => {
    const read = readTableFields({ columns: [], features, used: new Set() });
    expect(read).toEqual({
      castingProgression: 'none',
      slotRecovery: null,
      grants: [{ level: 4, kind: 'asi_or_feat', opens: 1 }, { level: 19, kind: 'epic_boon', opens: 1 }],
    });
  });
});
