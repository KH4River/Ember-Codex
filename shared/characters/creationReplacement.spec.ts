import { describe, expect, it } from 'vitest';

import type { ClassChoice, FeatChoice, FeatureDetail, SubclassChoice } from '../models/Character';
import type { CreationSources } from './creationSources';
import { classTextFor } from './creationSources';
import {
  classFeaturesKept,
  featNeedsMet,
  featureRefsReached,
  visibleClassFeatures,
} from './creationReplacement';
import { buildProficiencyPlanFor } from './proficiencies';
import { buildSpellPlan } from './spells';

const feature = (ref: string, level: number | null, replaces?: string): FeatureDetail =>
  ({ ref, name: ref, description: '', level, grantedSpells: [], replaces }) as FeatureDetail;

const paladin = {
  features: [
    feature('srd/lay-on-hands', 1),
    feature('srd/smite', 2),
    feature('srd/radiant-strikes', 11),
  ],
} as ClassChoice;

const oath = {
  features: [
    feature('pack/death-coil', 1, 'srd/lay-on-hands'),
    feature('pack/runic-smite', 2, 'srd/smite'),
    feature('pack/runic-strikes', 11, 'srd/radiant-strikes'),
  ],
} as SubclassChoice;

const aBookFeature = (replaces?: string): FeatureDetail =>
  ({ ...feature('x/book', 1, replaces), choices: [{ kind: 'spellbook' }] }) as unknown as FeatureDetail;

const refs = (features: FeatureDetail[]): string[] => features.map((entry) => entry.ref);

describe('visibleClassFeatures', () => {
  it('drops a class feature once the replacing feature is reached', () => {
    expect(refs(visibleClassFeatures(paladin, oath, 1))).toEqual([
      'srd/smite',
      'srd/radiant-strikes',
      'pack/death-coil',
      'pack/runic-smite',
      'pack/runic-strikes',
    ]);
  });

  it('keeps the rest until each replacing feature is reached', () => {
    const at2 = refs(visibleClassFeatures(paladin, oath, 2));
    const at11 = refs(visibleClassFeatures(paladin, oath, 11));

    expect(at2).toEqual(expect.not.arrayContaining(['srd/lay-on-hands', 'srd/smite']));
    expect(at2).toContain('srd/radiant-strikes');
    expect(at11).toEqual(expect.not.arrayContaining(['srd/radiant-strikes']));
  });

  it('keeps every class feature when no subclass is chosen', () => {
    expect(refs(visibleClassFeatures(paladin, null, 20))).toEqual([
      'srd/lay-on-hands',
      'srd/smite',
      'srd/radiant-strikes',
    ]);
  });

  it('ignores a replacement that names a feature the class does not list', () => {
    const stray = { features: [feature('pack/other', 1, 'srd/not-here')] } as SubclassChoice;

    expect(refs(visibleClassFeatures(paladin, stray, 5))).toContain('srd/lay-on-hands');
  });
});

describe('class text with a replacing subclass', () => {
  it('shows the subclass feature and not the replaced class feature', () => {
    const subclass = { ...oath, ref: 'pack/oath' };
    const paladinClass = { ref: 'srd/paladin', features: paladin.features, subclasses: [subclass] };
    const sources = { classes: [paladinClass] } as unknown as CreationSources;
    const entry = { class: 'srd/paladin', level: 1, subclass: 'pack/oath' };

    expect(refs(classTextFor(sources, entry))).toEqual(['pack/death-coil']);
  });
});

describe('classFeaturesKept', () => {
  it('lists the class features the subclass leaves, without the subclass ones', () => {
    expect(refs(classFeaturesKept(paladin, oath, 2))).toEqual(['srd/radiant-strikes']);
  });

  it('keeps armour from a class feature the subclass does not replace', () => {
    const armoured = {
      ...paladin,
      features: [{ ...feature('srd/armour', 1), armourTypes: ['heavy'] } as FeatureDetail],
      armourTypes: [],
      weaponCategories: [],
      skills: [],
      tools: [],
      skillChoice: null,
      toolChoice: null,
      subclasses: [{ ref: 'x/sub' }],
    } as unknown as ClassChoice;
    const replacing = { features: [feature('pack/other', 1, 'srd/armour')], armourTypes: [], skills: [], tools: [], ref: 'x/sub' } as unknown as SubclassChoice;

    expect(buildProficiencyPlanFor(undefined, [armoured], []).armourTypes).toContain('heavy');
    expect(buildProficiencyPlanFor(undefined, [armoured], [replacing]).armourTypes).not.toContain('heavy');
  });

  it('stops a replaced feature from declaring a spellbook', () => {
    const wizard = {
      ...paladin,
      features: [aBookFeature()],
      spellSlots: [],
      cantripCounts: [],
      preparedCounts: [],
    } as unknown as ClassChoice;
    const replacing = { features: [feature('pack/other', 1, 'x/book')], spellSlots: [], cantripCounts: [], preparedCounts: [] } as unknown as SubclassChoice;

    expect(buildSpellPlan(wizard, 1).spellbook).toBe(true);
    expect(buildSpellPlan(wizard, 1, replacing).spellbook).toBe(false);
  });
});

describe('featNeedsMet', () => {
  const needing = (...refs: string[]) =>
    ({ featurePrereqs: [{ choose: 1, from: refs.map((ref) => ({ ref, name: ref })) }] }) as unknown as FeatChoice;
  const held = featureRefsReached([feature('a', 1), feature('b', 5), feature('c', null)], 2);

  it('counts only the features reached at that level', () => {
    expect([...held].sort()).toEqual(['a', 'c']);
  });

  it('needs `choose` of a group held, and every group', () => {
    expect(featNeedsMet({} as FeatChoice, held)).toBe(true);
    expect(featNeedsMet(needing('a', 'b'), held)).toBe(true);
    expect(featNeedsMet(needing('b'), held)).toBe(false);
  });
});

