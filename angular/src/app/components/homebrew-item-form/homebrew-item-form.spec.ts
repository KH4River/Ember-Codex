import { TestBed } from '@angular/core/testing';
import { MatDialogRef } from '@angular/material/dialog';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { CreatedItem, CustomItemInput, ItemFormOptions } from '@/models/CustomItem';
import type { CustomItemResult } from '@/characters/customItems';
import { HomebrewService } from '@/homebrew/homebrew.service';

import { HomebrewItemForm } from './homebrew-item-form';

/** The form is the one place every entry point shares: the popup in the
 *  equipment step, the popup in the inventory and the Creation page. These
 *  cases cover what it sends and what it refuses, not the dialog around it. */

const options: ItemFormOptions = {
  abilities: ['STR', 'DEX', 'WIS'],
  categories: ['simple_melee', 'martial_melee'],
  damageTypes: ['fire', 'slashing'],
  masteries: ['sap'],
  properties: ['versatile', 'finesse'],
  rollScopes: ['attack_roll', 'save'],
  conditions: [{ ref: 'test-fright', name: 'Frightened' }],
  languages: [{ ref: 'test-tongue', name: 'Test Tongue' }],
  classes: [{ ref: 'test/mage', name: 'Mage' }],
  ammunition: [{ ref: 'srd-5.2.1/arrow', name: 'Arrow' }],
};

describe('HomebrewItemForm', () => {
  const create = vi.fn<(input: CustomItemInput) => Promise<CustomItemResult>>();

  const close = vi.fn();

  const open = async (inDialog = false) => {
    create.mockResolvedValue({ ok: true, ref: 'ember-custom/key' });
    await TestBed.configureTestingModule({
      imports: [HomebrewItemForm],
      providers: [
        { provide: HomebrewService, useValue: { create } },
        { provide: MatDialogRef, useValue: inDialog ? { close } : null },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(HomebrewItemForm);
    fixture.componentRef.setInput('options', options);
    await fixture.whenStable();
    return fixture;
  };

  const element = (fixture: Awaited<ReturnType<typeof open>>, selector: string) =>
    fixture.nativeElement.querySelector(selector) as HTMLElement;

  const typeName = async (fixture: Awaited<ReturnType<typeof open>>, value: string) => {
    const input = element(fixture, 'input[type="text"]') as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  };

  const button = (fixture: Awaited<ReturnType<typeof open>>, text: string) =>
    (Array.from(fixture.nativeElement.querySelectorAll('button')) as HTMLButtonElement[]).find(
      (candidate) => (candidate.textContent ?? '').trim() === text,
    );

  beforeEach(() => {
    create.mockReset();
    close.mockReset();
  });

  it('creates an item from a name alone', async () => {
    const fixture = await open();
    const saved: CreatedItem[] = [];
    fixture.componentInstance.saved.subscribe((value) => saved.push(value));

    await typeName(fixture, 'Rusty Key');
    element(fixture, 'form').dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(create).toHaveBeenCalledWith({
      name: 'Rusty Key',
      weight: 0,
      costCp: 0,
      requiresAttunement: false,
    });
    expect(saved).toEqual([
      {
        ref: 'ember-custom/key',
        input: expect.objectContaining({ name: 'Rusty Key' }),
      },
    ]);
  });

  it('sends the weapon block only when it is switched on', async () => {
    const fixture = await open();

    expect(element(fixture, 'input[placeholder="1d8"]')).toBeNull();
    element(fixture, 'fieldset button[role="switch"]').click();
    await fixture.whenStable();

    expect(element(fixture, 'input[placeholder="1d8"]')).not.toBeNull();
  });

  it('reports the problems the writer returned instead of closing', async () => {
    const fixture = await open();
    create.mockResolvedValue({ ok: false, problems: ['An item needs a name.'] });
    const saved: CreatedItem[] = [];
    fixture.componentInstance.saved.subscribe((value) => saved.push(value));

    element(fixture, 'form').dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(element(fixture, '[role="alert"]').textContent).toContain('An item needs a name.');
    expect(saved).toEqual([]);
  });

  it('turns a cleared number box into zero, not into a refusal', async () => {
    const fixture = await open();
    await typeName(fixture, 'Rope');
    const weight = element(fixture, 'input[type="number"]') as HTMLInputElement;
    weight.value = '';
    weight.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    element(fixture, 'form').dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(create).toHaveBeenCalledWith(expect.objectContaining({ weight: 0 }));
  });

  it('offers the common steps first and the rest of the pack surface behind the switch', async () => {
    const fixture = await open();
    button(fixture, '+ Action')?.click();
    await fixture.whenStable();

    expect(button(fixture, '+ Regain')).toBeUndefined();
    expect(button(fixture, '+ Damage')).toBeDefined();

    const full = element(fixture, '.full-toggle button[role="switch"]') as HTMLButtonElement;
    full.click();
    await fixture.whenStable();

    expect(button(fixture, '+ Regain')).toBeDefined();
    expect(element(fixture, '.entry')).not.toBeNull();
  });

  it('sends an effect and an action in the pack’s shape, each with its own key', async () => {
    const fixture = await open();
    await typeName(fixture, 'Warded Ring');

    button(fixture, '+ Effect')?.click();
    button(fixture, '+ Action')?.click();
    await fixture.whenStable();

    element(fixture, 'form').dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        effects: [
          expect.objectContaining({
            key: expect.any(String),
            modifiers: [],
            rollModifiers: [],
          }),
        ],
        actions: [
          expect.objectContaining({
            key: expect.any(String),
            activation: 'action',
            steps: [],
          }),
        ],
      }),
    );
  });

  it('starts the page form again empty after a save', async () => {
    const fixture = await open();
    const full = () => element(fixture, '.full-toggle button[role="switch"]') as HTMLButtonElement;
    const name = () => element(fixture, 'input[type="text"]') as HTMLInputElement;
    full().click();
    await typeName(fixture, 'Rusty Key');

    element(fixture, 'form').dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(name().value).toBe('');
    expect(full().getAttribute('aria-checked')).toBe('false');
  });

  it('closes its dialog with the item it wrote', async () => {
    const fixture = await open(true);
    await typeName(fixture, 'Rusty Key');

    element(fixture, 'form').dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(close).toHaveBeenCalledWith({
      ref: 'ember-custom/key',
      input: expect.objectContaining({ name: 'Rusty Key' }),
    });
  });

  it('can submit a weapon with no range', async () => {
    const fixture = await open();
    await typeName(fixture, 'Stick');
    element(fixture, 'fieldset button[role="switch"]').click();
    await fixture.whenStable();

    (element(fixture, 'form') as HTMLFormElement).requestSubmit();
    await fixture.whenStable();

    expect(create).toHaveBeenCalled();
  });
});
