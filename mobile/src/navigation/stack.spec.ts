import { describe, expect, it } from 'vitest';

import { back, open } from './stack';

describe('the screens visited', () => {
  it('walks back the way it came', () => {
    const visited = open(['hub'], 'characters');
    expect(visited).toEqual(['hub', 'characters']);
    expect(back(visited)).toEqual(['hub']);
  });

  it('does not stack the screen already open', () => {
    expect(open(['hub', 'characters'], 'characters')).toEqual(['hub', 'characters']);
  });

  it('starts over from the hub, so back does not loop', () => {
    expect(open(['hub', 'characters'], 'hub')).toEqual(['hub']);
  });

  it('has nowhere to go back to from the hub', () => {
    expect(back(['hub'])).toEqual(['hub']);
  });
});
