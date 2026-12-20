import { describe, expect, it } from 'vitest';

import { preferredLocale } from './preferredLocale';

describe('preferredLocale', () => {
  it('takes the first tag this build carries', () => {
    expect(preferredLocale(['fr-FR', 'es-AR', 'en-US'])).toBe('es');
  });

  it('falls back to English', () => {
    expect(preferredLocale(['fr-FR'])).toBe('en');
    expect(preferredLocale([])).toBe('en');
  });
});
