import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatSelectModule } from '@angular/material/select';

import { ListSearch } from './list-search';

@Component({
  imports: [MatSelectModule, ListSearch],
  template: `
    <mat-select [value]="'Elf'">
      <app-list-search #search />
      @for (name of names; track name) {
        <mat-option [value]="name" [hidden]="!search.matches(name)">{{ name }}</mat-option>
      }
    </mat-select>
  `,
})
class Host {
  readonly names = ['Dragonborn', 'Elf', 'Goliath'];
}

describe('ListSearch in a select', () => {
  const create = async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const select = root.querySelector<HTMLElement>('mat-select')!;
    select.querySelector<HTMLElement>('.mat-mdc-select-trigger')!.click();
    await fixture.whenStable();
    return { fixture, select };
  };

  const field = () => document.querySelector<HTMLInputElement>('app-list-search input')!;
  const options = () => [...document.querySelectorAll<HTMLElement>('mat-option')];
  const shown = () => options().filter((option) => !option.hidden);

  async function type(fixture: { whenStable(): Promise<unknown> }, text: string): Promise<void> {
    field().value = text;
    field().dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  function press(key: string, keyCode: number): void {
    field().dispatchEvent(new KeyboardEvent('keydown', { key, keyCode, bubbles: true }));
  }

  it('takes the focus when the list opens', async () => {
    await create();
    expect(document.activeElement).toBe(field());
  });

  it('narrows the list and keeps the chosen name in the closed field', async () => {
    const { fixture, select } = await create();

    await type(fixture, 'go');

    expect(shown().map((option) => option.textContent?.trim())).toEqual(['Dragonborn', 'Goliath']);
    expect(select.textContent?.trim()).toBe('Elf');
  });

  it('keeps typed keys away from the list', async () => {
    await create();
    const reached: string[] = [];
    document
      .querySelector('.mat-mdc-select-panel')!
      .addEventListener('keydown', (event) => reached.push((event as KeyboardEvent).key));

    press('g', 71);
    press(' ', 32);
    press('Home', 36);
    press('ArrowDown', 40);

    expect(reached).toEqual(['ArrowDown']);
  });

  it('moves and chooses among the shown names only', async () => {
    const { fixture, select } = await create();
    await type(fixture, 'go');

    press('Enter', 13);
    await fixture.whenStable();
    expect(select.textContent?.trim()).toBe('Elf');
    expect(select.getAttribute('aria-expanded')).toBe('true');

    press('ArrowDown', 40);
    press('Enter', 13);
    await fixture.whenStable();
    expect(select.textContent?.trim()).toBe('Goliath');
  });

  it('empties the field with the clear button and when the list closes', async () => {
    const { fixture, select } = await create();
    await type(fixture, 'go');

    document.querySelector<HTMLButtonElement>('app-list-search button')!.click();
    await fixture.whenStable();
    expect(shown()).toHaveLength(3);
    expect(field().value).toBe('');

    await type(fixture, 'go');
    press('ArrowDown', 40);
    press('Enter', 13);
    await fixture.whenStable();
    select.querySelector<HTMLElement>('.mat-mdc-select-trigger')!.click();
    await fixture.whenStable();
    expect(field().value).toBe('');
    expect(shown()).toHaveLength(3);
  });
});
