import { TestBed } from '@angular/core/testing';

import type { BundleRestoreReport } from '@/api/backupBundle';
import { DatabaseService } from '@/shell/database.service';
import { JsonFilesService } from '@/shell/json-files.service';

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
  TestBed.configureTestingModule({
    providers: [
      BackupService,
      { provide: DatabaseService, useValue: database },
      { provide: JsonFilesService, useValue: files },
    ],
  });
  return { service: TestBed.inject(BackupService), database, files };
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
    const { service, database, files } = setup();
    files.openJson.mockResolvedValue({ name: 'backup.json', contents: '{}' });
    database.restoreBundle.mockResolvedValue({ status: 'ok', report });

    expect(await service.restore()).toEqual({ status: 'restored', report });
  });
});
