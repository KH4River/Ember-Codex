import { TestBed } from '@angular/core/testing';

import type { CreationContent } from '@/models/Character';

import { CharacterCreatorEquipment } from './character-creator-equipment';

describe('CharacterCreatorEquipment', () => {
  const content: CreationContent = {
    skills: [],
    tools: [],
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
    conditions: [],
    backgrounds: [],
  };

  const create = async () => {
    await TestBed.configureTestingModule({
      imports: [CharacterCreatorEquipment],
    }).compileComponents();

    const fixture = TestBed.createComponent(CharacterCreatorEquipment);
    fixture.componentRef.setInput('content', content);
    fixture.componentRef.setInput('items', []);
    await fixture.whenStable();
    return fixture;
  };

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
