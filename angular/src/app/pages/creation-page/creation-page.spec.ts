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

describe('CreationPage', () => {
  it('renders the item form once the vocabulary is read', async () => {
    await TestBed.configureTestingModule({
      imports: [CreationPage],
      providers: [{ provide: HomebrewService, useValue: { itemFormOptions: vi.fn(async () => options) } }],
    }).compileComponents();

    const fixture = TestBed.createComponent(CreationPage);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.debugElement.query(By.directive(HomebrewItemForm))).not.toBeNull();
  });

  it('confirms a saved item without leaving the page', async () => {
    await TestBed.configureTestingModule({
      imports: [CreationPage],
      providers: [{ provide: HomebrewService, useValue: { itemFormOptions: vi.fn(async () => options) } }],
    }).compileComponents();

    const fixture = TestBed.createComponent(CreationPage);
    await fixture.whenStable();
    fixture.detectChanges();

    const form = fixture.debugElement.query(By.directive(HomebrewItemForm))
      .componentInstance as HomebrewItemForm;
    form.saved.emit({ ref: 'ember-custom/key', input: { name: 'Rusty Key', weight: 0, costCp: 0, requiresAttunement: false } });
    fixture.detectChanges();

    const status = fixture.nativeElement.querySelector('[role="status"]') as HTMLElement;
    expect(status.textContent).toContain('Item created');
    expect(fixture.nativeElement.querySelector('.made-list').textContent).toContain('Rusty Key');
  });
});
