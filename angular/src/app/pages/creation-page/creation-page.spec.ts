import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { describe, expect, it, vi } from 'vitest';

import type { ItemFormOptions } from '@/models/CustomItem';
import { HomebrewItemForm } from '@/components/homebrew-item-form/homebrew-item-form';
import { HomebrewService } from '@/homebrew/homebrew.service';

import { CreationPage } from './creation-page';

/** The page hosts the form itself: no dialog, no result, just a permanent
 *  place for the content forms to live. */

const options: ItemFormOptions = {
  abilities: ['STR', 'DEX'],
  categories: ['simple_melee'],
  damageTypes: ['fire'],
  masteries: [],
  properties: [],
  rollScopes: [],
  conditions: [],
  languages: [],
  classes: [],
  ammunition: [],
};

const key = { key: 'key', name: 'Rusty Key', weight: 0, costCp: 0, requiresAttunement: false };
const items = vi.fn(async () => [key]);

describe('CreationPage', () => {
  it('renders the item form once the vocabulary is read', async () => {
    await TestBed.configureTestingModule({
      imports: [CreationPage],
      providers: [{ provide: HomebrewService, useValue: { itemFormOptions: vi.fn(async () => options), items } }],
    }).compileComponents();

    const fixture = TestBed.createComponent(CreationPage);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.debugElement.query(By.directive(HomebrewItemForm))).not.toBeNull();
  });

  it('confirms a saved item without leaving the page', async () => {
    await TestBed.configureTestingModule({
      imports: [CreationPage],
      providers: [{ provide: HomebrewService, useValue: { itemFormOptions: vi.fn(async () => options), items } }],
    }).compileComponents();

    const fixture = TestBed.createComponent(CreationPage);
    await fixture.whenStable();
    fixture.detectChanges();

    const form = fixture.debugElement.query(By.directive(HomebrewItemForm))
      .componentInstance as HomebrewItemForm;
    form.saved.emit({ ref: 'ember-custom/key', input: { name: 'Rusty Key', weight: 0, costCp: 0, requiresAttunement: false } });
    await fixture.whenStable();
    fixture.detectChanges();

    const status = fixture.nativeElement.querySelector('[role="status"]') as HTMLElement;
    expect(status.textContent).toContain('Item created');
    expect(fixture.nativeElement.querySelector('.made').textContent).toContain('Rusty Key');
  });

  it('lists what was written by type and previews the one pressed', async () => {
    await TestBed.configureTestingModule({
      imports: [CreationPage],
      providers: [{ provide: HomebrewService, useValue: { itemFormOptions: vi.fn(async () => options), items } }],
    }).compileComponents();

    const fixture = TestBed.createComponent(CreationPage);
    await fixture.whenStable();
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    const headings = Array.from(page.querySelectorAll('.type-heading')).map((h) => h.textContent?.trim());

    expect(headings).toEqual(['Weapons (0)', 'Armour (0)', 'Ammunition (0)', 'Other items (1)']);
    page.querySelector<HTMLElement>('.made-list button')!.click();
    fixture.detectChanges();
    expect(page.querySelector('.preview-name')?.textContent).toContain('Rusty Key');
  });
});
