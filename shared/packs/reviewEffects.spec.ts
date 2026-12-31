import { describe, expect, it } from 'vitest';

import { packFile, type ReviewEntry } from './review';

const source = { key: 'a', name: 'A', version: '1', license: null, attribution: null };
const effect = { key: 'a-b', name: 'B', baseValue: 0 };
const entry: ReviewEntry = {
  id: 'species:0', kind: 'species', page: 1, status: 'good', notes: [], entry: { key: 'a', name: 'A' }, effects: [effect],
};

describe('packFile', () => {
  it('lists the effects an entry opens, and none of an entry left out', () => {
    expect(packFile(source, [entry]).effects).toEqual([effect]);
    expect(packFile(source, [{ ...entry, leftOut: true }]).effects).toBeUndefined();
  });
});

describe('packFile with a free cast of the book\'s own spell', () => {
  it('drops the cast where the spell is left out', () => {
    const invocation: ReviewEntry = {
      id: 'invocations:0', kind: 'invocations', page: 1, status: 'good', notes: [],
      entry: { key: 'b', name: 'B', freeSpells: [{ spell: 'moon-door', interval: 'at_will' }] },
    };
    expect(packFile(source, [invocation]).invocations![0]!.freeSpells).toEqual([]);
  });
});
