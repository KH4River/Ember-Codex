import { describe, expect, it } from 'vitest';

import { readBoxed } from './readBoxed';

describe('readBoxed', () => {
  it('reads a spell the player boxed, with its header', () => {
    const text = ['EMBER LANCE', 'Level 3 Evocation (Wizard)', 'Casting Time: Action', 'Range: 60 feet',
      'Components: V, S', 'Duration: Instantaneous', 'A lance of embers.'].join('\n');
    const read = readBoxed('spells', text, 7, new Set(['a', 'lance', 'of', 'embers']));
    expect(read).toMatchObject({ kind: 'spells', page: 7, status: 'good',
      entry: { key: 'ember-lance', spellLevel: 3, spellRange: '60 feet' } });
  });

  it('takes the first line for a name and the rest for its text, to be checked', () => {
    const read = readBoxed('items', 'LAMP OF DAWN\nIt glows.\nIt hums.', 2, new Set());
    expect(read).toMatchObject({ status: 'check',
      entry: { key: 'lamp-of-dawn', name: 'Lamp of Dawn', description: 'It glows.\n\nIt hums.' } });
  });

  it('reads nothing from an empty box', () => {
    expect(readBoxed('items', ' \n ', 2, new Set())).toBeNull();
  });
});

describe('readBoxed a feat with a rule', () => {
  it('doubts it as a drafted one', () => {
    const read = readBoxed('feats', 'WINGED\nOrigin Feat\nYou gain a Fly Speed of 30 feet.', 3, new Set());
    expect(read!.status).toBe('check');
  });
});
