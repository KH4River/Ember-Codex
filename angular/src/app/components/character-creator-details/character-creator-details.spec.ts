import { TestBed } from '@angular/core/testing';

import type { CreationContent, ProficiencyPlan } from '@/models/Character';

import { CharacterCreatorDetails } from './character-creator-details';

describe('CharacterCreatorDetails', () => {
  const content: CreationContent = {
    skills: [
      { ref: 'my-homebrew/skyriding', name: 'Skyriding' },
      { ref: 'my-homebrew/stealth', name: 'Stealth' },
    ],
    tools: [
      { ref: 'my-homebrew/smiths-tools', name: "Smith's Tools" },
      { ref: 'my-homebrew/thieves-tools', name: "Thieves' Tools" },
    ],
    items: [
      {
        ref: 'my-homebrew/longsword',
        name: 'Longsword',
        weight: 3,
        costCp: 1500,
        requiresAttunement: false,
        weapon: null,
        armour: null,
      },
    ],
    conditions: [{ ref: 'frightened', name: 'Frightened' }],
    backgrounds: [
      {
        ref: 'my-homebrew/wayfarer',
        name: 'Wayfarer',
        abilities: ['DEX', 'CON', 'WIS'],
        originFeats: [{ ref: 'my-homebrew/alert', name: 'Alert' }],
        skills: [{ ref: 'my-homebrew/skyriding', name: 'Skyriding' }],
        tools: [{ ref: 'my-homebrew/smiths-tools', name: "Smith's Tools" }],
        features: [],
        languages: [],
      },
    ],
    originFeats: [],
  };

  const plan: ProficiencyPlan = {
    grantedSkills: [{ ref: 'my-homebrew/skyriding', name: 'Skyriding' }],
    skillChoice: {
      choose: 1,
      from: [{ ref: 'my-homebrew/stealth', name: 'Stealth' }],
    },
    grantedTools: [{ ref: 'my-homebrew/smiths-tools', name: "Smith's Tools" }],
    toolChoice: {
      choose: 1,
      from: [{ ref: 'my-homebrew/thieves-tools', name: "Thieves' Tools" }],
    },
  };

  const create = async () => {
    await TestBed.configureTestingModule({
      imports: [CharacterCreatorDetails],
    }).compileComponents();

    const fixture = TestBed.createComponent(CharacterCreatorDetails);
    fixture.componentRef.setInput('content', content);
    fixture.componentRef.setInput('plan', plan);
    fixture.componentRef.setInput('skills', []);
    fixture.componentRef.setInput('tools', []);
    fixture.componentRef.setInput('conditions', []);
    await fixture.whenStable();
    return fixture;
  };

  it('keeps a granted skill locked and counts the class choice', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('skills', [
      { skill: 'my-homebrew/skyriding', proficient: true },
    ]);
    await fixture.whenStable();
    const emitted: unknown[] = [];
    fixture.componentInstance.skillsChanged.subscribe((value) => emitted.push(value));

    fixture.componentInstance.toggleSkill('my-homebrew/stealth', true);
    fixture.componentInstance.toggleSkill('my-homebrew/skyriding', false);

    expect(emitted).toEqual([
      [
        { skill: 'my-homebrew/skyriding', proficient: true },
        { skill: 'my-homebrew/stealth', proficient: true },
      ],
    ]);
    expect(fixture.componentInstance.isSkillSelected('my-homebrew/skyriding')).toBe(true);
  });

  it('adds and removes a condition', async () => {
    const fixture = await create();
    const emitted: unknown[] = [];
    fixture.componentInstance.conditionsChanged.subscribe((value) => emitted.push(value));

    fixture.componentInstance.toggleCondition('frightened', true);
    fixture.componentInstance.toggleCondition('frightened', false);

    expect(emitted).toEqual([
      [{ condition: 'frightened', remainingRounds: null, severity: 1 }],
      [],
    ]);
  });
});
