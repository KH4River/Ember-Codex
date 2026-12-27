import { describe, expect, it, vi } from 'vitest';

import type { PackImportResult } from '../api/DatabaseApi';
import type { OpenedJson } from '../api/JsonFilesApi';
import { EN } from '../i18n/en';
import { ES } from '../i18n/es';
import { translate, type MessageRef } from '../i18n/messages';
import type { SavePackResult } from '../models/Authoring';
import type { PackFile } from '../models/ContentPack';
import type { PackSummary } from '../models/PackSummary';
import type { ImportProgressHandler } from './importPack';
import type { ImportTextOptions } from './importPackText';
import type { PackRemoval } from './removePack';
import type { TranslationResult } from './translation';
import {
  countLine,
  creditedPacks,
  hasOwnDetails,
  NEW_PACK,
  totalsText,
  createPacksStore,
  packLabel,
  packsNoticeText,
  suggestedKey,
  type PacksStore,
} from './packsStore';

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

const imported = (): PackImportResult => ({
  status: 'ok',
  outcome: {
    status: 'imported',
    file: aPack,
    result: {
      sourceId: 1,
      sourceSlug: 'my-homebrew',
      warnings: [],
      counts: [{ table: 'spell', inserted: 3, updated: 1 }],
      rowsWritten: 9,
      elapsedMs: 12,
    },
  },
});

const needsMode = (): PackImportResult => ({
  status: 'ok',
  outcome: { status: 'needs-mode', contents: '{"pack":true}', file: aPack, installed: homebrew },
});

const blocked: PackImportResult = { status: 'blocked', blockers: ['key taken'] };

const picked: OpenedJson = { name: 'p.json', contents: '{"pack":true}' };

function fakeApi() {
  return {
    listPacks: vi.fn(async (): Promise<PackSummary[]> => [homebrew]),
    importPack: vi.fn(
      async (
        _contents: string,
        _options?: ImportTextOptions,
        _onProgress?: ImportProgressHandler
      ): Promise<PackImportResult> => imported()
    ),
    exportPack: vi.fn(async () => '{}'),
    importTranslation: vi.fn(
      async (): Promise<TranslationResult> => ({
        status: 'ok',
        report: { source: 'my-homebrew', locale: 'es', translated: 3, missing: ['spell/x'] },
      })
    ),
    removePack: vi.fn(async (): Promise<PackRemoval> => ({ removed: true })),
    createPack: vi.fn(async (): Promise<SavePackResult> => ({ ok: true, slug: 'mine' })),
    editPack: vi.fn(async (): Promise<SavePackResult> => ({ ok: true, slug: 'mine' })),
  };
}

function fakeFiles() {
  return {
    openJson: vi.fn(async (): Promise<OpenedJson | null> => picked),
    saveJson: vi.fn(async () => true),
  };
}

async function opened(api = fakeApi(), files = fakeFiles()) {
  const store = createPacksStore(api, files, () => 'es');
  await store.load();
  return { store, api, files };
}

/** A store that has asked replace or keep-both. */
async function asked(api = fakeApi()) {
  api.importPack.mockResolvedValueOnce(needsMode());
  const world = await opened(api);
  await world.store.importPicked();
  return world;
}

const pendingSlug = (store: PacksStore) => store.state().pendingImport?.installed.slug;

describe('createPacksStore', () => {
  it('lists the installed packs', async () => {
    const { store } = await opened();

    expect(store.state().packs).toEqual([homebrew]);
  });

  it('makes a pack from its name', async () => {
    const { store, api } = await opened();
    store.newPack();
    store.writeDetails({ name: 'Mine' });

    await store.saveDetails();

    expect(api.createPack).toHaveBeenCalledWith({ ...NEW_PACK, name: 'Mine' }, 'es');
    expect(store.state().writing).toBeNull();
    expect(store.state().notice).toEqual([{ key: 'packs.saved', values: { name: 'Mine' } }]);
    expect(api.listPacks).toHaveBeenCalledTimes(2);
  });

  it('keeps refused details on screen, with why', async () => {
    const { store, api } = await opened();
    api.editPack.mockResolvedValueOnce({ ok: false, problems: ['no name'] });
    store.editDetails({ ...homebrew, isOwn: true });
    store.writeDetails({ name: '' });

    await store.saveDetails();

    expect(store.state().writing).toMatchObject({
      slug: 'my-homebrew',
      details: { name: '', version: '1.0.0' },
      problems: ['no name'],
    });
  });

  it('offers the details of the packs made here, but not of the custom items', () => {
    expect(hasOwnDetails({ ...homebrew, isOwn: true })).toBe(true);
    expect(hasOwnDetails(homebrew)).toBe(false);
    expect(hasOwnDetails({ ...homebrew, slug: 'ember-custom', isOwn: true })).toBe(false);
  });

  it('says why the list could not be read', async () => {
    const api = fakeApi();
    api.listPacks.mockRejectedValueOnce(new Error('locked'));
    const { store } = await opened(api);
    expect(store.state().problems).toEqual(['locked']);

    api.listPacks.mockRejectedValueOnce('nope');
    await store.load();
    expect(store.state().problems).toEqual([{ key: 'error.packOperation' }]);
  });

  it('imports the picked file in the current language and reloads', async () => {
    const { store, api, files } = await opened();

    await store.importPicked();

    expect(files.openJson).toHaveBeenCalledWith('es');
    expect(api.importPack).toHaveBeenCalledWith(
      '{"pack":true}',
      { locale: 'es' },
      expect.any(Function)
    );
    expect(store.state().lastImport).toMatchObject({
      status: 'imported',
      name: 'My Homebrew',
      added: 3,
      updated: 1,
      rowsWritten: 9,
    });
    expect(api.listPacks).toHaveBeenCalledTimes(2);
    expect(store.state().busy).toBe(false);
  });

  it('does nothing when the picker is cancelled', async () => {
    const files = fakeFiles();
    files.openJson.mockResolvedValue(null);
    const { store, api } = await opened(fakeApi(), files);

    await store.importPicked();

    expect(api.importPack).not.toHaveBeenCalled();
    expect(store.state().lastImport).toBeNull();
  });

  it('imports a drafted pack without asking for a file', async () => {
    const { store, api, files } = await opened();
    await store.importDrafted('{"drafted":true}');

    expect(files.openJson).not.toHaveBeenCalled();
    expect(api.importPack).toHaveBeenCalledWith('{"drafted":true}', { locale: 'es' }, expect.any(Function));
  });

  it('keeps the progress the import reports, and tells its listeners', async () => {
    const api = fakeApi();
    const progress = { phase: 'Spells', percent: 40, rowsWritten: 120 };
    api.importPack.mockImplementation(async (_contents, _options, onProgress) => {
      onProgress?.(progress);
      return imported();
    });
    const { store } = await opened(api);
    const seen: unknown[] = [];
    store.subscribe(() => seen.push(store.state().importProgress));

    await store.importPicked();

    expect(seen).toContainEqual(progress);
  });

  it('reports a refused file', async () => {
    const api = fakeApi();
    api.importPack.mockResolvedValueOnce({ status: 'invalid', problems: ['bad json'] });
    const { store } = await opened(api);

    await store.importPicked();
    expect(store.state().lastImport).toMatchObject({ status: 'refused', reasons: ['bad json'] });

    api.importPack.mockResolvedValueOnce(blocked);
    await store.importPicked();
    expect(store.state().lastImport).toMatchObject({ status: 'refused', reasons: ['key taken'] });
  });

  it('asks before touching an installed pack', async () => {
    const { store, api } = await asked();

    expect(pendingSlug(store)).toBe('my-homebrew');
    expect(api.listPacks).toHaveBeenCalledTimes(1);
  });

  it('replaces with the same text', async () => {
    const { store, api } = await asked();

    await store.replaceInstalled();

    expect(api.importPack).toHaveBeenLastCalledWith(
      '{"pack":true}',
      { mode: 'replace', locale: 'es' },
      expect.any(Function)
    );
    expect(store.state().pendingImport).toBeNull();
    expect(store.state().newKey).toBe('');
  });

  it('keeps both under the typed key, without the spaces around it', async () => {
    const { store, api } = await asked();

    store.setNewKey('  my-homebrew-v2 ');
    await store.keepBoth();

    expect(api.importPack).toHaveBeenLastCalledWith(
      '{"pack":true}',
      { mode: 'keep-both', newSlug: 'my-homebrew-v2', locale: 'es' },
      expect.any(Function)
    );
  });

  it('asks for a key before keeping both', async () => {
    const { store, api } = await asked();

    for (const key of ['', '   ']) {
      store.setNewKey(key);
      await store.keepBoth();
      expect(store.state().problems).toEqual([{ key: 'packs.enterNewKey' }]);
    }
    expect(api.importPack).toHaveBeenCalledTimes(1);
  });

  it('keeps the panel and the key when the second try is refused', async () => {
    const { store, api } = await asked();
    api.importPack.mockResolvedValueOnce(blocked);

    store.setNewKey('srd');
    await store.keepBoth();

    expect(store.state().lastImport?.status).toBe('refused');
    expect(pendingSlug(store)).toBe('my-homebrew');
    expect(store.state().newKey).toBe('srd');
  });

  it('forgets the typed key when another file asks', async () => {
    const { store, api } = await asked();
    store.setNewKey('mine');
    api.importPack.mockResolvedValueOnce(needsMode());

    await store.importPicked();

    expect(store.state().newKey).toBe('');
  });

  it('closes the panel when another file is chosen, not on cancel', async () => {
    const { store, api, files } = await asked();

    files.openJson.mockResolvedValueOnce(null);
    await store.importPicked();
    expect(pendingSlug(store)).toBe('my-homebrew');

    api.importPack.mockResolvedValueOnce(blocked);
    await store.importPicked();
    expect(store.state().pendingImport).toBeNull();
  });

  it('closes the panel on cancel and forgets the key', async () => {
    const { store } = await asked();
    store.setNewKey('mine');

    store.cancelImport();

    expect(store.state().pendingImport).toBeNull();
    expect(store.state().newKey).toBe('');
  });

  it('ignores a second press while importing', async () => {
    const { store, api } = await asked();

    await Promise.all([store.replaceInstalled(), store.replaceInstalled()]);

    expect(api.importPack).toHaveBeenCalledTimes(2);
  });

  it('shows a picker failure and can be pressed again', async () => {
    const files = fakeFiles();
    files.openJson.mockRejectedValueOnce(new Error('no file channel'));
    const { store, api } = await opened(fakeApi(), files);

    await store.importPicked();
    expect(store.state().problems).toEqual(['no file channel']);
    expect(store.state().busy).toBe(false);

    await store.importPicked();
    expect(api.importPack).toHaveBeenCalledTimes(1);
  });

  it('keeps the report when the list cannot be reloaded', async () => {
    const { store, api } = await opened();
    api.listPacks.mockRejectedValueOnce(new Error('locked'));

    await store.importPicked();

    expect(store.state().lastImport?.status).toBe('imported');
    expect(store.state().problems).toEqual(['locked']);
  });

  it('reports what a translation changed', async () => {
    const { store, api } = await opened();

    await store.importTranslation();

    expect(api.importTranslation).toHaveBeenCalledWith('{"pack":true}', 'es');
    expect(store.state().notice).toEqual([
      { key: 'packs.translationDone', values: { count: 3, source: 'my-homebrew' } },
      { key: 'packs.translationMissing', values: { count: 1 } },
    ]);
    expect(api.listPacks).toHaveBeenCalledTimes(2);
  });

  it('clears the pack report when a translation file is chosen', async () => {
    const { store, files } = await opened();
    await store.importPicked();

    files.openJson.mockResolvedValueOnce(null);
    await store.importTranslation();
    expect(store.state().lastImport).not.toBeNull();

    await store.importTranslation();
    expect(store.state().lastImport).toBeNull();
  });

  it('shows why a translation was refused', async () => {
    const api = fakeApi();
    api.importTranslation.mockResolvedValueOnce({ status: 'invalid', problems: ['not one'] });
    const { store } = await opened(api);

    await store.importTranslation();

    expect(store.state().problems).toEqual(['not one']);
    expect(store.state().notice).toBeNull();
  });

  it('exports under the pack key', async () => {
    const { store, api, files } = await opened();

    await store.exportPack('a/b c');

    expect(api.exportPack).toHaveBeenCalledWith('a/b c', 'es');
    expect(files.saveJson).toHaveBeenCalledWith('{}', 'a_b_c.json', 'es');
    expect(store.state().notice).toEqual([{ key: 'packs.exported', values: { slug: 'a/b c' } }]);
  });

  it('says nothing when the save is cancelled', async () => {
    const files = fakeFiles();
    files.saveJson.mockResolvedValue(false);
    const { store } = await opened(fakeApi(), files);

    await store.exportPack('my-homebrew');

    expect(store.state().notice).toBeNull();
  });

  it('keeps the question open when a removal is blocked', async () => {
    const api = fakeApi();
    api.removePack.mockResolvedValueOnce({ removed: false, blockers: ['in use'] });
    const { store } = await opened(api);
    store.askToRemove(homebrew);

    await store.remove(homebrew);

    expect(api.removePack).toHaveBeenCalledWith('my-homebrew', 'es');
    expect(store.state().confirmingRemoval).toEqual(homebrew);
    expect(store.state().problems).toEqual(['in use']);
    expect(api.listPacks).toHaveBeenCalledTimes(1);

    store.cancelRemoval();
    expect(store.state().confirmingRemoval).toBeNull();
  });

  it('reloads after a removal and closes its panel', async () => {
    const { store, api } = await asked();
    store.setNewKey('mine');
    store.askToRemove(homebrew);

    await store.remove(homebrew);

    expect(store.state()).toMatchObject({
      pendingImport: null,
      newKey: '',
      confirmingRemoval: null,
      notice: [{ key: 'packs.removed', values: { slug: 'my-homebrew' } }],
    });
    expect(api.listPacks).toHaveBeenCalledTimes(2);
  });

  it('keeps the panel of a pack that was not the one removed', async () => {
    const { store } = await asked();

    await store.remove({ ...homebrew, slug: 'other' });

    expect(pendingSlug(store)).toBe('my-homebrew');
  });
});

describe('pack screen texts', () => {
  const t = (message: Parameters<typeof translate>[1]) => translate(EN, message);

  it('offers the key with -v2', () => {
    expect(suggestedKey(homebrew)).toBe('my-homebrew-v2');
  });

  it('words a count line, keeping an unknown table', () => {
    expect(countLine({ table: 'spell', inserted: 3, updated: 1 }, t)).toBe(
      'spell: 3 added, 1 updated'
    );
    expect(countLine({ table: 'mystery', inserted: 1, updated: 0 }, t)).toBe(
      'mystery: 1 added, 0 updated'
    );
  });

  it('joins the sentences of a notice', () => {
    const notice: MessageRef[] = [
      { key: 'packs.translationDone', values: { count: 3, source: 'x' } },
      { key: 'packs.translationMissing', values: { count: 1 } },
    ];

    expect(packsNoticeText(notice, t)).toBe(
      'Translated 3 entries of "x". 1 entries matched no installed row.'
    );
  });
});

describe('the credits and the import totals', () => {
  it('credits only the packs that carry an attribution', () => {
    const credited = { ...homebrew, slug: 'srd', license: 'CC-BY-4.0', attribution: 'SRD' };

    expect(creditedPacks([homebrew, credited])).toEqual([credited]);
  });

  it("names the player's own pack in the app's language", () => {
    const spanish = (message: MessageRef) => translate(ES, message);

    expect(packLabel({ slug: 'ember-custom', name: 'Custom items' }, spanish)).toBe(
      'Contenido personalizado'
    );
    expect(packLabel(homebrew, spanish)).toBe(homebrew.name);
  });

  it('counts what was skipped after the totals', () => {
    const t = (message: MessageRef) => translate(EN, message);
    const report = { added: 2, updated: 1, rowsWritten: 9, warnings: ['x'] };

    expect(totalsText(report, t)).toBe(
      t({ key: 'packs.totals', values: { added: 2, updated: 1, rows: 9 } }) +
        t({ key: 'packs.skippedCount', values: { count: 1 } })
    );
    expect(totalsText({ ...report, warnings: [] }, t)).not.toContain('skipped');
  });
});
