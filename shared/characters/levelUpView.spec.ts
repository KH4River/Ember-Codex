import { describe, expect, it } from 'vitest';

import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { Character, ClassChoice, ClassOptions } from '../models/Character';
import { emptyCharacter } from './emptyCharacter';
import {
  levelUpSelection,
  levelUpView,
  type LevelUpChoices,
  type LevelUpContext,
} from './levelUpView';

const t = (message: MessageRef): string => translate(EN, message);

const fighter = {
  ref: 'test/fighter',
  name: 'Fighter',
  hitDie: 10,
  subclasses: [],
  grantSlots: [
    { level: 4, kind: 'asi_or_feat', opens: 1 },
    { level: 4, kind: 'weapon_mastery', opens: 1 },
  ],
  cantripCounts: [],
  preparedCounts: [],
  spellSlots: [],
  multiclassPrereqs: [],
  features: [{ ref: 'test/surge', name: 'Surge', level: 4 }],
} as unknown as ClassChoice;

const options = {
  feats: [],
  spells: [],
  invocations: [],
  weapons: [{ ref: 'test/longsword', name: 'Longsword' }],
} as unknown as ClassOptions;

function character(overrides: Partial<Character> = {}): Character {
  const base = emptyCharacter('test-uuid', 'Tester');
  return {
    ...base,
    abilities: base.abilities.map((entry) => {
      if (entry.ability !== 'CON') return entry;
      return { ...entry, base: 14 };
    }),
    classes: [{ class: fighter.ref, level: 3, subclass: null }],
    ...overrides,
  };
}

function contextFor(target: Character, classChoice = fighter): LevelUpContext {
  return { character: target, classes: [classChoice], options: { [fighter.ref]: options } };
}

const fresh: LevelUpChoices = {
  classRef: fighter.ref,
  subclassRef: null,
  hpRoll: null,
  grants: { grantPicks: [], asiBonuses: [] },
  spells: { spells: [], cantrips: [] },
};

const slot = { class: fighter.ref, level: 4, pickNo: 1, feat: null, item: null };
const answered: LevelUpChoices = {
  ...fresh,
  grants: {
    grantPicks: [
      { ...slot, kind: 'asi_or_feat' },
      { ...slot, kind: 'weapon_mastery', item: 'test/longsword' },
    ],
    asiBonuses: [{ class: fighter.ref, level: 4, pickNo: 1, ability: 'STR', bonus: 2 }],
  },
};

const viewOf = (target: Character, choices = fresh, classChoice = fighter) => {
  const view = levelUpView(contextFor(target, classChoice), choices, t);
  if (view === null) throw new Error('no view');
  return view;
};

describe('levelUpView', () => {
  it('describes the level before anything is chosen', () => {
    const view = viewOf(character());

    expect(view.classes).toEqual([{ ref: fighter.ref, label: 'Fighter 3' }]);
    expect(view.classLine).toBe('Fighter 3 → 4');
    expect(view.hpGain).toBe(8);
    expect(view.featureNames).toEqual(['Surge']);
    expect(view.grantClass?.grantSlots).toHaveLength(2);
    expect(view.openSlotsText).not.toBeNull();
    expect(view.showSpells).toBe(false);
    expect(view.ready).toBe(false);
  });

  it('is ready once every pick is made, and reviews them', () => {
    const view = viewOf(character(), answered);

    expect(view.openSlotsText).toBeNull();
    expect(view.ready).toBe(true);
    expect(view.reviewRows.map((row) => row.value)).toEqual([
      'Fighter 3 → 4',
      '+8',
      'STR +2',
      'Longsword',
    ]);
  });

  it('gives no hit points and is not ready without a legal roll', () => {
    const rolled = character({ rules: { ...character().rules, hpType: 'rolled' } });

    for (const hpRoll of [null, 0, 11, 2.5]) {
      const view = viewOf(rolled, { ...answered, hpRoll });
      expect(view.hpGain).toBe(0);
      expect(view.ready).toBe(false);
    }
    expect(viewOf(rolled, { ...answered, hpRoll: 7 }).hpGain).toBe(9);
  });

  it('asks for a subclass only while none is chosen', () => {
    const champion = {
      ref: 'test/champion',
      name: 'Champion',
      unlockLevel: 3,
      grantedSpells: [],
      cantripCounts: [],
      preparedCounts: [],
      spellSlots: [],
      spells: [],
      features: [],
    };
    const withSubclass = { ...fighter, subclasses: [champion] } as unknown as ClassChoice;

    expect(viewOf(character(), answered, withSubclass).subclassMissing).toBe(true);
    const chosen = viewOf(character(), { ...answered, subclassRef: champion.ref }, withSubclass);
    expect(chosen.subclassMissing).toBe(false);
    expect(chosen.chosenSubclass?.name).toBe('Champion');
    expect(chosen.reviewRows.map((row) => row.value)).toContain('Champion');
  });

  it('locks the spells the class already has and counts only the new ones', () => {
    const row = { class: fighter.ref, inSpellbook: false, prepared: true };
    const stored = character({
      spells: [{ ...row, spell: 'test/kept' }],
      cantrips: [{ spell: 'test/light', class: fighter.ref }],
    });
    const view = viewOf(stored, {
      ...answered,
      spells: { spells: [{ ...row, spell: 'test/extra' }], cantrips: [] },
    });

    expect(view.keptSpells).toEqual(['test/light', 'test/kept']);
    expect(view.spellExtra).toBe(true);
    expect(view.ready).toBe(false);
  });

  it('selects what the level adds', () => {
    const context = contextFor(character());

    expect(levelUpSelection(context, viewOf(character()).plan, answered)).toEqual({
      hpRoll: null,
      subclass: null,
      asi: { kind: 'bonuses', bonuses: [{ ability: 'STR', bonus: 2 }] },
      grants: [{ kind: 'weapon_mastery', pickNo: 1, feat: null, item: 'test/longsword' }],
      preparedSpells: [],
      cantrips: [],
    });
  });

  it('has no view when the class content is not installed', () => {
    expect(levelUpView({ ...contextFor(character()), classes: [] }, fresh, t)).toBeNull();
  });
});
