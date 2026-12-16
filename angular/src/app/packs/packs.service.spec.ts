import { TestBed } from '@angular/core/testing';

import { LocaleService } from '@/locale/locale.service';
import { DatabaseService } from '@/shell/database.service';
import { JsonFilesService } from '@/shell/json-files.service';

import { PacksService } from './packs.service';

describe('PacksService', () => {
  const database = {
    listPacks: vi.fn(async () => []),
    importPack: vi.fn(async () => ({ status: 'invalid', problems: ['no'] })),
  };
  const files = {
    openJson: vi.fn(async () => ({ name: 'p.json', contents: '{}' })),
  };
  let service: PacksService;

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [
        { provide: DatabaseService, useValue: database },
        { provide: JsonFilesService, useValue: files },
        { provide: LocaleService, useValue: { locale: () => 'en' } },
      ],
    });
    service = TestBed.inject(PacksService);
  });

  it('gives a store over the database and files, in the UI language', async () => {
    const store = service.create();

    await store.load();
    await store.importPicked();

    expect(database.listPacks).toHaveBeenCalled();
    expect(database.importPack).toHaveBeenCalledWith('{}', { locale: 'en' }, expect.any(Function));
  });

  it('gives a new store each time', () => {
    expect(service.create()).not.toBe(service.create());
  });
});
