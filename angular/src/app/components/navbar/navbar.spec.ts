import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { Navbar } from './navbar';

describe('Navbar', () => {
  let component: Navbar;
  let fixture: ComponentFixture<Navbar>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Navbar],
      // The links render routerLink, which injects ActivatedRoute.
      providers: [provideRouter([])],
    })
    .compileComponents();

    fixture = TestBed.createComponent(Navbar);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('links to settings and keeps the language selector off the bar', () => {
    const element = fixture.nativeElement as HTMLElement;

    expect(element.querySelector('a[href="/settings"]')?.textContent).toContain('Settings');
    expect(element.querySelector('mat-select')).toBeNull();
  });
});
