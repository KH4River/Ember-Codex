import { describe, expect, it } from 'vitest';

import { sameText } from './sameText';

const words = new Set('the lamp glows for hours each of its wicks and burns out you light no'.split(' '));
const same = (script: string, model: string) => sameText(script, model, words);

describe('sameText', () => {
  it('looks past letters and spaces a scan garbled', () => {
    expect(same('Thc la mp glows for ofeach its w1cks', 'The lamp glows for of each its wicks')).toBe(true);
    expect(same('glows for ld6 hours, so hours', 'glows for 1d6 hours, 50 hours')).toBe(true);
  });

  it('stops at another number', () => {
    expect(same('The lamp glows for 7 hours', 'The lamp glows for 1 hours')).toBe(false);
  });

  it('stops at another word both could have right', () => {
    expect(same('The lamp glows', 'The lamp burns')).toBe(false);
  });

  it('stops where either reading lost words', () => {
    expect(same('The lamp glows', 'The lamp glows and burns out')).toBe(false);
    expect(same('The lamp glows and burns out', 'The lamp glows')).toBe(false);
  });
});
