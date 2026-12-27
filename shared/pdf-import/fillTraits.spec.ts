import { describe, expect, it } from 'vitest';

import { fillTraits, traitQuestion } from './fillTraits';
import type { DraftClass } from './types';

const draft: DraftClass = {
  class: { key: 'lamplighter', name: 'Lamplighter', savingThrows: ['WIS', 'CHA'] },
  columns: [], page: 1, traitsPage: 1, named: [], status: 'missing',
  traitsText: 'Hit Point Die Dl0\nSaving Throws Wisdom and Charisma\nChoose 1: His tory\nArmor Training Light armor',
  notes: [{ kind: 'not-found', field: 'hitDie' }, { kind: 'not-found', field: 'skillChoice' },
    { kind: 'not-found', field: 'armourTypes' }],
};
const answer = {
  hitDie: 10, savingThrows: ['STR', 'CON'], skillCount: 1, skills: ['history', 'arcana'],
  armour: ['light', 'heavy'], weapons: [],
};

describe('fillTraits', () => {
  const filled = fillTraits(draft, answer);

  it('fills only what was missed, and only with what the text holds', () => {
    expect(filled.class).toMatchObject({
      hitDie: 10, savingThrows: ['WIS', 'CHA'], armourTypes: ['light'],
      skillChoice: { choose: 1, from: ['srd-5.2.1/history'] },
    });
  });

  it('leaves every filled field to be checked', () => {
    expect(filled.status).toBe('check');
    expect(filled.notes.map((note) => note.kind)).toEqual(['model-filled', 'model-filled', 'model-filled']);
  });

  it('asks for the skills of the vocabulary', () => {
    expect(traitQuestion(draft, ['history']).user).toContain('Lamplighter');
    expect(JSON.stringify(traitQuestion(draft, ['history']).schema)).toContain('history');
  });
});
