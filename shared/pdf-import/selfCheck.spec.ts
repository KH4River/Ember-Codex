import { describe, expect, it } from 'vitest';

import { judge } from './selfCheck';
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
