import { describe, expect, it } from 'vitest';

import { readSpellMechanics } from './spellMechanics';

describe('readSpellMechanics', () => {
  it('maps a save and one damage', () => {
    const { values, notes } = readSpellMechanics(
      'Each creature makes a Dexterity saving throw, taking 8d6 Fire damage.');
    expect(values).toEqual({
      save: { ability: 'DEX' }, damage: [{ dice: '8d6', type: 'fire' }],
      damageTypes: [{ damageType: 'fire', selection: 'fixed', delivery: 'cast' }],
    });
    expect(notes).toEqual([]);
  });

  it('maps a spell attack', () => {
    expect(readSpellMechanics('Make a ranged spell attack.').values).toEqual({ attack: { bonus: 0 } });
  });

  it('leaves a doubtful mechanic empty and says so', () => {
    const two = readSpellMechanics('It deals 2d8 Cold damage and 1d6 Acid damage.');
    expect(two.values.damage).toBeUndefined();
    expect(two.notes).toEqual([{ kind: 'unmapped-mechanic', field: 'damage' }]);
    const scaled = readSpellMechanics(
      'It deals 1d6 Fire damage.\n\nCantrip Upgrade. The damage is 2d6 Fire damage at level 5.');
    expect(scaled.values.damage).toEqual([{ dice: '1d6', type: 'fire' }]);
    expect(scaled.notes).toEqual([{ kind: 'unmapped-mechanic', field: 'scaling' }]);
  });

  it('will not pick among damage it cannot state exactly', () => {
    for (const text of ['It deals 3d4 + 3 Force damage.', 'It deals 1d8 Acid, Cold, or Fire damage.',
      'It deals 2d6 damage of a type you choose.']) {
      const result = readSpellMechanics(text);
      expect(result.values).toEqual({});
      expect(result.notes).toEqual([{ kind: 'unmapped-mechanic', field: 'damage' }]);
    }
  });

  it('notes a mechanic the text names when none was read', () => {
    const missed = (text: string) => readSpellMechanics(text).notes.map((n) => `${n.field}:${n.kind}`);
    expect(missed('The target gains a bonus to saving throws.')).toEqual(['save:unmapped-mechanic']);
    expect(missed('It deals extra Necrotic damage.')).toEqual(['damage:unmapped-mechanic']);
    expect(missed('Your spell attack reaches further.')).toEqual(['attack:unmapped-mechanic']);
    expect(missed('A lantern floats beside you.')).toEqual([]);
  });

  it('notes two different saves and any healing', () => {
    const result = readSpellMechanics(
      'Make a Wisdom saving throw, then a Charisma saving throw. The target regains 2d4 Hit Points.');
    expect(result.values).toEqual({});
    expect(result.notes.map((n) => n.field)).toEqual(['save', 'heal']);
  });
});
