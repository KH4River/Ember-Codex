import type { BackgroundDetail, ClassChoice, ProficiencyPlan } from '../models/Character';

import {
  buildProficiencyPlan,
  buildProficiencyPlanFor,
  proficiencyProblems,
  syncProficiencies,
} from './proficiencies';

const background: BackgroundDetail = {
  ref: 'pack/acolyte',
  name: 'Acolyte',
  abilities: ['INT', 'WIS', 'CHA'],
  originFeats: [],
  skills: [{ ref: 'pack/insight', name: 'Insight' }],
  tools: [{ ref: 'pack/calligraphers', name: "Calligrapher's Supplies" }],
  toolChoice: null,
  features: [],
  languages: [],
};

const fighter: ClassChoice = {
  ref: 'pack/fighter',
  name: 'Fighter',
  hitDie: 10,
  savingThrows: ['STR', 'CON'],
  skills: [],
  tools: [],
  skillChoice: {
    choose: 2,
    from: [
      { ref: 'pack/insight', name: 'Insight' },
      { ref: 'pack/athletics', name: 'Athletics' },
      { ref: 'pack/acrobatics', name: 'Acrobatics' },
    ],
  },
  toolChoice: null,
  subclasses: [],
  grantSlots: [],
  cantripCounts: [],
  preparedCounts: [],
  spellSlots: [],
  slotRecovery: null,
  masteryCategories: [],
  armourTypes: [],
  multiclassPrereqs: [],
  spellcastingAbility: null,
  castingProgression: 'none',
  weaponCategories: [],
  features: [],
};

const plan = (): ProficiencyPlan => buildProficiencyPlan(background, fighter, undefined);

describe('proficiency plan', () => {
  it('locks the background grant and removes it from the choice pool', () => {
    expect(plan().grantedSkills).toEqual([{ ref: 'pack/insight', name: 'Insight' }]);
    expect(plan().skillChoice?.from).toEqual([
      { ref: 'pack/athletics', name: 'Athletics' },
      { ref: 'pack/acrobatics', name: 'Acrobatics' },
    ]);
    expect(plan().grantedTools).toEqual([
      { ref: 'pack/calligraphers', name: "Calligrapher's Supplies" },
    ]);
  });

  it('reports a missing grant, an outside pick and a wrong count', () => {
    expect(
      proficiencyProblems(plan(), {
        skills: [{ skill: 'pack/athletics', proficient: true, expertise: false }],
        tools: [],
      }),
    ).toEqual([
      'the skill "pack/insight" is granted but missing',
      'the class requires 2 skill choices, but the character has 1',
      'the tool "pack/calligraphers" is granted but missing',
    ]);

    expect(
      proficiencyProblems(plan(), {
        skills: [
          { skill: 'pack/insight', proficient: true, expertise: false },
          { skill: 'pack/stealth', proficient: true, expertise: false },
          { skill: 'pack/athletics', proficient: true, expertise: false },
        ],
        tools: [{ tool: 'pack/calligraphers', proficient: true }],
      }),
    ).toContain('"pack/stealth" is not one of the class\'s skill choices');
  });

  it('adds fixed grants and drops choices the plan no longer allows', () => {
    expect(
      syncProficiencies(
        plan(),
        [
          { skill: 'pack/athletics', proficient: true, expertise: false },
          { skill: 'pack/stealth', proficient: true, expertise: false },
        ],
        [],
      ),
    ).toEqual({
      skills: [
        { skill: 'pack/insight', proficient: true, expertise: false },
        { skill: 'pack/athletics', proficient: true, expertise: false },
      ],
      tools: [{ tool: 'pack/calligraphers', proficient: true }],
    });
  });

  it('adds up the choice count when a character has two classes', () => {
    const wizard: ClassChoice = {
      ...fighter,
      ref: 'pack/wizard',
      name: 'Wizard',
      skillChoice: {
        choose: 1,
        from: [
          { ref: 'pack/arcana', name: 'Arcana' },
          { ref: 'pack/history', name: 'History' },
        ],
      },
    };

    const twoClasses = buildProficiencyPlanFor(background, [fighter, wizard], []);

    expect(twoClasses.skillChoice).toEqual({
      choose: 3,
      from: [
        { ref: 'pack/athletics', name: 'Athletics' },
        { ref: 'pack/acrobatics', name: 'Acrobatics' },
        { ref: 'pack/arcana', name: 'Arcana' },
        { ref: 'pack/history', name: 'History' },
      ],
    });
  });
});
