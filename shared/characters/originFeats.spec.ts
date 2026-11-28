import type { BackgroundDetail, ContentChoice } from '../models/Character';

import { originFeatPool } from './originFeats';

function background(originFeats: ContentChoice[]): BackgroundDetail {
  return {
    ref: 'pack/wayfarer',
    name: 'Wayfarer',
    abilities: ['DEX', 'CON', 'WIS'],
    originFeats,
    skills: [],
    tools: [],
    toolChoice: null,
    features: [],
    languages: [],
  };
}

const originFeats: ContentChoice[] = [
  { ref: 'pack/alert', name: 'Alert' },
  { ref: 'pack/lucky', name: 'Lucky' },
];

describe('origin feat pool', () => {
  it('uses the background pool when the background names one', () => {
    expect(originFeatPool(background([{ ref: 'pack/tough', name: 'Tough' }]), originFeats)).toEqual([
      { ref: 'pack/tough', name: 'Tough' },
    ]);
  });

  it('falls back to the Origin category when the background pool is empty', () => {
    expect(originFeatPool(background([]), originFeats)).toEqual(originFeats);
  });

  it('offers nothing before a background is chosen', () => {
    expect(originFeatPool(undefined, originFeats)).toEqual([]);
  });
});
