import { describe, expect, it } from 'vitest';

import { checked, judge } from './selfCheck';
import { WORDINGS } from './wordings';

const trait = (description: string) => ({ species: 'a', feature: { key: 'a-b', name: 'B', description, level: null } });
const SIZE = 'You also count as one size larger when determining your carrying capacity';

describe('judge', () => {
  it('takes a sentence that changes nothing', () => {
    expect(judge(trait(`${SIZE}.`)).unread).toEqual([]);
  });

  it('names a sentence no wording takes whole', () => {
    expect(judge(trait(`${SIZE} while raging.`)).unread).toEqual([`${SIZE} while raging.`]);
  });

  it('names a sentence whose word the scan broke', () => {
    expect(judge(trait(`${SIZE.replace('carrying', 'carry ng')}.`)).unread).toHaveLength(1);
  });

  it('anchors every wording', () => {
    for (const { says } of WORDINGS) {
      expect(says.source).toMatch(/^\^.*\$$/);
    }
  });
});

describe('checked', () => {
  it('doubts an unread sentence and keeps the doubts it had', () => {
    const read = checked({
      entry: { key: 'a', name: 'A', description: 'You gain wings.' }, page: 1, status: 'check',
      notes: [{ kind: 'readers-differ', field: 'description' }],
    });
    expect(read.notes).toEqual([
      { kind: 'readers-differ', field: 'description' },
      { kind: 'unmapped-mechanic', field: 'description', detail: 'You gain wings.', sentence: 'You gain wings.' },
    ]);
  });

  it.each(['You have Resistance to Fire damage.', 'You gain proficiency in one skill of your choice.'])(
    'doubts a rule it cannot put on this kind of entry: %s', (description) => {
      const read = checked({ entry: { key: 'a', name: 'A', description }, page: 1, status: 'good', notes: [] });
      expect(read.status).toBe('check');
    });

  it('leaves a sure entry sure where every sentence is read', () => {
    const read = checked({ entry: { key: 'a', name: 'A', description: `${SIZE}.` }, page: 1, status: 'good', notes: [] });
    expect(read.status).toBe('good');
  });
});
