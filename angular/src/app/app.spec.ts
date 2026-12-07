import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';

import { App } from './app';
import { BootService, type BootStatus } from './boot/boot.service';

describe('App', () => {
  let status: ReturnType<typeof signal<BootStatus>>;

  beforeEach(async () => {
    status = signal<BootStatus>('preparing');
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([]),
        {
          provide: BootService,
          useValue: {
            status,
            error: signal<string | null>(null),
            phase: signal(''),
            percent: signal(0),
            rowsWritten: signal(0),
            elapsedSeconds: signal(0),
            start: vi.fn(async () => undefined),
            retry: vi.fn(),
          },
        },
      ],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('shows the boot screen instead of an empty app while the seed is pending', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.querySelector('app-boot-screen')).toBeTruthy();
    expect(compiled.querySelector('app-navbar')).toBeNull();
    expect(compiled.querySelector('router-outlet')).toBeNull();
  });

  it('replaces the boot screen with the navbar and router outlet when ready', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    status.set('ready');
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('app-boot-screen')).toBeNull();
    expect(compiled.querySelector('app-navbar')).toBeTruthy();
    expect(compiled.querySelector('router-outlet')).toBeTruthy();
  });
});
