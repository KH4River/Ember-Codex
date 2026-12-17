import { describe, expect, it } from 'vitest';

import { DESTINATIONS } from './destinations';

describe('destinations', () => {
  it('lists the places the menu offers, in order', () => {
    expect(DESTINATIONS.map((destination) => destination.id)).toEqual([
      'home',
      'characters',
      'newCharacter',
      'library',
      'content',
      'backup',
      'settings',
    ]);
  });
});
