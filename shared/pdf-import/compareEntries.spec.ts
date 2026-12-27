import { describe, expect, it } from 'vitest';

import { compareEntries } from './compareEntries';

interface Lamp { key: string; name: string; glow: number; text: string; from: string[] }
const lamp = (name: string, glow: number, text: string, from: string[] = []): Lamp =>
  ({ key: name.toLowerCase(), name, glow, text, from });

describe('compareEntries', () => {
  const report = compareEntries(
    [lamp('Brass', 2, 'It  shines!', ['srd-5.2.1/b', 'srd-5.2.1/a']), lamp('Tin', 1, 'x')],
    [lamp('Brass', 3, 'It shines.', ['a', 'b']), lamp('Iron', 1, 'x')],
    ['glow', 'text', 'from'],
  );

  it('counts entries matched, missed and added', () => {
    expect(report).toMatchObject({ matched: 1, missed: ['iron'], added: ['tin'] });
  });

  it('ignores order, spacing, punctuation and the source prefix', () => {
    expect(report.fields['glow']!.right).toBe(0);
    expect(report.fields['text']!.right).toBe(1);
    expect(report.fields['from']!.right).toBe(1);
  });
});
