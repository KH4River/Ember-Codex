import { TestBed } from '@angular/core/testing';

import type { AppSettings } from '@/models/AppSettings';
import { DatabaseService } from '@/shell/database.service';

import { ThemePreferenceService } from './theme-preference.service';
import { ThemeService } from './theme.service';

/** The service exists so the two stores cannot disagree: renderer storage
 *  decides the frame, the database carries the choice in a backup. */
describe('ThemePreferenceService', () => {
  const database = {
    getSettings: vi.fn<() => Promise<AppSettings>>(async () => ({
      uiLocale: 'en',
      uiScheme: 'dark',
      uiAccent: 'ember',
    })),
    setUiScheme: vi.fn<(scheme: 'dark' | 'light') => Promise<void>>(async () => undefined),
    setUiAccent: vi.fn<(accent: string) => Promise<void>>(async () => undefined),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem('ember-codex.ui-scheme', 'dark');
    localStorage.setItem('ember-codex.ui-accent', 'ember');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: DatabaseService, useValue: database }],
    });
  });

  afterEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-scheme');
    document.documentElement.removeAttribute('data-accent');
  });

  it('mirrors the theme the device is already showing', async () => {
    const service = TestBed.inject(ThemePreferenceService);

    await service.init();

    expect(database.setUiScheme).toHaveBeenCalledWith('dark');
    expect(database.setUiAccent).toHaveBeenCalledWith('ember');
  });

  it('writes a scheme switch to both stores', async () => {
    const service = TestBed.inject(ThemePreferenceService);
    const theme = TestBed.inject(ThemeService);

    await service.switchScheme('light');

    expect(theme.scheme()).toBe('light');
    expect(localStorage.getItem('ember-codex.ui-scheme')).toBe('light');
    expect(database.setUiScheme).toHaveBeenLastCalledWith('light');
  });

  it('writes an accent switch to both stores', async () => {
    const service = TestBed.inject(ThemePreferenceService);
    const theme = TestBed.inject(ThemeService);

    await service.switchAccent('rose');

    expect(theme.accent()).toBe('rose');
    expect(localStorage.getItem('ember-codex.ui-accent')).toBe('rose');
    expect(database.setUiAccent).toHaveBeenLastCalledWith('rose');
  });

  it('keeps the switch when the database refuses to store it', async () => {
    database.setUiScheme.mockRejectedValueOnce(new Error('disk full'));
    const service = TestBed.inject(ThemePreferenceService);
    const theme = TestBed.inject(ThemeService);

    await service.switchScheme('light');

    expect(theme.scheme()).toBe('light');
  });

  it('adopts the theme a restored bundle carried', async () => {
    database.getSettings.mockResolvedValue({
      uiLocale: 'en',
      uiScheme: 'light',
      uiAccent: 'arcane',
    });
    const service = TestBed.inject(ThemePreferenceService);
    const theme = TestBed.inject(ThemeService);

    await service.adopt();

    expect(theme.scheme()).toBe('light');
    expect(theme.accent()).toBe('arcane');
    expect(localStorage.getItem('ember-codex.ui-scheme')).toBe('light');
    expect(localStorage.getItem('ember-codex.ui-accent')).toBe('arcane');
  });
});
