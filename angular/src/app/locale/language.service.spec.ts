import { TestBed } from '@angular/core/testing';

import { DatabaseService } from '@/shell/database.service';

import { LanguageService } from './language.service';
import { LocaleService } from './locale.service';

/** The service exists so the two stores cannot disagree: renderer storage
 *  decides the frame, the database carries the choice in a backup. */
describe('LanguageService', () => {
  const database = {
    getSettings: vi.fn<() => Promise<{ uiLocale: 'en' | 'es' }>>(async () => ({
      uiLocale: 'en',
    })),
    setUiLocale: vi.fn<(locale: 'en' | 'es') => Promise<void>>(async () => undefined),
    applyContentLanguage: vi.fn<
      (locale: 'en' | 'es') => Promise<{ status: 'unchanged'; locale: 'en' }>
    >(async () => ({ status: 'unchanged', locale: 'en' })),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem('ember-codex.ui-locale', 'en');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: DatabaseService, useValue: database }],
    });
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('mirrors the language the device is already showing', async () => {
    const service = TestBed.inject(LanguageService);

    await service.init();

    expect(database.setUiLocale).toHaveBeenCalledWith('en');
    expect(database.applyContentLanguage).toHaveBeenCalledWith('en');
  });

  it('writes the switch to both stores', async () => {
    const service = TestBed.inject(LanguageService);
    const ui = TestBed.inject(LocaleService);

    await service.switchTo('es');

    expect(ui.locale()).toBe('es');
    expect(localStorage.getItem('ember-codex.ui-locale')).toBe('es');
    expect(database.setUiLocale).toHaveBeenLastCalledWith('es');
    expect(database.applyContentLanguage).toHaveBeenLastCalledWith('es');
  });

  it('keeps the switch when the database refuses to store it', async () => {
    database.setUiLocale.mockRejectedValueOnce(new Error('disk full'));
    const service = TestBed.inject(LanguageService);
    const ui = TestBed.inject(LocaleService);

    await service.switchTo('es');

    expect(ui.locale()).toBe('es');
  });

  it('adopts the language a restored bundle carried', async () => {
    database.getSettings.mockResolvedValue({ uiLocale: 'es' });
    const service = TestBed.inject(LanguageService);
    const ui = TestBed.inject(LocaleService);

    await service.adopt();

    expect(ui.locale()).toBe('es');
    expect(localStorage.getItem('ember-codex.ui-locale')).toBe('es');
  });
});
