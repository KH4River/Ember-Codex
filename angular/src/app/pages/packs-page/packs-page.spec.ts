import { ComponentFixture, TestBed } from '@angular/core/testing';

import type { PackFile } from '@/models/ContentPack';
import type { PackSummary } from '@/models/PackSummary';
import type { ImportCount } from '@/packs/importPack';
import { DatabaseService } from '@/shell/database.service';
import { JsonFilesService } from '@/shell/json-files.service';

import { PacksPage } from './packs-page';

/** The page is a view over the packs store: every case here is one outcome the
 *  database or the file picker can return, rendered. */
describe('PacksPage', () => {
  const database = {
    listPacks: vi.fn(),
    importPack: vi.fn(),
    importTranslation: vi.fn(),
    exportPack: vi.fn(),
    removePack: vi.fn(),
    createPack: vi.fn(),
    editPack: vi.fn(),
  };
  const files = {
    openJson: vi.fn(),
    saveJson: vi.fn(),
  };

  const homebrew: PackSummary = {
    slug: 'my-homebrew',
    name: 'My Homebrew',
    version: '1.0.0',
    locale: 'en',
    importedAt: '2026-11-10T18:00:00Z',
    supersededBy: null,
    license: null,
    attribution: null,
    isOwn: false,
  };

  const aPack: PackFile = {
    format: 'ember-codex.pack',
    formatVersion: 1,
    source: {
      key: 'my-homebrew',
      name: 'My Homebrew',
      version: '1.0.0',
      license: null,
      attribution: null,
    },
  };

  const importedOutcome = (
    options: {
      warnings?: string[];
      counts?: ImportCount[];
      rowsWritten?: number;
      elapsedMs?: number;
    } = {},
  ) => ({
    status: 'ok',
    outcome: {
      status: 'imported',
      file: aPack,
      result: {
        sourceId: 1,
        sourceSlug: 'my-homebrew',
        warnings: options.warnings ?? [],
        counts: options.counts ?? [{ table: 'spell', inserted: 3, updated: 1 }],
        rowsWritten: options.rowsWritten ?? 9,
        elapsedMs: options.elapsedMs ?? 12,
      },
    },
  });

  const needsMode = () => ({
    status: 'ok',
    outcome: {
      status: 'needs-mode',
      contents: '{"pack":true}',
      file: aPack,
      installed: homebrew,
    },
  });

  const open = async (): Promise<ComponentFixture<PacksPage>> => {
    const fixture = TestBed.createComponent(PacksPage);
    await fixture.whenStable();
    return fixture;
  };

  const text = (fixture: ComponentFixture<PacksPage>): string =>
    (fixture.nativeElement as HTMLElement).textContent ?? '';

  const buttons = (fixture: ComponentFixture<PacksPage>, label: string): HTMLButtonElement[] => {
    const all = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('button'),
    ) as HTMLButtonElement[];
    return all.filter((button) => (button.textContent ?? '').trim() === label);
  };

  const click = async (fixture: ComponentFixture<PacksPage>, label: string): Promise<void> => {
    const [button] = buttons(fixture, label);
    if (button === undefined) {
      throw new Error(`no button labelled "${label}"`);
    }
    button.click();
    await fixture.whenStable();
  };

  const openModePanel = async (): Promise<ComponentFixture<PacksPage>> => {
    database.importPack.mockResolvedValueOnce(needsMode());
    const fixture = await open();
    await click(fixture, 'Import pack');
    return fixture;
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    database.listPacks.mockResolvedValue([]);
    files.openJson.mockResolvedValue({ name: 'p.json', contents: '{"pack":true}' });
    database.exportPack.mockResolvedValue('{"pack":true}');

    await TestBed.configureTestingModule({
      imports: [PacksPage],
      providers: [
        { provide: DatabaseService, useValue: database },
        { provide: JsonFilesService, useValue: files },
      ],
    }).compileComponents();
  });

  it('renders the packs the service lists', async () => {
    database.listPacks.mockResolvedValue([homebrew]);

    const fixture = await open();

    expect(text(fixture)).toContain('My Homebrew');
    expect(text(fixture)).toContain('my-homebrew');
  });

  it('makes a pack in the app', async () => {
    database.createPack.mockResolvedValue({ ok: true, slug: 'mine' });
    const fixture = await open();
    await click(fixture, 'New pack');
    const name = (fixture.nativeElement as HTMLElement).querySelector('input')!;
    name.value = 'Mine';
    name.dispatchEvent(new Event('input'));

    await click(fixture, 'Save');

    expect(database.createPack.mock.calls[0]![0]).toMatchObject({ name: 'Mine' });
    expect(text(fixture)).toContain('Saved “Mine”.');
  });

  it('edits the details of a pack made here only', async () => {
    database.listPacks.mockResolvedValue([homebrew]);
    const imported = await open();
    expect(buttons(imported, 'Edit details')).toEqual([]);

    database.listPacks.mockResolvedValue([{ ...homebrew, isOwn: true }]);
    const own = await open();
    expect(buttons(own, 'Edit details').length).toBe(1);
  });

  it('imports the picked file and reloads the list', async () => {
    database.importPack.mockResolvedValue(importedOutcome());
    database.listPacks.mockResolvedValueOnce([]).mockResolvedValue([homebrew]);

    const fixture = await open();
    await click(fixture, 'Import pack');

    expect(text(fixture)).toContain('Imported "My Homebrew".');
    expect(database.listPacks).toHaveBeenCalledTimes(2);
  });

  it('reports what the import wrote', async () => {
    database.importPack.mockResolvedValue(importedOutcome());

    const fixture = await open();
    await click(fixture, 'Import pack');

    const page = text(fixture);
    expect(page).toContain('Imported "My Homebrew".');
    expect(page).toContain('3 added');
    expect(page).toContain('1 updated');
    expect(page).toContain('9 rows written');
    expect(page).toContain('12 ms');
    expect(page).toContain('spell: 3 added, 1 updated');
  });

  it('lists what the importer skipped', async () => {
    database.importPack.mockResolvedValue(
      importedOutcome({ warnings: ['the feat "x" has no category'] }),
    );

    const fixture = await open();
    await click(fixture, 'Import pack');

    const page = text(fixture);
    expect(page).toContain('1 skipped');
    expect(page).toContain('the feat "x" has no category');
  });

  it('draws the progress the service reports', async () => {
    let finish: (value: unknown) => void = () => undefined;
    database.importPack.mockImplementation(
      async (_contents: unknown, _options: unknown, onProgress: (progress: unknown) => void) => {
        onProgress({ phase: 'Writing spells', percent: 40, rowsWritten: 120 });
        return new Promise((resolve) => {
          finish = resolve;
        });
      },
    );

    const fixture = await open();
    await click(fixture, 'Import pack');

    const page = text(fixture);
    expect(page).toContain('Writing spells');
    expect(page).toContain('40%');
    expect(page).toContain('120 rows written');
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('mat-progress-bar'),
    ).not.toBeNull();

    finish(importedOutcome());
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    expect(text(fixture)).not.toContain('Writing spells');
    expect(text(fixture)).toContain('Imported "My Homebrew".');
  });

  it('asks about an installed pack before writing anything', async () => {
    const fixture = await openModePanel();

    const input = (fixture.nativeElement as HTMLElement).querySelector('input');
    expect(text(fixture)).toContain('"My Homebrew" (my-homebrew) is already installed.');
    expect(input?.placeholder).toBe('my-homebrew-v2');
    expect(database.listPacks).toHaveBeenCalledTimes(1);
  });

  it('replaces the installed pack with the same text', async () => {
    database.importPack.mockResolvedValue(importedOutcome());
    const fixture = await openModePanel();

    await click(fixture, 'Replace my-homebrew');

    expect(database.importPack).toHaveBeenLastCalledWith(
      '{"pack":true}',
      { mode: 'replace', locale: 'en' },
      expect.any(Function),
    );
  });

  it('keeps both under the key the user types', async () => {
    database.importPack.mockResolvedValue(importedOutcome());
    const fixture = await openModePanel();

    const input = (fixture.nativeElement as HTMLElement).querySelector('input')!;
    input.value = 'my-homebrew-v2';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    await click(fixture, 'Keep both');

    expect(database.importPack).toHaveBeenLastCalledWith(
      '{"pack":true}',
      {
        mode: 'keep-both',
        newSlug: 'my-homebrew-v2',
        locale: 'en',
      },
      expect.any(Function),
    );
  });

  it('blocks keep-both while the key is empty', async () => {
    const fixture = await openModePanel();

    await click(fixture, 'Keep both');

    expect(database.importPack).toHaveBeenCalledTimes(1);
    expect(text(fixture)).toContain('enter a new key');
  });

  it('renders every validation problem', async () => {
    database.importPack.mockResolvedValue({
      status: 'invalid',
      problems: ['problem one', 'problem two'],
    });

    const fixture = await open();
    await click(fixture, 'Import pack');

    expect(text(fixture)).toContain('Nothing was imported.');
    expect(text(fixture)).toContain('problem one');
    expect(text(fixture)).toContain('problem two');
  });

  it('renders every import blocker', async () => {
    database.importPack.mockResolvedValue({
      status: 'blocked',
      blockers: ['blocker one', 'blocker two'],
    });

    const fixture = await open();
    await click(fixture, 'Import pack');

    expect(text(fixture)).toContain('blocker one');
    expect(text(fixture)).toContain('blocker two');
  });

  it('reports a written export', async () => {
    database.listPacks.mockResolvedValue([homebrew]);
    files.saveJson.mockResolvedValue(true);

    const fixture = await open();
    await click(fixture, 'Export');

    expect(database.exportPack).toHaveBeenCalledWith('my-homebrew', 'en');
    expect(files.saveJson).toHaveBeenCalledWith('{"pack":true}', 'my-homebrew.json', 'en');
    expect(text(fixture)).toContain('Exported "my-homebrew".');
  });

  it('renders removal blockers and keeps the row', async () => {
    database.listPacks.mockResolvedValue([homebrew]);
    database.removePack.mockResolvedValue({
      removed: false,
      blockers: ['cannot remove pack "my-homebrew": item "x" is used by character "Thia"'],
    });

    const fixture = await open();
    await click(fixture, 'Remove');
    expect(text(fixture)).toContain('Remove my-homebrew?');

    const [, confirm] = buttons(fixture, 'Remove');
    confirm.click();
    await fixture.whenStable();

    expect(text(fixture)).toContain('is used by character');
    expect(database.listPacks).toHaveBeenCalledTimes(1);
  });

  it('reloads after a clean removal', async () => {
    database.listPacks.mockResolvedValue([homebrew]);
    database.removePack.mockResolvedValue({ removed: true });

    const fixture = await open();
    await click(fixture, 'Remove');
    const [, confirm] = buttons(fixture, 'Remove');
    confirm.click();
    await fixture.whenStable();

    expect(text(fixture)).toContain('Removed "my-homebrew".');
    expect(database.listPacks).toHaveBeenCalledTimes(2);
  });

  it('reports a platform with no file channel', async () => {
    files.openJson.mockRejectedValue(
      new Error('opening and saving pack files needs the desktop or mobile app'),
    );

    const fixture = await open();
    await click(fixture, 'Import pack');

    expect(text(fixture)).toContain('needs the desktop or mobile app');
    expect(database.listPacks).toHaveBeenCalledTimes(1);
  });

  it('reports what a translation file changed, and what it could not find', async () => {
    database.importTranslation.mockResolvedValue({
      status: 'ok',
      report: {
        source: 'my-homebrew',
        locale: 'es',
        translated: 3,
        missing: ['spell/fireball'],
      },
    });

    const fixture = await open();
    await click(fixture, 'Import translation');

    expect(text(fixture)).toContain('Translated 3 entries of "my-homebrew".');
    expect(text(fixture)).toContain('1 entries matched no installed row.');
    expect(database.listPacks).toHaveBeenCalledTimes(2);
  });

  it('renders a refused translation instead of a count', async () => {
    database.importTranslation.mockResolvedValue({
      status: 'invalid',
      problems: ['this file is not an Ember Codex translation'],
    });

    const fixture = await open();
    await click(fixture, 'Import translation');

    expect(text(fixture)).toContain('not an Ember Codex translation');
  });
});
