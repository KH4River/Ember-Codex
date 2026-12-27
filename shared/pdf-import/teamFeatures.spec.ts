import { describe, expect, it } from 'vitest';

import type { PackFeature } from '../models/ContentPack';
import { teamFeatures } from './teamFeatures';

const knownWords = new Set('you shed light for one hour and a minute glow dim when the lamp burns'.split(' '));
const feature = (name: string, description: string, level = 1, more: Partial<PackFeature> = {}): PackFeature =>
  ({ key: `tender-${name.toLowerCase()}`, name, level, description, ...more });
const team = (own: PackFeature[], seen: PackFeature[]) => teamFeatures(own, seen, knownWords);

describe('teamFeatures', () => {
  it('takes the cleaner text of two that say the same', () => {
    expect(team([feature('Glow', 'You shed 1ight.')], [feature('Glow', 'You shed light.')]))
      .toEqual({ features: [feature('Glow', 'You shed light.')], differing: [], once: [], added: [] });
  });

  it('says where two texts part, and keeps the one with fewer unknown words', () => {
    const read = team([feature('Glow', 'You shed light for one hour.')], [feature('Glow', 'You shed light for one minute.')]);
    expect(read.features[0]!.description).toBe('You shed light for one hour.');
    expect(read.differing).toEqual(['Glow: "hour" / "minute"']);
  });

  it('names what only one reading has, and adds it in its place', () => {
    const read = team([feature('Glow', 'Glow.'), feature('Dim', 'Dim.', 6)], [feature('Glow', 'Glow.'), feature('Lamp', 'The lamp burns.', 3)]);
    expect(read.features.map((one) => one.name)).toEqual(['Glow', 'Lamp', 'Dim']);
    expect(read.once).toEqual(['Dim']);
    expect(read.added).toEqual(['Lamp']);
  });

  it('matches a misread name, but only at its own level', () => {
    expect(team([feature('Glcw', 'Glow.')], [feature('Glow', 'Glow.')]).once).toEqual([]);
    expect(team([feature('Glow', 'Glow.', 1)], [feature('Glow', 'Glow.', 5)]).once).toEqual(['Glow']);
  });

  it('takes the clearer name, and knows one ruined past reading by its text', () => {
    const read = team([feature('GL ow', 'You shed light.'), feature('~;x', 'The lamp burns.', 3)],
      [feature('Glow', 'You shed light.'), feature('Dim', 'The lamp burns.', 3)]);
    expect(read.features.map((one) => one.name)).toEqual(['Glow', 'Dim']);
    expect([...read.once, ...read.added]).toEqual([]);
  });

  it('keeps the whole of a text the other reading cut short', () => {
    const whole = 'You shed l1ght in a w1de ring, and the lamp burns until dawn.';
    expect(team([feature('Glow', whole)], [feature('Glow', 'You shed light.')]).features[0]!.description).toBe(whole);
  });

  it('compares the spells a feature grants', () => {
    const grants = (spell: string) => ({ grantedSpells: [{ spell, grantLevel: 3, replaceable: false }] });
    expect(team([feature('Glow', 'Glow.', 3, grants('dim'))], [feature('Glow', 'Glow.', 3, grants('snuff'))]).differing)
      .toEqual(['Glow: "3 dim" / "3 snuff"']);
  });
});
