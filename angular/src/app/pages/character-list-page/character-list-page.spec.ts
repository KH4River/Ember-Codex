import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import type { BundleRestoreReport } from '@/api/backupBundle';
import { BackupService } from '@/characters/backup.service';
import { CharactersService } from '@/characters/characters.service';
import { LocaleService } from '@/locale/locale.service';

import { CharacterListPage } from './character-list-page';

const report: BundleRestoreReport = {
  characters: {
    added: ['Thia'],
    refused: [{ name: 'Bram', reason: 'install pack "my-homebrew" first' }],
  },
  packs: { added: ['my-homebrew'], refused: [] },
};

function setup() {
  const characters = { list: vi.fn(async () => []) };
  const backup = {
    exportAll: vi.fn<() => Promise<boolean>>(async () => true),
    restore: vi.fn(),
  };
  TestBed.configureTestingModule({
    imports: [CharacterListPage],
    providers: [
      provideRouter([]),
      { provide: CharactersService, useValue: characters },
      { provide: BackupService, useValue: backup },
    ],
  });
  return { backup };
}

describe('CharacterListPage', () => {
  it('reports what a restore added and what it refused', async () => {
    const { backup } = setup();
    backup.restore.mockResolvedValue({ status: 'restored', report });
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
    const { backup } = setup();
    await TestBed.inject(LocaleService).setLocale('es');
    backup.restore.mockResolvedValue({ status: 'restored', report });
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
    const { backup } = setup();
    backup.restore.mockResolvedValue({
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
    const { backup } = setup();
    backup.exportAll.mockResolvedValue(false);
    const fixture = TestBed.createComponent(CharacterListPage);
    const component = fixture.componentInstance;
    await fixture.whenStable();

    await component.exportBackup();

    expect(component.notice()).toBeNull();
    expect(component.problems()).toEqual([]);
  });
});
