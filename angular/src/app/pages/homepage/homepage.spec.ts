import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { Homepage } from './homepage';

describe('Homepage', () => {
  let component: Homepage;
  let fixture: ComponentFixture<Homepage>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Homepage],
      // Homepage renders routerLink, which injects ActivatedRoute. Without a
      // router in the TestBed that throws NG0201 on create.
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(Homepage);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('offers playing and creating first, then the other places', () => {
    const links = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('a'),
      (link) => link.getAttribute('href'),
    );

    expect(links).toEqual([
      '/characters',
      '/character/new',
      '/packs',
      '/creation',
      '/dice',
      '/characters#backup',
      '/settings',
    ]);
  });
});
