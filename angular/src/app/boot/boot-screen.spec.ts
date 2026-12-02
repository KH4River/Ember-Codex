import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';

import { BootScreen } from './boot-screen';
import { BootService, type BootStatus } from './boot.service';

describe('BootScreen', () => {
  let status: ReturnType<typeof signal<BootStatus>>;
  let error: ReturnType<typeof signal<string | null>>;
  let rows: ReturnType<typeof signal<number>>;
  let retry: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    status = signal<BootStatus>('preparing');
    error = signal<string | null>(null);
    rows = signal(0);
    retry = vi.fn();

    await TestBed.configureTestingModule({
      imports: [BootScreen],
      providers: [
        {
          provide: BootService,
          useValue: {
            status,
            error,
            rowsWritten: rows,
            elapsedSeconds: signal(0),
            retry,
          },
        },
      ],
    }).compileComponents();
  });

  it('shows the app name and the waiting state before the database is ready', () => {
    const fixture = TestBed.createComponent(BootScreen);
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';

    expect(text).toContain('Ember Codex');
    expect(text).toContain('Loading');
    expect(fixture.nativeElement.querySelector('button')).toBeNull();
  });

  it('does not narrate the seed it is running', () => {
    rows.set(120);
    const fixture = TestBed.createComponent(BootScreen);
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';

    expect(text).not.toContain('rows written');
    expect(text).not.toContain('database');
  });

  it('replaces the wait with a readable error and a retry', () => {
    status.set('failed');
    error.set('the database could not be opened');
    const fixture = TestBed.createComponent(BootScreen);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.textContent).toContain('could not be prepared');
    expect(compiled.textContent).toContain('the database could not be opened');

    const button = compiled.querySelector('button');
    expect(button).not.toBeNull();
    button?.click();
    expect(retry).toHaveBeenCalled();
  });
});
