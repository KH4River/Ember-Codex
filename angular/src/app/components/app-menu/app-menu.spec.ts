import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Component } from '@angular/core';

import { AppMenu } from './app-menu';

@Component({ template: '' })
class Blank {}

describe('AppMenu', () => {
  beforeEach(async () => {
    localStorage.setItem('ember-codex.ui-locale', 'en');
    await TestBed.configureTestingModule({
      imports: [AppMenu],
      providers: [provideRouter([{ path: '**', component: Blank }])],
    }).compileComponents();
  });

  afterEach(() => localStorage.clear());

  async function render() {
    const fixture = TestBed.createComponent(AppMenu);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const open = async () => {
      element.querySelector<HTMLButtonElement>('button')!.click();
      await fixture.whenStable();
    };
    return { fixture, element, open };
  }

  it('is closed until the dots are pressed, then offers every place', async () => {
    const { element, open } = await render();
    expect(element.querySelectorAll('a').length).toBe(0);

    await open();

    expect(element.querySelectorAll('a').length).toBe(7);
    expect(element.textContent).toContain('Create content');
  });

  it('marks the place the player is on', async () => {
    await TestBed.inject(Router).navigateByUrl('/characters');
    const { element, open } = await render();
    await open();

    const current = element.querySelectorAll('a[aria-current="page"]');
    expect(current.length).toBe(1);
    expect(current[0].textContent).toContain('Characters');
  });

  it('closes on Escape and on a press outside', async () => {
    const { fixture, element, open } = await render();

    await open();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await fixture.whenStable();
    expect(element.querySelectorAll('a').length).toBe(0);

    await open();
    document.body.click();
    await fixture.whenStable();
    expect(element.querySelectorAll('a').length).toBe(0);
  });
});
