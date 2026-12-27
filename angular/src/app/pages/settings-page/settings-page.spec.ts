import { TestBed } from '@angular/core/testing';

import { AdvantageService } from '@/data/advantage.service';
import { LanguageService } from '@/locale/language.service';
import { PacksService } from '@/packs/packs.service';
import type { PackSummary } from '@/models/PackSummary';
import { ThemePreferenceService } from '@/theme/theme-preference.service';

import { SettingsPage } from './settings-page';

/** The page is the one place preferences live, so the language, mode and theme
 *  selectors are tested here rather than in the navbar. */
describe('SettingsPage', () => {
  const language = {
    switchTo: vi.fn<(locale: 'en' | 'es') => Promise<void>>(async () => undefined),
  };
  const themePreference = {
    switchScheme: vi.fn<(scheme: 'dark' | 'light' | 'system') => Promise<void>>(
      async () => undefined,
    ),
    switchAccent: vi.fn<(accent: string) => Promise<void>>(async () => undefined),
  };

  const advantage = {
    defaults: () => ({ save: 'ask' as const }),
    load: vi.fn(async () => undefined),
    setDefault: vi.fn(async () => undefined),
  };

  const pack = (slug: string, attribution: string | null): PackSummary => ({
    slug,
    name: slug,
    version: '1',
    locale: 'en',
    importedAt: '2026-01-01T00:00:00Z',
    supersededBy: null,
    license: attribution === null ? null : 'CC-BY-4.0',
    attribution,
  isOwn: false,
  });
  let installed: PackSummary[] = [];
  const packsService = {
    create: () => ({
      state: () => ({ packs: installed }),
      subscribe: () => () => undefined,
      load: async () => undefined,
    }),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    installed = [];
    localStorage.clear();
    localStorage.setItem('ember-codex.ui-locale', 'en');
    localStorage.setItem('ember-codex.ui-scheme', 'dark');
    localStorage.setItem('ember-codex.ui-accent', 'ember');
    await TestBed.configureTestingModule({
      imports: [SettingsPage],
      providers: [
        { provide: LanguageService, useValue: language },
        { provide: ThemePreferenceService, useValue: themePreference },
        { provide: AdvantageService, useValue: advantage },
        { provide: PacksService, useValue: packsService },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-scheme');
    document.documentElement.removeAttribute('data-accent');
  });

  it('lists every kind of roll with its habit and saves a new one', async () => {
    const fixture = TestBed.createComponent(SettingsPage);
    await fixture.whenStable();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';

    expect(text).toContain('Weapon attacks');
    expect(text).toContain('Concentration saves');
    expect(text).toContain('Ask');
    fixture.componentInstance.selectPreference('initiative', 'always');
    expect(advantage.setDefault).toHaveBeenCalledWith('initiative', 'always');
  });

  it('shows the current interface language', async () => {
    const fixture = TestBed.createComponent(SettingsPage);
    await fixture.whenStable();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';

    expect(text).toContain('Interface language');
    expect(text).toContain('English');
  });

  it('shows the current theme and mode', async () => {
    const fixture = TestBed.createComponent(SettingsPage);
    await fixture.whenStable();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';

    expect(text).toContain('Theme');
    expect(text).toContain('Ember');
    expect(text).toContain('Mode');
    expect(text).toContain('Black');
  });

  it('shows the system mode and a utility theme when selected', async () => {
    localStorage.setItem('ember-codex.ui-scheme', 'system');
    localStorage.setItem('ember-codex.ui-accent', 'high-contrast');
    const fixture = TestBed.createComponent(SettingsPage);
    await fixture.whenStable();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';

    expect(text).toContain('System');
    expect(text).toContain('High contrast');
  });

  it('shows the credits the Spanish content requires', async () => {
    const fixture = TestBed.createComponent(SettingsPage);
    await fixture.whenStable();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';

    expect(text).toContain('Wizards of the Coast');
    expect(text).toContain('dnd-srd-markdown-espanol');
  });

  it('shows the license and attribution of each installed pack that declares one', async () => {
    installed = [pack('star-pack', 'Star text by Ada'), pack('plain-pack', null)];
    const fixture = TestBed.createComponent(SettingsPage);
    await fixture.whenStable();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';

    expect(text).toContain('star-pack');
    expect(text).toContain('CC-BY-4.0');
    expect(text).toContain('Star text by Ada');
    expect(text).not.toContain('plain-pack');
  });

  it('switches the interface through the service that saves both copies', async () => {
    const fixture = TestBed.createComponent(SettingsPage);
    await fixture.whenStable();

    fixture.componentInstance.selectLocale('es');

    expect(language.switchTo).toHaveBeenCalledWith('es');
  });

  it('switches the mode through the service that saves both copies', async () => {
    const fixture = TestBed.createComponent(SettingsPage);
    await fixture.whenStable();

    fixture.componentInstance.selectScheme('system');

    expect(themePreference.switchScheme).toHaveBeenCalledWith('system');
  });

  it('switches the accent through the service that saves both copies', async () => {
    const fixture = TestBed.createComponent(SettingsPage);
    await fixture.whenStable();

    fixture.componentInstance.selectAccent('high-contrast');

    expect(themePreference.switchAccent).toHaveBeenCalledWith('high-contrast');
  });
});
