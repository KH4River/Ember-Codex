import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import type { BundleRestoreReport, BundleRestoreResult } from '@/api/backupBundle';
import { LanguageService } from '@/locale/language.service';
import { LocaleService } from '@/locale/locale.service';
import { DatabaseService } from '@/shell/database.service';
import { JsonFilesService } from '@/shell/json-files.service';
import { ThemePreferenceService } from '@/theme/theme-preference.service';

import { CharacterListPage } from './character-list-page';

const report: BundleRestoreReport = {
  characters: {
    added: ['Thia'],
    refused: [{ name: 'Bram', reason: 'install pack "my-homebrew" first' }],
  },
  packs: { added: ['my-homebrew'], refused: [] },
};

const restored: BundleRestoreResult = { status: 'ok', report };

function setup() {
  const database = {
    listCharacters: vi.fn<() => Promise<[]>>(async () => []),
    loadSheet: vi.fn(async () => null),
    exportBundle: vi.fn(async () => '{}'),
    restoreBundle: vi.fn(async (): Promise<BundleRestoreResult> => restored),
  };
  const files = {
    openJson: vi.fn(async () => ({ name: 'backup.json', contents: '{}' })),
    saveJson: vi.fn(async () => true),
  };
  const language = { adopt: vi.fn(async (): Promise<void> => undefined) };
  const theme = { adopt: vi.fn(async (): Promise<void> => undefined) };
  TestBed.configureTestingModule({
    imports: [CharacterListPage],
    providers: [
      provideRouter([]),
      { provide: DatabaseService, useValue: database },
      { provide: JsonFilesService, useValue: files },
      { provide: LanguageService, useValue: language },
      { provide: ThemePreferenceService, useValue: theme },
    ],
  });
  return { database, files, language, theme };
}

describe('CharacterListPage', () => {
  it('reports what a restore added and what it refused', async () => {
    setup();
    const fixture = TestBed.createComponent(CharacterListPage);
    const component = fixture.componentInstance;
    await fixture.whenStable();

    await component.restoreBackup();

    expect(component.notice()).toBe('Restored 1 character and 1 pack.');
    expect(component.warnings()).toEqual([
      'Refused "Bram": install pack "my-homebrew" first',
    ]);
    expect(component.problems()).toEqual([]);
  });

  it('reports the restore in the UI language', async () => {
    setup();
    await TestBed.inject(LocaleService).setLocale('es');
    const fixture = TestBed.createComponent(CharacterListPage);
    const component = fixture.componentInstance;
    await fixture.whenStable();

    await component.restoreBackup();

    expect(component.notice()).toBe('Se restauraron 1 personaje y 1 paquete.');
    expect(component.warnings()).toEqual([
      'Se rechazó "Bram": install pack "my-homebrew" first',
    ]);
  });

  it('shows an invalid bundle as problems instead of a warning', async () => {
    const { database } = setup();
    database.restoreBundle.mockResolvedValue({
      status: 'invalid',
      problems: ['this file is not an Ember Codex backup bundle'],
    });
    const fixture = TestBed.createComponent(CharacterListPage);
    const component = fixture.componentInstance;
    await fixture.whenStable();

    await component.restoreBackup();

    expect(component.problems()).toEqual([
      'this file is not an Ember Codex backup bundle',
    ]);
    expect(component.warnings()).toEqual([]);
  });

  it('keeps the notice quiet when the backup save picker is dismissed', async () => {
    const { files } = setup();
    files.saveJson.mockResolvedValue(false);
    const fixture = TestBed.createComponent(CharacterListPage);
    const component = fixture.componentInstance;
    await fixture.whenStable();

    await component.exportBackup();

    expect(component.notice()).toBeNull();
    expect(component.problems()).toEqual([]);
  });

  it('takes up the restored language and theme', async () => {
    const { language, theme } = setup();
    language.adopt.mockImplementation(() => TestBed.inject(LocaleService).setLocale('es'));
    const fixture = TestBed.createComponent(CharacterListPage);
    const component = fixture.componentInstance;
    await fixture.whenStable();

    await component.restoreBackup();

    expect(theme.adopt).toHaveBeenCalled();
    expect(component.notice()).toBe('Se restauraron 1 personaje y 1 paquete.');
  });

  it('offers a first character only once the list is known to be empty', async () => {
    const { database } = setup();
    let answer = (_characters: []): void => undefined;
    database.listCharacters.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const fixture = TestBed.createComponent(CharacterListPage);
    const page = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    expect(page.querySelector('.empty-state')).toBeNull();

    answer([]);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(page.querySelector('.empty-state')).not.toBeNull();
  });

  it('offers no first character when the list cannot be read', async () => {
    const { database } = setup();
    database.listCharacters.mockRejectedValue(new Error('locked'));
    const fixture = TestBed.createComponent(CharacterListPage);
    await fixture.whenStable();
    fixture.detectChanges();

    const page = fixture.nativeElement as HTMLElement;
    expect(page.textContent).toContain('locked');
    expect(page.querySelector('.empty-state')).toBeNull();
  });

  it('previews the picked character and narrows the rows by search', async () => {
    const { database } = setup();
    const row = (uuid: string, name: string) => ({
      uuid,
      name,
      level: 1,
      classes: [{ name: 'Wizard', level: 1 }],
      species: 'Elf',
      background: 'Sage',
    });
    database.listCharacters.mockResolvedValue([row('a', 'Thia'), row('b', 'Bram')] as never);
    const fixture = TestBed.createComponent(CharacterListPage);
    await fixture.whenStable();
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    const preview = (): string => page.querySelector('.preview')!.textContent!;
    expect(preview()).toContain('Thia');

    page.querySelectorAll<HTMLButtonElement>('button.character')[1].click();
    fixture.detectChanges();
    expect(preview()).toContain('Bram');
    expect(page.querySelector('.preview a')!.getAttribute('href')).toBe('/characters/b/sheet');

    fixture.componentInstance.query.set('thi');
    fixture.detectChanges();
    expect(page.querySelectorAll('button.character')).toHaveLength(1);
    expect(preview()).toContain('Thia');
  });
});
