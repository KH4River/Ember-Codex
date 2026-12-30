import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';

import { DicePage } from './dice-page';

describe('DicePage', () => {
  let fixture: ComponentFixture<DicePage>;
  let page: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DicePage],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(DicePage);
    page = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  });

  afterEach(() => vi.restoreAllMocks());

  async function press(label: string): Promise<void> {
    page.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click();
    await fixture.whenStable();
  }

  function rollButton(): HTMLButtonElement {
    return page.querySelector<HTMLButtonElement>('.roll')!;
  }

  function text(selector: string): string | undefined {
    return page.querySelector(selector)?.textContent?.trim();
  }

  it('rolls the dice picked on the roll banner, and lists it once they settle', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.999999);
    expect(rollButton().disabled).toBe(true);

    await press('Add a d6');
    await press('Add a d6');
    await press('Raise the modifier');
    rollButton().click();
    await fixture.whenStable();

    expect(page.querySelectorAll('.roll-layer .die')).toHaveLength(2);
    expect(page.querySelector('.history')).toBeNull();

    page.querySelector<HTMLButtonElement>('.roll-close')!.click();
    await fixture.whenStable();

    expect(page.querySelector('.roll-layer')).toBeNull();
    expect(text('.history li')).toBe('2d6 + 1 → 13');
  });

  it('adds a die with any number of sides', async () => {
    const field = page.querySelector<HTMLInputElement>('.custom input')!;
    field.value = '30';
    field.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    page.querySelector<HTMLFormElement>('.custom')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(page.querySelector('button[aria-label="Add a d30"]')).not.toBeNull();
    expect(text('.pool')).toBe('1d30');
  });
});
