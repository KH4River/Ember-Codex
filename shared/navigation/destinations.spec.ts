import { describe, expect, it } from 'vitest';

import { EN } from '../i18n/en';
import { DESTINATIONS, HOME_DOORS, HOME_PLACES } from './destinations';

describe('destinations', () => {
  it('lists the places the menu offers, in order', () => {
    expect(DESTINATIONS.map((destination) => destination.id)).toEqual([
      'home',
      'characters',
      'newCharacter',
      'library',
      'content',
      'dice',
      'backup',
      'settings',
    ]);
  });

  it('opens the home screen with playing and a new character, then the other places', () => {
    expect(HOME_DOORS.map((door) => door.id)).toEqual(['characters', 'newCharacter']);
    expect(HOME_PLACES.map((place) => place.id)).toEqual([
      'library',
      'content',
      'dice',
      'backup',
      'settings',
    ]);
  });

  it('calls each place by the name of what is done there', () => {
    const named = Object.fromEntries(DESTINATIONS.map(({ id, label }) => [id, EN[label]]));

    expect(named['library']).toBe('Packs');
    expect(named['content']).toBe('Create content');
    expect(EN['authoring.title']).toBe(named['content']);
  });
});
