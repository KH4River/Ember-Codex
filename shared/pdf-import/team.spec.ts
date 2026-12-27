import { describe, expect, it } from 'vitest';

import { team } from './team';

const any = () => true;

describe('team', () => {
  it('keeps a value both readers give, with no note', () => {
    expect(team({ die: 8 }, { die: 8 }, any)).toEqual({ values: { die: 8 }, notes: [], settled: ['die'] });
  });

  it('takes what the model sees where the two differ, and says what the script read', () => {
    expect(team({ die: 6 }, { die: 8 }, any)).toEqual({
      values: { die: 8 }, notes: [{ kind: 'readers-differ', field: 'die', detail: '6' }], settled: ['die'] });
  });

  it('fills what the script missed, marked as the model\'s', () => {
    expect(team({}, { die: 8 }, any)).toEqual({
      values: { die: 8 }, notes: [{ kind: 'model-filled', field: 'die' }], settled: ['die'] });
  });

  it('keeps the script\'s value where the model gives none or one that cannot be', () => {
    expect(team({ die: 6 }, {}, any)).toEqual({ values: { die: 6 }, notes: [], settled: [] });
    expect(team({ die: 6 }, { die: 7 }, () => false)).toEqual({
      values: { die: 6 }, notes: [{ kind: 'readers-differ', field: 'die', detail: '7' }], settled: [] });
  });
});
