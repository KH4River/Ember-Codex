import { TestBed } from '@angular/core/testing';

import type { BundleRestoreReport } from '@/api/backupBundle';
import { LanguageService } from '@/locale/language.service';
import { DatabaseService } from '@/shell/database.service';
import { JsonFilesService } from '@/shell/json-files.service';
import { ThemePreferenceService } from '@/theme/theme-preference.service';

import { BackupService } from './backup.service';

const report: BundleRestoreReport = {
  characters: { added: ['Thia'], refused: [] },
  packs: { added: ['my-homebrew'], refused: [] },
};

function setup() {
  const database = {
    exportBundle: vi.fn<() => Promise<string>>(async () => '{"format":"ember-codex.bundle"}'),
    restoreBundle: vi.fn(),
  };
  const files = {
    openJson: vi.fn(),
    saveJson: vi.fn<() => Promise<boolean>>(async () => true),
  };
  const language = {
    adopt: vi.fn<() => Promise<void>>(async () => undefined),
  };
  const theme = {
    adopt: vi.fn<() => Promise<void>>(async () => undefined),
  };
  TestBed.configureTestingModule({
    providers: [
      BackupService,
      { provide: DatabaseService, useValue: database },
      { provide: JsonFilesService, useValue: files },
      { provide: LanguageService, useValue: language },
      { provide: ThemePreferenceService, useValue: theme },
    ],
  });
  return { service: TestBed.inject(BackupService), database, files, language, theme };
}

describe('BackupService', () => {
  it('writes the bundle through the file seam with one fixed name', async () => {
    const { service, database, files } = setup();

    expect(await service.exportAll()).toBe(true);
    expect(database.exportBundle).toHaveBeenCalled();
    expect(files.saveJson).toHaveBeenCalledWith(
      '{"format":"ember-codex.bundle"}',
      'ember-codex-backup.json',
    );

    files.saveJson.mockResolvedValue(false);
    expect(await service.exportAll()).toBe(false);
  });

  it('does not read the database when the picker is dismissed', async () => {
    const { service, database, files } = setup();
    files.openJson.mockResolvedValue(null);

    expect(await service.restore()).toEqual({ status: 'cancelled' });
    expect(database.restoreBundle).not.toHaveBeenCalled();
  });

  it('passes an invalid envelope back as problems', async () => {
    const { service, database, files } = setup();
    files.openJson.mockResolvedValue({ name: 'backup.json', contents: '{}' });
    database.restoreBundle.mockResolvedValue({
      status: 'invalid',
      problems: ['this file is not an Ember Codex backup bundle'],
    });

    expect(await service.restore()).toEqual({
      status: 'invalid',
      problems: ['this file is not an Ember Codex backup bundle'],
    });
  });

  it('returns the import report so the page can name what was refused', async () => {
    const { service, database, files, language, theme } = setup();
    files.openJson.mockResolvedValue({ name: 'backup.json', contents: '{}' });
    database.restoreBundle.mockResolvedValue({ status: 'ok', report });

    expect(await service.restore()).toEqual({ status: 'restored', report });
    expect(language.adopt).toHaveBeenCalled();
    expect(theme.adopt).toHaveBeenCalled();
  });

  it('leaves the language and theme alone when the bundle is refused', async () => {
    const { service, database, files, language, theme } = setup();
    files.openJson.mockResolvedValue({ name: 'backup.json', contents: '{}' });
    database.restoreBundle.mockResolvedValue({ status: 'invalid', problems: ['x'] });

    await service.restore();
    expect(language.adopt).not.toHaveBeenCalled();
    expect(theme.adopt).not.toHaveBeenCalled();
  });
});
