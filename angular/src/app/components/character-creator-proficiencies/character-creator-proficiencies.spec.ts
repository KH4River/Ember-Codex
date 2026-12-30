import { TestBed } from '@angular/core/testing';

import { skillGroup, toolGroup } from '@/characters/creationDetails';
import type { CreationContent, ProficiencyPlan } from '@/models/Character';

import { CharacterCreatorProficiencies } from './character-creator-proficiencies';

describe('CharacterCreatorProficiencies', () => {
  const content = {
    skills: [
      { ref: 'my-homebrew/skyriding', name: 'Skyriding' },
      { ref: 'my-homebrew/stealth', name: 'Stealth' },
    ],
    tools: [
      { ref: 'my-homebrew/smiths-tools', name: "Smith's Tools" },
      { ref: 'my-homebrew/thieves-tools', name: "Thieves' Tools" },
    ],
  } as CreationContent;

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
    armourTypes: [],
    weaponCategories: [],
  };

  const create = async () => {
    await TestBed.configureTestingModule({
      imports: [CharacterCreatorProficiencies],
    }).compileComponents();

    const fixture = TestBed.createComponent(CharacterCreatorProficiencies);
    const t = () => '';
    fixture.componentRef.setInput('view', {
      plan,
      skills: skillGroup(plan, [], [], content.skills, t),
      tools: toolGroup(plan, [], [], content.tools, t),
    });
    fixture.componentRef.setInput('skills', []);
    fixture.componentRef.setInput('tools', []);
    await fixture.whenStable();
    return fixture;
  };

  it('keeps a granted skill locked and counts the class choice', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('skills', [
      { skill: 'my-homebrew/skyriding', proficient: true, expertise: false },
    ]);
    await fixture.whenStable();
    const emitted: unknown[] = [];
    fixture.componentInstance.skillsChanged.subscribe((value) => emitted.push(value));

    fixture.componentInstance.toggleSkill('my-homebrew/stealth', true);
    fixture.componentInstance.toggleSkill('my-homebrew/skyriding', false);

    expect(emitted).toEqual([
      [
        { skill: 'my-homebrew/skyriding', proficient: true, expertise: false },
        { skill: 'my-homebrew/stealth', proficient: true, expertise: false },
      ],
    ]);
    expect(fixture.componentInstance.isSkillSelected('my-homebrew/skyriding')).toBe(true);
  });

  it('does not offer Expertise outside a feature choice', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('skills', [
      { skill: 'my-homebrew/skyriding', proficient: true, expertise: false },
    ]);
    await fixture.whenStable();

    expect(fixture.nativeElement.textContent).not.toContain('Expertise doubles');
  });
});
