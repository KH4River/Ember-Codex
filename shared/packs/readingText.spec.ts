import { describe, expect, it } from 'vitest';

import type { ReadingState } from '../api/RulebookApi';
import { readingLines } from './readingText';

const done: Extract<ReadingState, { status: 'done' }> = { status: 'done', name: 'Lamps', good: 3, check: 2, missing: 1,
  modelUsed: true, unread: 0 };

describe('readingLines', () => {
  it('rounds the time left up to whole minutes', () => {
    expect(readingLines({ status: 'running', name: 'Lamps', stage: 'model', done: 2, total: 9, secondsLeft: 61 }))
      .toEqual([{ key: 'rulebook.model', values: { name: 'Lamps', done: 3, total: 9, minutes: 2 } }]);
  });

  it('counts what was read', () => {
    expect(readingLines(done)).toEqual([
      { key: 'rulebook.done', values: { name: 'Lamps' } },
      { key: 'rulebook.counts', values: { good: 3, check: 2, missing: 1 } },
    ]);
  });

  it('says when the model took no part, or not on every page', () => {
    expect(readingLines({ ...done, modelUsed: false })).toContainEqual({ key: 'rulebook.noModel' });
    expect(readingLines({ ...done, unread: 2 })).toContainEqual({ key: 'rulebook.unread', values: { count: 2 } });
  });
});

describe('a reading that is asking for proposals', () => {
  it('says how far it is', () => {
    expect(readingLines({ status: 'running', name: 'B', stage: 'suggesting', done: 1, total: 4 }))
      .toEqual([{ key: 'rulebook.suggesting', values: { name: 'B', done: 2, total: 4 } }]);
  });
});
