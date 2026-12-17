import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { SidePanel } from './side-panel';

@Component({
  imports: [SidePanel],
  template: `<app-side-panel side="start" heading="Steps">
    <p full>every step</p>
    <p mini>1</p>
  </app-side-panel>`,
})
class Host {}

describe('SidePanel', () => {
  it('folds to its strip from the arrow and from its key', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const body = element.querySelector<HTMLElement>('.side-body')!;
    const strip = element.querySelector<HTMLElement>('.side-strip')!;
    expect([body.hidden, strip.hidden]).toEqual([false, true]);

    element.querySelector<HTMLButtonElement>('.fold')!.click();
    fixture.detectChanges();
    expect([body.hidden, strip.hidden]).toEqual([true, false]);

    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '[', bubbles: true }));
    fixture.detectChanges();
    expect(body.hidden).toBe(false);
  });
});
