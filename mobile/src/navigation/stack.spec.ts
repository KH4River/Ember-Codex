import { describe, expect, it } from 'vitest';

import { back, open, type Place } from './stack';

const hub: Place = { name: 'hub' };
const characters: Place = { name: 'characters' };
const sheet: Place = { name: 'sheet', uuid: 'one' };

describe('the screens visited', () => {
  it('walks back the way it came', () => {
    const visited = open([hub], characters);
    expect(visited).toEqual([hub, characters]);
    expect(back(visited)).toEqual([hub]);
  });

  it('returns to the list from a sheet', () => {
    const visited = open([hub, characters], sheet);
    expect(back(visited)).toEqual([hub, characters]);
  });

  it('does not stack the screen already open', () => {
    expect(open([hub, characters], { name: 'characters' })).toEqual([hub, characters]);
    expect(open([hub, sheet], { name: 'sheet', uuid: 'one' })).toEqual([hub, sheet]);
  });

  it('tells two characters apart', () => {
    const other: Place = { name: 'sheet', uuid: 'two' };
    expect(open([hub, sheet], other)).toEqual([hub, sheet, other]);
  });

  it('starts over from the hub, so back does not loop', () => {
    expect(open([hub, characters], hub)).toEqual([hub]);
  });

  it('has nowhere to go back to from the hub', () => {
    expect(back([hub])).toEqual([hub]);
  });
});
