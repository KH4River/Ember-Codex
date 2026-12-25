import { describe, expect, it } from 'vitest';

import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import { canAddClass } from './creationPools';
import { initialRules } from './creationRules';
import { backgroundDetail, emptyContent, originFeatRefs } from './creationSources';
import {
  backStep,
  createLabel,
  creationScreen,
  finishedSteps,
  nextPosition,
  premadeLine,
  previousPosition,
  startPosition,
} from './creationSteps';
import { emptyCharacter } from './emptyCharacter';
import type { ClassChoice } from '../models/Character';

const t = (message: MessageRef): string => translate(EN, message);

const fresh = { mode: null, hasGenerated: false, rebuilding: false };

const sheet = {
  character: emptyCharacter('u'),
  rules: initialRules(),
  origins: { species: [], backgrounds: [] },
  content: emptyContent(),
  classes: [],
  classOptions: {},
  speciesDetail: null,
};

describe('creationScreen', () => {
  it('asks a new character for a starting point', () => {
    expect(creationScreen(true, fresh)).toEqual({
      choosingMode: true,
      showSteps: false,
      hasResult: false,
      showsForm: true,
    });
  });

  it('opens the steps at once when editing', () => {
    const screen = creationScreen(false, fresh);

    expect(screen.choosingMode).toBe(false);
    expect(screen.showSteps).toBe(true);
  });

  it('hides the form of a generated character until it is rebuilt', () => {
    const made = { mode: 'quick-build' as const, hasGenerated: true, rebuilding: false };

    expect(creationScreen(true, made).showsForm).toBe(false);
    expect(creationScreen(true, { ...made, rebuilding: true }).showsForm).toBe(true);
  });
});

describe('creation steps', () => {
  it('starts an edit and a generated character at the review', () => {
    expect(startPosition(false, creationScreen(false, fresh))).toBe('review');
    const made = { mode: 'premade' as const, hasGenerated: true, rebuilding: false };
    expect(startPosition(true, creationScreen(true, made))).toBe('review');
    const guided = { mode: 'step-by-step' as const, hasGenerated: false, rebuilding: false };
    expect(startPosition(true, creationScreen(true, guided))).toBe('rules');
  });

  it('walks forward to the review and back out', () => {
    expect(nextPosition('rules')).toBe('class');
    expect(nextPosition('details')).toBe('review');
    expect(previousPosition('review')).toBe('details');
    expect(previousPosition('rules')).toBeNull();
  });

  it('ticks only the steps that have nothing left to answer', () => {
    const done = finishedSteps(sheet, t);

    expect(done.has('rules')).toBe(true);
    expect(done.has('class')).toBe(false);
    expect(done.has('origin')).toBe(false);
    expect(done.has('gear')).toBe(false);
    expect(done.has('details')).toBe(false);
  });

  it('asks for the class skills in the class step, not in the details', () => {
    const scout = {
      ref: 'test/scout',
      name: 'Scout',
      hitDie: 8,
      savingThrows: ['DEX', 'INT'],
      skills: [],
      tools: [],
      skillChoice: { choose: 2, from: [{ ref: 'test/stealth', name: 'Stealth' }, { ref: 'test/nature', name: 'Nature' }] },
      toolChoice: null,
      subclasses: [],
      grantSlots: [],
      cantripCounts: [],
      preparedCounts: [],
      spellSlots: [],
      armourTypes: [],
      weaponCategories: [],
      multiclassPrereqs: [],
      features: [],
    } as unknown as ClassChoice;
    const character = {
      ...sheet.character,
      name: 'Rin',
      classes: [{ class: scout.ref, level: 1, subclass: null }],
    };
    const open = finishedSteps({ ...sheet, classes: [scout], character }, t);
    const answered = {
      ...character,
      skills: ['test/stealth', 'test/nature'].map((skill) => ({
        skill,
        proficient: true,
        expertise: false,
      })),
    };
    const done = finishedSteps({ ...sheet, classes: [scout], character: answered }, t);

    expect(open.has('class')).toBe(false);
    expect(open.has('details')).toBe(true);
    expect(done.has('class')).toBe(true);
  });

  it('keeps the class step open while a class feature still asks for a choice', () => {
    const style = {
      ref: 'test/fighting-style',
      name: 'Fighting Style',
      description: '',
      level: 1,
      grantedSpells: [],
      choices: [{ key: 'style', kind: 'ability', choose: 1, counts: [], options: [] }],
    };
    const fighter = {
      ref: 'test/fighter',
      name: 'Fighter',
      hitDie: 10,
      savingThrows: ['STR', 'CON'],
      skills: [],
      tools: [],
      skillChoice: null,
      toolChoice: null,
      subclasses: [],
      grantSlots: [],
      cantripCounts: [],
      preparedCounts: [],
      spellSlots: [],
      armourTypes: [],
      weaponCategories: [],
      multiclassPrereqs: [],
      features: [style],
    } as unknown as ClassChoice;
    const character = {
      ...sheet.character,
      classes: [{ class: fighter.ref, level: 1, subclass: null }],
    };
    const answered = {
      ...character,
      featureChoices: [
        { feature: style.ref, choiceKey: 'style', pickNo: 1, payload: { ability: 'STR' as const } },
      ],
    };

    expect(finishedSteps({ ...sheet, classes: [fighter], character }, t).has('class')).toBe(false);
    expect(finishedSteps({ ...sheet, classes: [fighter], character: answered }, t).has('class')).toBe(
      true,
    );
  });

  it('ticks the origin once species, background and bonuses are set', () => {
    const character = {
      ...sheet.character,
      species: 'test/human',
      background: 'test/sage',
      backgroundAsi: [
        { ability: 'INT' as const, bonus: 2 as const },
        { ability: 'WIS' as const, bonus: 1 as const },
      ],
    };

    expect(finishedSteps({ ...sheet, character }, t).has('origin')).toBe(true);
  });

  it('names the button after what it does', () => {
    expect(createLabel(true, [], false, t)).toBe('Create character');
    expect(createLabel(false, [], false, t)).toBe('Save character');
    expect(createLabel(true, ['x'], false, t)).toBe('Save with unresolved choices');
    expect(createLabel(true, [], true, t)).toBe('Saving…');
  });

  it('lists a premade with its level, class, species and pack', () => {
    const premade = { ref: 'my-pack/bruenor', className: 'Fighter', speciesName: 'Dwarf' };

    expect(premadeLine(premade, t)).toBe('Level 1 Fighter · Dwarf · my-pack');
  });
});

describe('back', () => {
  const chooser = creationScreen(true, fresh);
  const made = { mode: 'quick-build' as const, hasGenerated: true, rebuilding: false };

  it('leaves from the mode choice', () => {
    expect(backStep(true, null, chooser, 'rules')).toBe('leave');
  });

  it('closes a form to the mode choice, or to the character it already built', () => {
    const form = { mode: 'premade' as const, hasGenerated: false, rebuilding: false };
    expect(backStep(true, 'premade', creationScreen(true, form), 'rules')).toBe('chooseMode');
    const again = creationScreen(true, { ...made, rebuilding: true });
    expect(backStep(true, 'quick-build', again, 'review')).toBe('closeForm');
  });

  it('walks the steps and leaves them from the first', () => {
    const screen = creationScreen(true, made);
    expect(backStep(true, 'quick-build', screen, 'review')).toEqual({ to: 'details' });
    expect(backStep(true, 'quick-build', screen, 'rules')).toBe('chooseMode');
    expect(backStep(false, null, creationScreen(false, fresh), 'rules')).toBe('leave');
  });
});

describe('reads for a step', () => {
  const character = {
    ...sheet.character,
    background: 'test/sage',
    originFeats: [
      { feat: 'test/alert', origin: 'background' as const },
      { feat: 'test/lucky', origin: 'species' as const },
    ],
  };
  const content = { ...emptyContent(), backgrounds: [{ ref: 'test/sage' } as never] };

  it('finds the chosen background and each origin of feats', () => {
    expect(backgroundDetail({ ...sheet, content }, character)).toEqual({ ref: 'test/sage' });
    expect(originFeatRefs(character, 'species')).toEqual(['test/lucky']);
  });

  it('offers another class only while one is left below level 20', () => {
    const classes = [{ ref: 'a' } as never];

    expect(canAddClass({ ...sheet, classes }, sheet.character)).toBe(true);
    expect(canAddClass(sheet, sheet.character)).toBe(false);
  });
});
