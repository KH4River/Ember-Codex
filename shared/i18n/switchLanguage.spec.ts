import { describe, expect, it } from 'vitest';

import { switchLanguage } from './switchLanguage';

describe('switchLanguage', () => {
  it('records the choice before the content follows it', async () => {
    const calls: string[] = [];
    await switchLanguage(
      {
        async setUiLocale(locale) {
          calls.push(`ui ${locale}`);
        },
        async applyContentLanguage(locale) {
          calls.push(`content ${locale}`);
          return { status: 'unchanged', locale };
        },
      },
      'es'
    );
    expect(calls).toEqual(['ui es', 'content es']);
  });
});
