import { describe, expect, it } from 'vitest';

import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { ClassChoice, SubclassChoice } from '../models/Character';
import {
  ASI_CHOICE,
  asiFeatRef,
  grantRows,
  kindFeats,
  openGrantCount,
  pickAsiAbility,
  pickAsiChoice,
  pickAsiMode,
  pickFeat,
  pickWeapon,
  takenByOtherBonus,
  type GrantInputs,
  asiAbilityLabel,
} from './creationGrants';

const t = (message: MessageRef): string => translate(EN, message);

const classChoice = {
  ref: 'pack/fighter',
  name: 'Fighter',
  features: [{ name: 'Ability Score Improvement', level: 4 }],
  grantSlots: [{ level: 4, kind: 'asi_or_feat', opens: 1 }],
} as unknown as ClassChoice;

const inputs: GrantInputs = {
  classChoice,
  level: 4,
  options: {
    feats: [
      { ref: 'pack/asi', name: 'Ability Score Improvement', category: 'general' },
      { ref: 'pack/tough', name: 'Tough', category: 'origin', description: 'More hit points.' },
      { ref: 'pack/boon', name: 'Boon', category: 'epic_boon' },
    ],
    spells: [],
    weapons: [],
  } as unknown as GrantInputs['options'],
  picks: [],
  asiBonuses: [],
};
const slot = {
  class: 'pack/fighter',
  className: 'Fighter',
  level: 4,
  kind: 'asi_or_feat' as const,
  pickNo: 1,
};

function after(selection: ReturnType<typeof pickAsiMode>): GrantInputs {
  return { ...inputs, picks: selection.grantPicks, asiBonuses: selection.asiBonuses };
}

describe('creationGrants', () => {
  it('gives +1 to two different abilities, or +2 to the first', () => {
    const ones = pickAsiMode(inputs, slot, 'two-ones');
    expect(ones.asiBonuses.map((bonus) => [bonus.ability, bonus.bonus])).toEqual([
      ['STR', 1],
      ['DEX', 1],
    ]);

    const two = pickAsiMode(after(ones), slot, 'plus-two');
    expect(two.asiBonuses.map((bonus) => [bonus.ability, bonus.bonus])).toEqual([['STR', 2]]);
    expect(grantRows(after(two), t)[0].isPlusTwo).toBe(true);
  });

  it('changes one ability of a pair and keeps the other from repeating it', () => {
    const ones = after(pickAsiMode(inputs, slot, 'two-ones'));
    const next = pickAsiAbility(ones, slot, 1, 'CON');

    expect(next?.asiBonuses.map((bonus) => bonus.ability)).toEqual(['STR', 'CON']);
    expect(takenByOtherBonus(grantRows(ones, t)[0], 1, 'STR')).toBe(true);
    expect(takenByOtherBonus(grantRows(ones, t)[0], 0, 'STR')).toBe(false);
    expect(pickAsiAbility(ones, slot, 0, 'LUCK')).toBeNull();
  });

  it('clears the pick and its bonuses together', () => {
    const taken = after(pickAsiMode(inputs, slot, 'two-ones'));

    expect(pickAsiChoice(taken, slot, '')).toEqual({ grantPicks: [], asiBonuses: [] });
  });

  it('leaves the feature own feat out of the list and reads it as the increase', () => {
    expect(asiFeatRef(inputs)).toBe('pack/asi');
    expect(grantRows(inputs, t)[0].feats.map((feat) => feat.ref)).toEqual(['pack/tough']);

    const chosen = pickAsiChoice(inputs, slot, 'pack/asi');
    expect(chosen.grantPicks[0].feat).toBeNull();
    const row = grantRows(after(chosen), t)[0];
    expect([row.isAsi, row.asiChoice, row.info?.name]).toEqual([
      true,
      ASI_CHOICE,
      'Ability Score Improvement',
    ]);
  });

  it('stores a feat or a weapon, and explains only a feat', () => {
    const feat = pickFeat(inputs, slot, 'pack/tough');
    expect(grantRows(after(feat), t)[0].info).toEqual({
      name: 'Tough',
      text: 'More hit points.',
    });
    expect(pickWeapon(inputs, slot, 'pack/sword').grantPicks[0]).toMatchObject({
      feat: null,
      item: 'pack/sword',
    });
    expect(pickFeat(after(feat), slot, '').grantPicks).toEqual([]);
  });
});

describe('asiAbilityLabel', () => {
  it('names the first and second ability', () => {
    const say = (message: { key: string }) => message.key;
    expect(asiAbilityLabel(0, say)).toBe('creation.grants.firstAbility');
    expect(asiAbilityLabel(1, say)).toBe('creation.grants.secondAbility');
  });

  it('counts an empty slot and an increase with no score as open', () => {
    const slot = { key: 'k', isAsi: false, pick: null, bonuses: [] };
    const rows = [slot, { ...slot, pick: {}, isAsi: true }, { ...slot, pick: {} }];

    expect(openGrantCount(rows as unknown as Parameters<typeof openGrantCount>[0])).toBe(2);
  });
});

describe('a feat that needs a feature', () => {
  const style = { ...classChoice, features: [], grantSlots: [{ level: 2, kind: 'fighting_style', opens: 1 }] } as unknown as ClassChoice;
  const hunter = {
    features: [{ ref: 'pack/hunter-style', name: 'Fighting Style', level: 2 }],
  } as unknown as SubclassChoice;
  const void_ = {
    ref: 'pack/void-warrior',
    name: 'Void Warrior',
    category: 'fighting_style',
    featurePrereqs: [{ choose: 1, from: [{ ref: 'pack/hunter-style', name: 'Fighting Style' }] }],
  };
  const archery = { ref: 'pack/archery', name: 'Archery', category: 'fighting_style' };
  const styleInputs = (subclass: SubclassChoice | undefined, level: number): GrantInputs => ({
    ...inputs,
    classChoice: style,
    subclass,
    level,
    options: { feats: [void_, archery], spells: [], weapons: [] } as unknown as GrantInputs['options'],
  });

  it('offers it to a character who has the feature', () => {
    const refs = kindFeats(styleInputs(hunter, 2), 'fighting_style').map((feat) => feat.ref);

    expect(refs).toEqual(['pack/void-warrior', 'pack/archery']);
  });

  it('leaves it out without the subclass or before the feature is reached', () => {
    expect(kindFeats(styleInputs(undefined, 2), 'fighting_style').map((feat) => feat.ref)).toEqual(['pack/archery']);
    expect(kindFeats(styleInputs(hunter, 1), 'fighting_style').map((feat) => feat.ref)).toEqual(['pack/archery']);
  });
});
