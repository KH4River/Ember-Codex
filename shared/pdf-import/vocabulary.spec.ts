import { describe, expect, it } from 'vitest';

import { knownWords } from './vocabulary';

describe('knownWords', () => {
  it('collects the words of every text in a pack, lowercased', () => {
    const pack = JSON.stringify({ spells: [{ key: 'ash-veil', description: 'Grey ash.\n\nIt isn’t warm, 2d6.' }] });
    expect([...knownWords(pack)].sort()).toEqual(['ash', 'd', 'grey', 'isn', 'it', 't', 'veil', 'warm']);
  });
});
