import { describe, expect, it } from 'vitest';

import type { PackFeature } from '../models/ContentPack';
import { withTracking } from './tracking';
import type { DraftClass } from './types';

const glows = { name: 'Glows', values: Array.from({ length: 20 }, () => '2') };
const feature = (name: string, level: number, description: string): PackFeature =>
  ({ key: `tender-${name.toLowerCase().replace(/ /g, '-')}`, name, level, description });
const glow = feature('Glow', 1, 'You can glow the number of times shown in the Glows column of the Tender Features table. You regain all expended uses when you finish a Long Rest.');
const drafted = (features: PackFeature[], inside: PackFeature[] = []): DraftClass => ({
  class: { key: 'tender', name: 'Tender', features, subclasses: [{ key: 'dusk', name: 'Dusk', unlockLevel: 3, features: inside }] },
  columns: [glows], traitsText: '', page: 1, traitsPage: 1, named: [], status: 'good', notes: [],
});
const track = (features: PackFeature[], inside?: PackFeature[]) => withTracking(drafted(features, inside), [], undefined, false);

describe('withTracking', () => {
  it('keeps a class good whose features it read whole', () => {
    const read = track([glow, feature('Dim', 2, 'The target is Blinded.')]);
    expect(read).toMatchObject({ status: 'good', notes: [] });
    expect(read.class.features![0]!.resources).toHaveLength(1);
  });

  it('keeps apart two features of one name', () => {
    const keys = track([feature('Flare', 5, 'Bright.'), feature('Flare', 9, 'Brighter.')]).class.features!.map((one) => one.key);
    expect(keys).toEqual(['tender-flare-5', 'tender-flare-9']);
  });

  it('names the features it could not read', () => {
    expect(track([feature('Ward', 2, 'You have Resistance to Fire damage.')]))
      .toMatchObject({ status: 'check', notes: [{ kind: 'unmapped-mechanic', field: 'features', detail: 'Ward' }] });
  });

  it('spends another feature\'s uses', () => {
    const read = track([glow], [feature('Flare', 3, 'As a Bonus Action, you can expend one use of your Glow to blind a creature.')]);
    expect(read.class.subclasses![0]!.features![0]!.actions).toEqual([
      { key: 'tender-flare', name: 'Flare', activation: 'bonus_action', costs: [{ kind: 'resource', resource: 'tender-glow', amount: 1 }] },
    ]);
  });

  it('brings a use back at the cost the text names', () => {
    const read = track([glow, feature('Flash', 5, 'Once you use this feature, you can’t use it again until you finish a Long Rest unless you expend a use of your Glow to restore your use of it.')]);
    expect(read.notes).toEqual([]);
    expect(read.class.features![1]).toMatchObject({
      resources: [{ key: 'tender-flash' }],
      actions: [{ costs: [{ resource: 'tender-glow', amount: 1 }], steps: [{ kind: 'regain', resource: 'tender-flash', amount: 1 }] }],
    });
  });

  it('fills another pool when Initiative is rolled', () => {
    const read = track([glow, feature('Kindle', 5, 'When you roll Initiative, you can regain all expended uses of Glow. After you do so, you can’t do so again until you finish a Long Rest.')]);
    expect(read.class.features![1]).toMatchObject({ actions: [{ oncePer: 'long_rest', steps: [{ kind: 'regain', resource: 'tender-glow' }] }] });
    expect(read.class.features![1]!.resources).toBeUndefined();
  });

  it('has uses return on a Short Rest from the level a later feature says', () => {
    const read = track([glow, feature('Embers', 5, 'You now regain all your expended uses of Glow when you finish a Short or Long Rest.')]);
    expect(read.class.features![0]!.resources![0]!.recovery).toEqual([{ event: 'long_rest' }, { event: 'short_rest', fromLevel: 5 }]);
  });

  it('knows the uses of its own subclass, and reads past a scan\'s specks', () => {
    const ward = feature('Ward', 3, 'You can use this feature a number of t_imes equal to your Wisdom modifier, and you re - gain all expended uses when you finish a Long Rest.');
    const read = track([], [ward, feature('Better Ward', 6, 'You regain all expended uses of your Ward when you finish a Short or Long Rest.')]);
    expect(read.notes).toEqual([]);
    expect(read.class.subclasses![0]!.features![0]!.resources![0]!.recovery).toEqual([{ event: 'long_rest' }, { event: 'short_rest', fromLevel: 6 }]);
  });

  it('offers named options as features of their own', () => {
    const read = track([feature('Order', 1, 'You have dedicated yourself to one of the following roles of your choice.\n\nKeeper. You gain proficiency with Martial weapons and training with Heavy armor.\n\nSnuffer. The target is Blinded.')]);
    expect(read.notes).toEqual([]);
    expect(read.class.features![0]).toMatchObject({
      choices: [{ kind: 'feature_option', choose: 1, options: [{ feature: 'tender-order-keeper' }, { feature: 'tender-order-snuffer' }] }],
      options: [{ name: 'Keeper', armourTypes: ['heavy'] }, { name: 'Snuffer' }],
    });
  });

  it('wants both readings of a scan\'s table to agree on the uses', () => {
    const scan = (values: string[]) => withTracking(drafted([glow]), [], [{ name: 'Glows', values }], true).notes.map((note) => note.kind);
    expect(scan(glows.values)).toEqual([]);
    expect(scan(glows.values.map(() => '3'))).toEqual(['feature-differs']);
    expect(withTracking(drafted([glow]), [], undefined, true).notes).toEqual([{ kind: 'read-once', field: 'features', detail: 'Glow' }]);
  });
});
