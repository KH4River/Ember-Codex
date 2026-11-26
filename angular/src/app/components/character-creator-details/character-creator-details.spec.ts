import { TestBed } from '@angular/core/testing';

import type { CreationContent } from '@/models/Character';

import { CharacterCreatorDetails } from './character-creator-details';

describe('CharacterCreatorDetails', () => {
  const content: CreationContent = {
    skills: [{ ref: 'my-homebrew/skyriding', name: 'Skyriding' }],
    tools: [{ ref: 'my-homebrew/smiths-tools', name: "Smith's Tools" }],
    items: [{ ref: 'my-homebrew/longsword', name: 'Longsword' }],
    conditions: [{ ref: 'frightened', name: 'Frightened' }],
    backgrounds: [
      {
        ref: 'my-homebrew/wayfarer',
        abilities: ['DEX', 'CON', 'WIS'],
        originFeats: [{ ref: 'my-homebrew/alert', name: 'Alert' }],
      },
    ],
  };

  const create = async () => {
    await TestBed.configureTestingModule({
      imports: [CharacterCreatorDetails],
    }).compileComponents();

    const fixture = TestBed.createComponent(CharacterCreatorDetails);
    fixture.componentRef.setInput('content', content);
    fixture.componentRef.setInput('backgroundAbilities', ['DEX', 'CON', 'WIS']);
    fixture.componentRef.setInput('originFeatChoices', content.backgrounds[0].originFeats);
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

  it('allows one +2 and refuses a second', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('backgroundAsi', [
      { ability: 'DEX', bonus: 1 },
      { ability: 'CON', bonus: 1 },
      { ability: 'WIS', bonus: 1 },
    ]);
    await fixture.whenStable();
    const emitted: unknown[] = [];
    fixture.componentInstance.backgroundAsiChanged.subscribe((value) => emitted.push(value));

    fixture.componentInstance.setBackgroundBonus('DEX', '2');
    expect(emitted[0]).toEqual([
      { ability: 'DEX', bonus: 2 },
      { ability: 'CON', bonus: 1 },
      { ability: 'WIS', bonus: 1 },
    ]);

    fixture.componentRef.setInput('backgroundAsi', [
      { ability: 'DEX', bonus: 2 },
      { ability: 'CON', bonus: 1 },
      { ability: 'WIS', bonus: 1 },
    ]);
    await fixture.whenStable();
    emitted.length = 0;
    fixture.componentInstance.setBackgroundBonus('CON', '2');

    expect(emitted).toEqual([]);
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
