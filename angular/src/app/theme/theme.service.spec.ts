import { TestBed } from '@angular/core/testing';

import { ThemeService } from './theme.service';

describe('ThemeService', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-scheme');
    document.documentElement.removeAttribute('data-accent');
    TestBed.resetTestingModule();
  });

  afterEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-scheme');
    document.documentElement.removeAttribute('data-accent');
    vi.unstubAllGlobals();
  });

  it('opens in the shipped black Ember theme when this device has no stored choice', () => {
    const service = TestBed.inject(ThemeService);

    expect(service.scheme()).toBe('dark');
    expect(service.accent()).toBe('ember');
    expect(document.documentElement.dataset['scheme']).toBe('dark');
    expect(document.documentElement.dataset['accent']).toBe('ember');
  });

  it('reads the stored scheme and accent before the first frame', () => {
    localStorage.setItem('ember-codex.ui-scheme', 'light');
    localStorage.setItem('ember-codex.ui-accent', 'rose');
    const service = TestBed.inject(ThemeService);

    expect(service.scheme()).toBe('light');
    expect(service.accent()).toBe('rose');
    expect(document.documentElement.dataset['scheme']).toBe('light');
    expect(document.documentElement.dataset['accent']).toBe('rose');
  });

  it('reads the brightness the first theme build stored as ui-theme', () => {
    localStorage.setItem('ember-codex.ui-theme', 'light');
    const service = TestBed.inject(ThemeService);

    expect(service.scheme()).toBe('light');
  });

  it('follows the operating system when the stored mode is system', () => {
    let dark = true;
    let listener: (() => void) | undefined;
    const media = {
      get matches() {
        return dark;
      },
      addEventListener: vi.fn((_event: string, next: () => void) => {
        listener = next;
      }),
      removeEventListener: vi.fn(),
    };
    vi.stubGlobal('matchMedia', vi.fn(() => media));
    localStorage.setItem('ember-codex.ui-scheme', 'system');
    const service = TestBed.inject(ThemeService);

    expect(service.scheme()).toBe('system');
    expect(document.documentElement.dataset['scheme']).toBe('dark');

    dark = false;
    listener?.();

    expect(document.documentElement.dataset['scheme']).toBe('light');
  });

  it('stores the scheme switch and repaints the document', () => {
    const service = TestBed.inject(ThemeService);

    service.setScheme('light');

    expect(service.scheme()).toBe('light');
    expect(localStorage.getItem('ember-codex.ui-scheme')).toBe('light');
    expect(document.documentElement.dataset['scheme']).toBe('light');
  });

  it('stores the accent switch and repaints the document', () => {
    const service = TestBed.inject(ThemeService);

    service.setAccent('storm');

    expect(service.accent()).toBe('storm');
    expect(localStorage.getItem('ember-codex.ui-accent')).toBe('storm');
    expect(document.documentElement.dataset['accent']).toBe('storm');
  });
});
