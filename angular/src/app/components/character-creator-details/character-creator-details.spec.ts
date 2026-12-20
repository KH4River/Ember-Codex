import { TestBed } from '@angular/core/testing';

import type { CharacterIdentity, CreationContent } from '@/models/Character';

import { CharacterCreatorDetails } from './character-creator-details';

const identity: CharacterIdentity = {
  alignment: null,
  appearance: null,
  backstory: null,
  personalityTraits: null,
  ideals: null,
  bonds: null,
  flaws: null,
};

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
        ammunition: false,
        description: null,
        weapon: null,
        armour: null,
      },
    ],
    conditions: [{ ref: 'frightened', name: 'Frightened' }],
    languages: [{ ref: 'my-homebrew/old-tongue', name: 'Old Tongue' }],
    backgrounds: [
      {
        ref: 'my-homebrew/wayfarer',
        name: 'Wayfarer',
        abilities: ['DEX', 'CON', 'WIS'],
        originFeats: [{ ref: 'my-homebrew/alert', name: 'Alert' }],
        skills: [{ ref: 'my-homebrew/skyriding', name: 'Skyriding' }],
        tools: [{ ref: 'my-homebrew/smiths-tools', name: "Smith's Tools" }],
        toolChoice: null,
        features: [],
        languages: [],
      },
    ],
    originFeats: [],
    startingEquipment: [],
  };

  const create = async () => {
    await TestBed.configureTestingModule({
      imports: [CharacterCreatorDetails],
    }).compileComponents();

    const fixture = TestBed.createComponent(CharacterCreatorDetails);
    fixture.componentRef.setInput('content', content);
    fixture.componentRef.setInput('languages', []);
    fixture.componentRef.setInput('identity', identity);
    fixture.componentRef.setInput('conditions', []);
    await fixture.whenStable();
    return fixture;
  };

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

  it('adds and removes a chosen language', async () => {
    const fixture = await create();
    const emitted: unknown[] = [];
    fixture.componentInstance.languagesChanged.subscribe((value) => emitted.push(value));

    fixture.componentInstance.toggleLanguage('my-homebrew/old-tongue', true);
    fixture.componentInstance.toggleLanguage('my-homebrew/old-tongue', false);

    expect(emitted).toEqual([
      [{ language: 'my-homebrew/old-tongue' }],
      [],
    ]);
  });

  it('stores an identity field as text, and an empty field as absent', async () => {
    const fixture = await create();
    const emitted: CharacterIdentity[] = [];
    fixture.componentInstance.identityChanged.subscribe((value) => emitted.push(value));

    fixture.componentInstance.setIdentity('alignment', 'Chaotic Good');
    fixture.componentInstance.setIdentity('alignment', '');

    expect(emitted[0].alignment).toBe('Chaotic Good');
    expect(emitted[1].alignment).toBeNull();
    expect(emitted[1].backstory).toBeNull();
  });
});
