import { TestBed } from '@angular/core/testing';

import { LocaleService } from './locale.service';

/** The fetch the static splash also makes; overriding it keeps the rule under
 *  test instead of the machine running the suite. */
function setBrowserLanguages(languages: string[]): void {
  Object.defineProperty(navigator, 'languages', { value: languages, configurable: true });
  Object.defineProperty(navigator, 'language', {
    value: languages[0] ?? 'en',
    configurable: true,
  });
}

/** The switch is only useful if the catalogue actually changes. English is
 *  bundled; Spanish is loaded on demand, so the test awaits the switch. */
describe('LocaleService', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.resetTestingModule();
    setBrowserLanguages(['en-US', 'en']);
  });

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'languages');
    Reflect.deleteProperty(navigator, 'language');
    localStorage.clear();
  });

  it('starts in English', () => {
    const locale = TestBed.inject(LocaleService);
    expect(locale.locale()).toBe('en');
    expect(locale.t({ key: 'sheet.deathSave.stable' })).toBe('Stable');
    expect(document.documentElement.lang).toBe('en');
  });

  it('starts in the browser language when nothing is stored', async () => {
    setBrowserLanguages(['es-ES', 'en-US']);
    const locale = TestBed.inject(LocaleService);

    expect(locale.locale()).toBe('es');
    await locale.ready();
    expect(locale.t({ key: 'sheet.deathSave.stable' })).toBe('Estable');
  });

  it('keeps a stored choice over the browser language', () => {
    localStorage.setItem('ember-codex.ui-locale', 'en');
    setBrowserLanguages(['es-ES']);

    expect(TestBed.inject(LocaleService).locale()).toBe('en');
  });

  it('skips a browser language this build does not carry', () => {
    setBrowserLanguages(['fr-FR', 'es-ES']);
    expect(TestBed.inject(LocaleService).locale()).toBe('es');

    TestBed.resetTestingModule();
    localStorage.clear();
    setBrowserLanguages(['fr-FR']);
    expect(TestBed.inject(LocaleService).locale()).toBe('en');
  });

  it('remembers the language it inferred, so both stores start in step', () => {
    setBrowserLanguages(['es-ES']);
    TestBed.inject(LocaleService);

    expect(localStorage.getItem('ember-codex.ui-locale')).toBe('es');
  });

  it('loads Spanish and persists the choice', async () => {
    const locale = TestBed.inject(LocaleService);
    await locale.setLocale('es');

    expect(locale.locale()).toBe('es');
    expect(locale.t({ key: 'sheet.deathSave.stable' })).toBe('Estable');
    expect(localStorage.getItem('ember-codex.ui-locale')).toBe('es');
    expect(document.documentElement.lang).toBe('es');
  });

  it('falls back to the row text when a stored key is gone', async () => {
    const locale = TestBed.inject(LocaleService);
    await locale.setLocale('es');
    expect(locale.tStored('sheet.log.retired', null)).toBeNull();
  });
});
