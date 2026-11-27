import { TestBed } from '@angular/core/testing';

import type { CharacterItem, CreationContent, ItemDetail } from '@/models/Character';

import { CharacterCreatorEquipment } from './character-creator-equipment';

function detail(ref: string, name: string, requiresAttunement: boolean): ItemDetail {
  return {
    ref,
    name,
    weight: 1,
    costCp: 100,
    requiresAttunement,
    weapon: null,
    armour: null,
  };
}

const content: CreationContent = {
  skills: [],
  tools: [],
  items: [
    detail('my-homebrew/longsword', 'Longsword', false),
    detail('my-homebrew/ring-one', 'Ring One', true),
    detail('my-homebrew/ring-two', 'Ring Two', true),
    detail('my-homebrew/ring-three', 'Ring Three', true),
    detail('my-homebrew/ring-four', 'Ring Four', true),
  ],
  conditions: [],
  languages: [],
  backgrounds: [],
  originFeats: [],
};

function carried(ref: string, attuned = false): CharacterItem {
  return { item: ref, quantity: 1, equipped: false, attuned };
}

describe('CharacterCreatorEquipment', () => {
  const create = async (items: CharacterItem[] = []) => {
    await TestBed.configureTestingModule({
      imports: [CharacterCreatorEquipment],
    }).compileComponents();

    const fixture = TestBed.createComponent(CharacterCreatorEquipment);
    fixture.componentRef.setInput('content', content);
    fixture.componentRef.setInput('items', items);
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

  it('emits equipped and attuned changes for a carried item', async () => {
    const fixture = await create([carried('my-homebrew/ring-one')]);
    const emitted: CharacterItem[][] = [];
    fixture.componentInstance.itemsChanged.subscribe((value) => emitted.push(value));

    fixture.componentInstance.setEquipped('my-homebrew/ring-one', true);
    fixture.componentInstance.setAttuned('my-homebrew/ring-one', true);

    expect(emitted).toEqual([
      [
        {
          item: 'my-homebrew/ring-one',
          quantity: 1,
          equipped: true,
          attuned: false,
        },
      ],
      [
        {
          item: 'my-homebrew/ring-one',
          quantity: 1,
          equipped: false,
          attuned: true,
        },
      ],
    ]);
  });

  it('refuses a fourth attunement with a message naming the cap', async () => {
    const fixture = await create([
      carried('my-homebrew/ring-one', true),
      carried('my-homebrew/ring-two', true),
      carried('my-homebrew/ring-three', true),
      carried('my-homebrew/ring-four'),
    ]);
    let emitted = false;
    fixture.componentInstance.itemsChanged.subscribe(() => (emitted = true));

    fixture.componentInstance.setAttuned('my-homebrew/ring-four', true);
    await fixture.whenStable();

    expect(emitted).toBe(false);
    expect(fixture.componentInstance.warning()).toContain('at most 3 items');
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Unattune one first');
  });

  it('accepts the fourth attunement once one is released', async () => {
    const fixture = await create([
      carried('my-homebrew/ring-one', true),
      carried('my-homebrew/ring-two', true),
      carried('my-homebrew/ring-three', true),
      carried('my-homebrew/ring-four'),
    ]);
    const emitted: CharacterItem[][] = [];
    fixture.componentInstance.itemsChanged.subscribe((value) => emitted.push(value));

    fixture.componentInstance.setAttuned('my-homebrew/ring-one', false);
    fixture.componentRef.setInput('items', emitted[0]);
    fixture.componentInstance.setAttuned('my-homebrew/ring-four', true);

    expect(emitted).toHaveLength(2);
    expect(emitted[1].find((entry) => entry.item === 'my-homebrew/ring-four')?.attuned).toBe(true);
    expect(fixture.componentInstance.warning()).toBeNull();
  });

  it('shows the attunement count and only attunes items that require it', async () => {
    const fixture = await create([
      carried('my-homebrew/longsword'),
      carried('my-homebrew/ring-one', true),
    ]);
    await fixture.whenStable();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('1 of 3 items attuned');
    expect(fixture.componentInstance.carriedItems()).toEqual([
      {
        item: carried('my-homebrew/longsword'),
        detail: content.items[0],
      },
      {
        item: carried('my-homebrew/ring-one', true),
        detail: content.items[1],
      },
    ]);
  });
});
