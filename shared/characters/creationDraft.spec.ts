import { describe, expect, it } from 'vitest';

import { parseDraft } from './creationDraft';

describe('parseDraft', () => {
  it('offers nothing for what is not a draft', () => {
    for (const text of [null, '{', '{}', 'null', '{"character":{"uuid":5}}']) {
      expect(parseDraft(text)).toBeNull();
    }
  });

  it('reads a draft the desktop wrote', () => {
    const draft = {
      character: { uuid: 'u', name: 'Ada' },
      rules: {},
      mode: 'step-by-step',
      step: 0,
      updatedAt: 1,
    };
    expect(parseDraft(JSON.stringify(draft))).toEqual(draft);
  });
});
