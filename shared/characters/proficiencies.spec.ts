import type { BackgroundDetail, ClassChoice, ProficiencyPlan } from '../models/Character';

import {
  buildProficiencyPlan,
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
        skills: [{ skill: 'pack/athletics', proficient: true }],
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
          { skill: 'pack/insight', proficient: true },
          { skill: 'pack/stealth', proficient: true },
          { skill: 'pack/athletics', proficient: true },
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
          { skill: 'pack/athletics', proficient: true },
          { skill: 'pack/stealth', proficient: true },
        ],
        [],
      ),
    ).toEqual({
      skills: [
        { skill: 'pack/insight', proficient: true },
        { skill: 'pack/athletics', proficient: true },
      ],
      tools: [{ tool: 'pack/calligraphers', proficient: true }],
    });
  });
});
