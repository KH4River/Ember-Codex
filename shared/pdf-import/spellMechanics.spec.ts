import { describe, expect, it } from 'vitest';

import { readSpellMechanics } from './spellMechanics';

const read = (description: string, level = 1) => readSpellMechanics(description, level);

describe('readSpellMechanics', () => {
  it('maps a save and one damage', () => {
    const { values, notes } = read(
      'Each creature makes a Dexterity saving throw, taking 8d6 Fire damage.');
    expect(values).toEqual({
      save: { ability: 'DEX' }, damage: [{ dice: '8d6', type: 'fire' }],
      damageTypes: [{ damageType: 'fire', selection: 'fixed', delivery: 'cast' }],
    });
    expect(notes).toEqual([]);
  });

  it('maps a spell attack', () => {
    expect(read('Make a ranged spell attack.').values).toEqual({ attack: { bonus: 0 } });
  });

  it('leaves a doubtful mechanic empty and says so', () => {
    const two = read('It deals 2d8 Cold damage and 1d6 Acid damage.');
    expect(two.values.damage).toBeUndefined();
    expect(two.notes).toEqual([{ kind: 'unmapped-mechanic', field: 'damage' }]);
    const scaled = read(
      'It deals 1d6 Fire damage.\n\nCantrip Upgrade. The damage is 2d6 Fire damage at level 5.');
    expect(scaled.values.damage).toEqual([{ dice: '1d6', type: 'fire' }]);
    expect(scaled.notes).toEqual([{ kind: 'unmapped-mechanic', field: 'scaling' }]);
  });

  it('will not pick among damage it cannot state exactly', () => {
    for (const text of ['It deals 3d4 + 3 Force damage.', 'It deals 1d8 Acid, Cold, or Fire damage.',
      'It deals 2d6 damage of a type you choose.']) {
      const result = read(text);
      expect(result.values).toEqual({});
      expect(result.notes).toEqual([{ kind: 'unmapped-mechanic', field: 'damage' }]);
    }
  });

  it('notes a mechanic the text names when none was read', () => {
    const missed = (text: string) => read(text).notes.map((n) => `${n.field}:${n.kind}`);
    expect(missed('The target gains a bonus to saving throws.')).toEqual(['save:unmapped-mechanic']);
    expect(missed('It deals extra Necrotic damage.')).toEqual(['damage:unmapped-mechanic']);
    expect(missed('Your spell attack reaches further.')).toEqual(['attack:unmapped-mechanic']);
    expect(missed('A lantern floats beside you.')).toEqual([]);
  });

  it('notes two different saves and any healing', () => {
    const result = read(
      'Make a Wisdom saving throw, then a Charisma saving throw. The target regains 2d4 Hit Points.');
    expect(result.values).toEqual({});
    expect(result.notes.map((n) => n.field)).toEqual(['save', 'heal']);
  });

  it.each(['restoring 70 Hit Points', 'You gain 5 Temporary Hit Points'])('notes healing put as "%s"', (text) => {
    expect(read(text).notes).toEqual([{ kind: 'unmapped-mechanic', field: 'heal' }]);
  });

  it('grows damage by the slot used', () => {
    const { values, notes } = read(
      'It deals 6d6 Fire damage.\n\nUsing a Higher-Level Spell Slot. The damage increases by 1d6 for each spell slot level above 7.', 7);
    expect(values.scaling).toEqual([
      { level: 8, damage: [{ dice: '7d6', type: 'fire' }] },
      { level: 9, damage: [{ dice: '8d6', type: 'fire' }] },
    ]);
    expect(notes).toEqual([]);
  });

  it('grows a cantrip by character level', () => {
    const { values, notes } = read(
      'It deals 1d8 Cold damage.\n\nCantrip Upgrade. The damage increases by 1d8 when you reach levels 5 (2d8), 11 (3d8), and 17 (4d8).', 0);
    expect(values.scaling?.map((row) => [row.level, row.damage?.[0]?.dice]))
      .toEqual([[5, '2d8'], [11, '3d8'], [17, '4d8']]);
    expect(notes).toEqual([]);
  });

  it('leaves other damage scaling unread, and other upgrades to the prose', () => {
    const upgrade = (sentence: string) =>
      read(`It deals 2d6 Fire damage.\n\nUsing a Higher-Level Spell Slot. ${sentence}`);
    for (const sentence of ['The damage increases by 1d8 for each spell slot level above 1.',
      'The damage increases by 1d6 for each spell slot level above 2.',
      'The damage increases by 1d6 for each spell slot level above 1. It also burns longer.']) {
      expect(upgrade(sentence).values.scaling).toBeUndefined();
      expect(upgrade(sentence).notes).toEqual([{ kind: 'unmapped-mechanic', field: 'scaling' }]);
    }
    expect(upgrade('You can target one additional creature.').notes).toEqual([]);
  });
});
