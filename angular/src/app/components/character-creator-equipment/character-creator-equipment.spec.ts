import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { ReplaySubject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { HomebrewItemForm } from '@/components/homebrew-item-form/homebrew-item-form';
import type { CreatedItem } from '@/models/CustomItem';
import type { EquipmentState } from '@/characters/creationChanges';
import { HomebrewService } from '@/homebrew/homebrew.service';

import type {
  CharacterItem,
  CreationContent,
  ItemDetail,
  StartingEquipmentDetail,
} from '@/models/Character';
import type { Ref } from '@/models/ContentPack';

import {
  CharacterCreatorEquipment,
} from './character-creator-equipment';

function detail(ref: string, name: string, requiresAttunement: boolean): ItemDetail {
  return {
    ref,
    name,
    weight: 1,
    costCp: 100,
    requiresAttunement,
    ammunition: false,
    description: null,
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
  startingEquipment: [],
};

function carried(ref: string, attuned = false): CharacterItem {
  return { item: ref, quantity: 1, equipped: false, attuned };
}

const fighterKit: StartingEquipmentDetail = {
  ref: 'my-homebrew/fighter-kit',
  name: 'Fighter Kit',
  ownerKind: 'class',
  owner: 'my-homebrew/fighter',
  entries: [
    {
      entryNo: 1,
      kind: 'item',
      item: 'my-homebrew/longsword',
      name: 'Longsword',
      quantity: 1,
      moneyCp: null,
      from: [],
    },
    {
      entryNo: 2,
      kind: 'money',
      item: null,
      name: null,
      quantity: null,
      moneyCp: 1500,
      from: [],
    },
  ],
};

const wayfarerKit: StartingEquipmentDetail = {
  ref: 'my-homebrew/wayfarer-kit',
  name: 'Wayfarer Kit',
  ownerKind: 'background',
  owner: 'my-homebrew/wayfarer',
  entries: [
    {
      entryNo: 1,
      kind: 'money',
      item: null,
      name: null,
      quantity: null,
      moneyCp: 200,
      from: [],
    },
  ],
};

interface CreateOptions {
  classPackages?: StartingEquipmentDetail[];
  backgroundPackages?: StartingEquipmentDetail[];
  goldCp?: number;
  startingOptions?: Ref[];
  allowCustomEquipment?: boolean;
}

describe('CharacterCreatorEquipment', () => {
  const create = async (items: CharacterItem[] = [], options: CreateOptions = {}) => {
    await TestBed.configureTestingModule({
      imports: [CharacterCreatorEquipment],
    }).compileComponents();

    const fixture = TestBed.createComponent(CharacterCreatorEquipment);
    fixture.componentRef.setInput('content', content);
    fixture.componentRef.setInput('classPackages', options.classPackages ?? []);
    fixture.componentRef.setInput('backgroundPackages', options.backgroundPackages ?? []);
    fixture.componentRef.setInput('items', items);
    fixture.componentRef.setInput('goldCp', options.goldCp ?? 0);
    fixture.componentRef.setInput('startingOptions', options.startingOptions ?? []);
    fixture.componentRef.setInput('purchases', []);
    fixture.componentRef.setInput('allowCustomEquipment', options.allowCustomEquipment ?? false);
    await fixture.whenStable();
    return fixture;
  };

  it('adds an item with quantity one and removes it at zero when no package exists', async () => {
    const fixture = await create();
    const emitted: CharacterItem[][] = [];
    fixture.componentInstance.equipmentChanged.subscribe((value) => emitted.push(value.items));

    fixture.componentInstance.stepItem('my-homebrew/longsword', 1);
    fixture.componentRef.setInput('items', emitted[0]);
    fixture.componentInstance.stepItem('my-homebrew/longsword', -1);

    expect(emitted).toEqual([
      [{ item: 'my-homebrew/longsword', quantity: 1, equipped: false, attuned: false }],
      [],
    ]);
  });

  it('enables the manual list when a class or background has no package', async () => {
    const fixture = await create();

    expect(fixture.componentInstance.manualFallback()).toBe(true);
    expect(fixture.componentInstance.customAllowed()).toBe(true);
  });

  it('leaves the manual list off when both packages exist', async () => {
    const fixture = await create([], {
      classPackages: [fighterKit],
      backgroundPackages: [wayfarerKit],
    });

    expect(fixture.componentInstance.manualFallback()).toBe(false);
    expect(fixture.componentInstance.customAllowed()).toBe(false);
  });

  it('emits equipped and attuned changes for a carried item', async () => {
    const fixture = await create([carried('my-homebrew/ring-one')]);
    const emitted: CharacterItem[][] = [];
    fixture.componentInstance.equipmentChanged.subscribe((value) => emitted.push(value.items));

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
    fixture.componentInstance.equipmentChanged.subscribe(() => (emitted = true));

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
    fixture.componentInstance.equipmentChanged.subscribe((value) => emitted.push(value.items));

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

  it('writes the chosen class and background package with their gold', async () => {
    const fixture = await create([], {
      classPackages: [fighterKit],
      backgroundPackages: [wayfarerKit],
    });
    const emitted: EquipmentState[] = [];
    fixture.componentInstance.equipmentChanged.subscribe((value) => emitted.push(value));

    fixture.componentInstance.selectPackage('class', fighterKit.ref);
    fixture.componentRef.setInput('startingOptions', emitted[0].startingOptions);
    fixture.componentInstance.selectPackage('background', wayfarerKit.ref);

    expect(emitted.at(-1)).toEqual({
      items: [
        { item: 'my-homebrew/longsword', quantity: 1, equipped: false, attuned: false },
      ],
      goldCp: 1700,
      startingOptions: [fighterKit.ref, wayfarerKit.ref],
      purchases: [],
    });
  });

  it('refuses a custom purchase the package gold cannot cover', async () => {
    const fixture = await create([], {
      classPackages: [fighterKit],
      backgroundPackages: [wayfarerKit],
      startingOptions: [fighterKit.ref, wayfarerKit.ref],
      goldCp: 1700,
      allowCustomEquipment: true,
    });
    const emitted: EquipmentState[] = [];
    fixture.componentInstance.equipmentChanged.subscribe((value) => emitted.push(value));

    fixture.componentInstance.stepItem('my-homebrew/ring-one', 1);
    // Seventeen copies spend all 1700 cp, so the next is refused.
    fixture.componentRef.setInput('purchases', [
      { item: 'my-homebrew/ring-one', quantity: 17, costCp: 1700 },
    ]);
    fixture.componentInstance.stepItem('my-homebrew/ring-one', 1);

    expect(emitted).toHaveLength(1);
    expect(emitted[0].purchases).toEqual([
      { item: 'my-homebrew/ring-one', quantity: 1, costCp: 100 },
    ]);
    expect(fixture.componentInstance.warning()).toContain('only');
  });

  it('folds the shop into types and opens the matches of a search', async () => {
    const fixture = await create();
    const host = fixture.nativeElement as HTMLElement;
    const heads = () => Array.from(host.querySelectorAll<HTMLButtonElement>('.category-head'));
    const names = () =>
      Array.from(host.querySelectorAll('.item-name'), (row) => row.firstChild?.textContent?.trim());

    expect(heads()).toHaveLength(4);
    expect(names()).toEqual([]);

    heads()[3].click();
    await fixture.whenStable();
    expect(names()).toHaveLength(5);
    expect(host.querySelector<HTMLButtonElement>('.step-button')?.disabled).toBe(true);

    heads()[3].click();
    fixture.componentInstance.itemFilter.set('long');
    await fixture.whenStable();
    expect(heads()).toHaveLength(1);
    expect(names()).toEqual(['Longsword']);
  });

  it('offers the item form even when custom purchases are switched off', async () => {
    const fixture = await create([], { allowCustomEquipment: false });

    const buttons = Array.from(fixture.nativeElement.querySelectorAll('button')) as HTMLButtonElement[];
    const author = buttons.find((button) => (button.textContent ?? '').includes('New item'));

    expect(author).toBeDefined();
  });

  it('opens the item form and hands the new ref to the host', async () => {
    const afterClosed = new ReplaySubject<CreatedItem | undefined>(1);
    const open = vi.fn(() => ({ afterClosed: () => afterClosed.asObservable() }));
    const itemFormOptions = vi.fn(async () => ({
      abilities: [],
      categories: [],
      damageTypes: [],
      masteries: [],
      properties: [],
      rollScopes: [],
      conditions: [],
      languages: [],
      classes: [],
      ammunition: [],
    }));

    await TestBed.configureTestingModule({
      imports: [CharacterCreatorEquipment],
      providers: [
        { provide: MatDialog, useValue: { open } },
        { provide: HomebrewService, useValue: { itemFormOptions } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(CharacterCreatorEquipment);
    fixture.componentRef.setInput('content', content);
    fixture.componentRef.setInput('classPackages', []);
    fixture.componentRef.setInput('backgroundPackages', []);
    fixture.componentRef.setInput('items', []);
    fixture.componentRef.setInput('goldCp', 0);
    fixture.componentRef.setInput('startingOptions', []);
    fixture.componentRef.setInput('purchases', []);
    fixture.componentRef.setInput('allowCustomEquipment', false);

    const emitted: string[] = [];
    fixture.componentInstance.itemCreated.subscribe((ref) => emitted.push(ref));

    const pending = fixture.componentInstance.newItem();
    afterClosed.next({ ref: 'ember-custom/key', input: { name: 'Rusty Key', weight: 0, costCp: 0, requiresAttunement: false } });
    afterClosed.complete();
    await pending;

    expect(open).toHaveBeenCalledWith(HomebrewItemForm, expect.objectContaining({ data: expect.anything() }));
    expect(emitted).toEqual(['ember-custom/key']);
  });
});
