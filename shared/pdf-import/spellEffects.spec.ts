import { describe, expect, it } from 'vitest';

import { readSpellMechanics } from './spellMechanics';

const read = (description: string) => readSpellMechanics(description, 3);
const noted = (description: string) => read(description).notes.map((note) => note.field);

describe('spell effects', () => {
  it('reads advantage on saves as an effect, not as a forced save', () => {
    const { values, effect, notes } = read(
      'The target has Advantage on Strength, Dexterity, and Constitution saving throws.');
    expect(values).toEqual({});
    expect(effect?.rollModifiers).toEqual(['STR', 'DEX', 'CON']
      .map((ability) => ({ scope: 'save', ability, kind: 'advantage' })));
    expect(notes).toEqual([]);
  });

  it('reads death saves and ability checks', () => {
    expect(read('Each target has Advantage on Wisdom saving throws and Death Saving Throws and glows.').effect)
      .toEqual({ baseValue: 0, rollModifiers: [
        { scope: 'save', ability: 'WIS', kind: 'advantage' },
        { scope: 'death_save', kind: 'advantage' },
      ] });
    expect(read('You have Disadvantage on Strength checks.').effect?.rollModifiers)
      .toEqual([{ scope: 'ability_check', ability: 'STR', kind: 'disadvantage' }]);
  });

  it('reads an armour class bonus, with saves when both are named, and a minimum', () => {
    expect(read('It grants a +2 bonus to AC for the duration.').effect?.armourClass)
      .toEqual({ kind: 'bonus', base: 2 });
    expect(read('It gains a +1 bonus to AC and saving throws.').effect).toEqual({
      baseValue: 0,
      armourClass: { kind: 'bonus', base: 1 },
      rollModifiers: [{ scope: 'save', kind: 'flat', amount: 1 }],
    });
    expect(read('The target has an Armor Class of 17 if its AC is lower than that.').effect?.armourClass)
      .toEqual({ kind: 'minimum', base: 17 });
  });

  it('reads a speed that rises, doubles or is granted', () => {
    const speeds = (text: string) => read(text).effect?.speeds;
    expect(speeds("The target's Speed increases by 10 feet."))
      .toEqual([{ kind: 'walk', speedDelta: 10 }]);
    expect(speeds("The target's Speed is doubled."))
      .toEqual([{ kind: 'walk', speedDelta: 0, multiplier: 2 }]);
    expect(speeds('The target gains a Fly Speed of 60 feet.'))
      .toEqual([{ kind: 'fly', speedDelta: 0, fixed: 60 }]);
    expect(speeds('The target gains a Climb Speed equal to its Speed.'))
      .toEqual([{ kind: 'climb', speedDelta: 0 }]);
  });

  it('reads nothing in a spell that forces a save or attacks', () => {
    const forced = read(
      "The target makes a Wisdom saving throw. On a failure, the target's Speed is doubled.");
    expect(forced.effect).toBeNull();
    expect(forced.values.save).toEqual({ ability: 'WIS' });
    expect(read("Make a ranged spell attack. Your Speed increases by 10 feet.").effect).toBeNull();
  });

  it('leaves what it cannot state exactly to the prose and says so', () => {
    for (const text of [
      'The target has Disadvantage on ability checks made with the chosen ability.',
      "The target's base AC becomes 13 plus its Dexterity modifier.",
      'Choose one of the following options. You gain a Swim Speed equal to your Speed.',
    ]) {
      expect(read(text).effect, text).toBeNull();
      expect(noted(text), text).toEqual(['effects']);
    }
  });

  it('notes the part of an effect it could not read', () => {
    const text = "The target's Speed is doubled. Afterwards it has a Speed of 0.";
    expect(read(text).effect).not.toBeNull();
    expect(noted(text)).toEqual(['effects']);
  });
});
