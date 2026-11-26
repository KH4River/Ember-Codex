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
    items: [{ ref: 'my-homebrew/longsword', name: 'Longsword' }],
    conditions: [{ ref: 'frightened', name: 'Frightened' }],
    backgrounds: [
      {
        ref: 'my-homebrew/wayfarer',
        abilities: ['DEX', 'CON', 'WIS'],
        originFeats: [{ ref: 'my-homebrew/alert', name: 'Alert' }],
        skills: [{ ref: 'my-homebrew/skyriding', name: 'Skyriding' }],
        tools: [{ ref: 'my-homebrew/smiths-tools', name: "Smith's Tools" }],
      },
    ],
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
    fixture.componentRef.setInput('backgroundAbilities', ['DEX', 'CON', 'WIS']);
    fixture.componentRef.setInput('originFeatChoices', content.backgrounds[0].originFeats);
    fixture.componentRef.setInput('plan', plan);
    fixture.componentRef.setInput('backgroundAsi', []);
    fixture.componentRef.setInput('originFeats', []);
    fixture.componentRef.setInput('skills', []);
    fixture.componentRef.setInput('tools', []);
    fixture.componentRef.setInput('items', []);
    fixture.componentRef.setInput('conditions', []);
    await fixture.whenStable();
    return fixture;
  };

  it('emits a +1 bonus for a chosen background ability', async () => {
    const fixture = await create();
    let emitted: unknown;
    fixture.componentInstance.backgroundAsiChanged.subscribe((value) => (emitted = value));

    fixture.componentInstance.toggleBackgroundAbility('DEX', true);

    expect(emitted).toEqual([{ ability: 'DEX', bonus: 1 }]);
  });

  it('refuses a fourth background bonus', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('backgroundAsi', [
      { ability: 'DEX', bonus: 1 },
      { ability: 'CON', bonus: 1 },
      { ability: 'WIS', bonus: 1 },
    ]);
    await fixture.whenStable();
    let emitted = false;
    fixture.componentInstance.backgroundAsiChanged.subscribe(() => (emitted = true));

    fixture.componentInstance.toggleBackgroundAbility('INT', true);

    expect(emitted).toBe(false);
  });

  it('turns one of three chosen abilities into the +2 without allowing another', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('backgroundAsi', [
      { ability: 'DEX', bonus: 1 },
      { ability: 'CON', bonus: 1 },
      { ability: 'WIS', bonus: 1 },
    ]);
    await fixture.whenStable();
    const emitted: unknown[] = [];
    fixture.componentInstance.backgroundAsiChanged.subscribe((value) => emitted.push(value));

    fixture.componentInstance.setDistribution('2/1/1');
    expect(emitted[0]).toEqual([
      { ability: 'DEX', bonus: 2 },
      { ability: 'CON', bonus: 1 },
      { ability: 'WIS', bonus: 1 },
    ]);

    fixture.componentInstance.setPlusTwo('CON');
    expect(emitted[1]).toEqual([
      { ability: 'DEX', bonus: 1 },
      { ability: 'CON', bonus: 2 },
      { ability: 'WIS', bonus: 1 },
    ]);
  });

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

  it('adds an item with quantity one and removes it at zero', async () => {
    const fixture = await create();
    const emitted: unknown[] = [];
    fixture.componentInstance.itemsChanged.subscribe((value) => emitted.push(value));

    fixture.componentInstance.setItemQuantity('my-homebrew/longsword', '1');
    fixture.componentInstance.setItemQuantity('my-homebrew/longsword', '0');

    expect(emitted).toEqual([
      [{ item: 'my-homebrew/longsword', quantity: 1, equipped: false, attuned: false }],
      [],
    ]);
  });
});
