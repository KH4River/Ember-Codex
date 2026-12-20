import { describe, expect, it, vi } from 'vitest';

import type { CharacterImportResult } from '../api/DatabaseApi';
import type { BundleRestoreResult } from '../api/backupBundle';
import { serverTranslator } from '../i18n/server';
import type { Character, CharacterSummary } from '../models/Character';
import { createCharacterList, lineText, noticeText } from './characterList';

const thia: CharacterSummary = {
  uuid: 'thia-uuid',
  name: 'Thía',
  imageSrc: null,
  imageAltText: null,
  species: 'Elf',
  background: 'Wayfarer',
  level: 1,
  classes: [{ name: 'Rogue', level: 1 }],
};

const imported = (warnings: string[] = []): CharacterImportResult => ({
  status: 'ok',
  outcome: {
    status: 'imported',
    character: { name: 'Thía' } as Character,
    uuid: thia.uuid,
    warnings,
  },
});

const needsMode: CharacterImportResult = {
  status: 'ok',
  outcome: {
    status: 'needs-mode',
    contents: '{"file":1}',
    character: { name: 'Thía' } as Character,
    installed: thia,
    warnings: [],
  },
};

const restored: BundleRestoreResult = {
  status: 'ok',
  report: {
    characters: { added: ['Thia'], refused: [{ name: 'Bram', reason: 'missing pack' }] },
    packs: { added: ['my-pack'], refused: [{ name: 'bad-pack', reason: 'broken' }] },
  },
};

function fakeApi() {
  return {
    listCharacters: vi.fn(async () => [thia]),
    deleteCharacter: vi.fn(async () => true),
    exportCharacter: vi.fn(async () => '{"character":1}'),
    importCharacter: vi.fn(async (): Promise<CharacterImportResult> => imported()),
    exportBundle: vi.fn(async () => '{"bundle":1}'),
    restoreBundle: vi.fn(async (): Promise<BundleRestoreResult> => restored),
  };
}

function fakeDevice() {
  return {
    files: {
      openJson: vi.fn(
        async (): Promise<{ name: string; contents: string } | null> => ({
          name: 'thia.json',
          contents: '{"file":1}',
        })
      ),
      saveJson: vi.fn(async () => true),
    },
    locale: () => 'es' as const,
    adopt: vi.fn(async () => undefined),
  };
}

function setup() {
  const api = fakeApi();
  const device = fakeDevice();
  return { api, device, list: createCharacterList(api, device) };
}

describe('the character list', () => {
  it('loads the stored characters', async () => {
    const { list } = setup();
    expect(list.state().characters).toBeNull();

    await list.load();

    expect(list.state().characters).toEqual([thia]);
  });

  it('tells its listeners when something changes', async () => {
    const { list } = setup();
    const listener = vi.fn();
    const stop = list.subscribe(listener);
    await list.load();
    expect(listener).toHaveBeenCalled();

    stop();
    listener.mockClear();
    await list.load();
    expect(listener).not.toHaveBeenCalled();
  });

  it('says why a load failed, and clears it on retry', async () => {
    const { api, list } = setup();
    api.listCharacters.mockRejectedValueOnce(new Error('locked'));

    await list.load();
    expect(list.state().problems).toEqual(['locked']);
    expect(list.state().characters).toBeNull();

    await list.load();
    expect(list.state().problems).toEqual([]);
    expect(list.state().characters).toEqual([thia]);
  });

  it('words a failure that is not an Error', async () => {
    const { api, list } = setup();
    api.listCharacters.mockRejectedValueOnce('nope');

    await list.load();

    expect(list.state().problems).toEqual([{ key: 'error.characterOperation' }]);
  });

  it('imports a picked file', async () => {
    const { api, list } = setup();
    api.importCharacter.mockResolvedValue(imported(['old format']));

    await list.importPicked();

    expect(api.importCharacter).toHaveBeenCalledWith('{"file":1}', { locale: 'es' });
    expect(list.state().notice).toEqual({
      key: 'list.notice.imported',
      values: { name: 'Thía' },
    });
    expect(list.state().warnings).toEqual(['old format']);
    expect(list.state().characters).toEqual([thia]);
    expect(list.state().busy).toBe(false);
  });

  it('reports a file it cannot take', async () => {
    const { api, list } = setup();
    api.importCharacter.mockResolvedValueOnce({ status: 'invalid', problems: ['not JSON'] });
    await list.importPicked();
    expect(list.state().problems).toEqual(['not JSON']);

    api.importCharacter.mockResolvedValueOnce({ status: 'blocked', blockers: ['needs a pack'] });
    await list.importPicked();
    expect(list.state().problems).toEqual(['needs a pack']);
  });

  it.each([
    ['replaceInstalled', 'replace'],
    ['keepBoth', 'keep-both'],
  ] as const)('asks before writing over a stored character: %s', async (answer, mode) => {
    const { api, list } = setup();
    api.importCharacter.mockResolvedValueOnce(needsMode);
    await list.importPicked();
    expect(list.state().pendingImport).toEqual({ contents: '{"file":1}', installed: thia });

    await list[answer]();

    expect(api.importCharacter).toHaveBeenLastCalledWith('{"file":1}', { mode, locale: 'es' });
    expect(list.state().pendingImport).toBeNull();
  });

  it('drops the replace question when it is cancelled', async () => {
    const { api, list } = setup();
    api.importCharacter.mockResolvedValueOnce(needsMode);
    await list.importPicked();

    list.cancelImport();

    expect(list.state().pendingImport).toBeNull();
    expect(api.importCharacter).toHaveBeenCalledTimes(1);
  });

  it('does nothing when the open picker is dismissed', async () => {
    const { api, device, list } = setup();
    api.importCharacter.mockResolvedValueOnce(needsMode);
    await list.importPicked();
    device.files.openJson.mockResolvedValueOnce(null);

    await list.importPicked();

    expect(api.importCharacter).toHaveBeenCalledTimes(1);
    expect(list.state().notice).toBeNull();
    expect(list.state().problems).toEqual([]);
    expect(list.state().pendingImport).not.toBeNull();
  });

  it('exports one character under its own name', async () => {
    const { api, device, list } = setup();

    await list.exportCharacter(thia);

    expect(api.exportCharacter).toHaveBeenCalledWith('thia-uuid', 'es');
    expect(device.files.saveJson).toHaveBeenCalledWith('{"character":1}', 'Thia.json', 'es');
    expect(list.state().notice).toEqual({ key: 'list.notice.exported', values: { name: 'Thía' } });

    device.files.saveJson.mockResolvedValueOnce(false);
    await list.exportCharacter(thia);
    expect(list.state().notice).toBeNull();
  });

  it('writes the backup under one name', async () => {
    const { device, list } = setup();

    await list.exportBackup();

    expect(device.files.saveJson).toHaveBeenCalledWith(
      '{"bundle":1}',
      'ember-codex-backup.json',
      'es'
    );
    expect(list.state().notice).toEqual({ key: 'list.notice.backup' });

    device.files.saveJson.mockResolvedValueOnce(false);
    await list.exportBackup();
    expect(list.state().notice).toBeNull();
    expect(list.state().problems).toEqual([]);
  });

  it('reports what a restore added and refused', async () => {
    const { api, device, list } = setup();

    await list.restoreBackup();

    expect(api.restoreBundle).toHaveBeenCalledWith('{"file":1}', 'es');
    expect(device.adopt).toHaveBeenCalled();
    expect(list.state().warnings).toEqual([
      { key: 'list.restore.refused', values: { name: 'bad-pack', reason: 'broken' } },
      { key: 'list.restore.refused', values: { name: 'Bram', reason: 'missing pack' } },
    ]);
    expect(list.state().notice).toEqual({ restored: { characters: 1, packs: 1 } });
    expect(list.state().characters).toEqual([thia]);
  });

  it('refuses a foreign bundle and leaves everything as it is', async () => {
    const { api, device, list } = setup();
    api.restoreBundle.mockResolvedValueOnce({ status: 'invalid', problems: ['not a backup'] });

    await list.restoreBackup();

    expect(list.state().problems).toEqual(['not a backup']);
    expect(device.adopt).not.toHaveBeenCalled();
    expect(api.listCharacters).not.toHaveBeenCalled();
  });

  it('does not read the database when the restore picker is dismissed', async () => {
    const { api, device, list } = setup();
    device.files.openJson.mockResolvedValueOnce(null);

    await list.restoreBackup();

    expect(api.restoreBundle).not.toHaveBeenCalled();
    expect(list.state().notice).toBeNull();
  });

  it('keeps the summary when the reload after a restore fails', async () => {
    const { api, list } = setup();
    api.listCharacters.mockRejectedValueOnce(new Error('locked'));

    await list.restoreBackup();

    expect(list.state().notice).toEqual({ restored: { characters: 1, packs: 1 } });
    expect(list.state().problems).toEqual(['locked']);
  });

  it('removes after a confirmation', async () => {
    const { api, list } = setup();
    list.askToRemove(thia);
    expect(list.state().confirmingRemoval).toEqual(thia);

    await list.remove(thia);

    expect(api.deleteCharacter).toHaveBeenCalledWith('thia-uuid');
    expect(list.state().confirmingRemoval).toBeNull();
    expect(list.state().notice).toEqual({ key: 'list.notice.removed', values: { name: 'Thía' } });
  });

  it('forgets a removal that is cancelled', () => {
    const { list } = setup();
    list.askToRemove(thia);

    list.cancelRemoval();

    expect(list.state().confirmingRemoval).toBeNull();
  });

  it('closes the replace question for a removed character', async () => {
    const { api, list } = setup();
    api.importCharacter.mockResolvedValueOnce(needsMode);
    await list.importPicked();

    await list.remove(thia);

    expect(list.state().pendingImport).toBeNull();
  });

  it('ignores a press while busy', async () => {
    const { api, list } = setup();
    let finish = (_bundle: string): void => undefined;
    api.exportBundle.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));

    const first = list.exportBackup();
    await list.exportBackup();
    await list.remove(thia);
    list.askToRemove(thia);
    finish('{"bundle":1}');
    await first;

    expect(api.exportBundle).toHaveBeenCalledTimes(1);
    expect(api.deleteCharacter).not.toHaveBeenCalled();
    expect(list.state().confirmingRemoval).toBeNull();
  });

  it('does no file action without a device', async () => {
    const api = fakeApi();
    const list = createCharacterList(api);
    const before = list.state();

    await list.importPicked();
    await list.exportCharacter(thia);
    await list.exportBackup();
    await list.restoreBackup();

    expect(list.state()).toBe(before);
    expect(api.exportBundle).not.toHaveBeenCalled();
    expect(api.exportCharacter).not.toHaveBeenCalled();
  });

  it('words the lines and the notice', () => {
    const t = serverTranslator('en');

    expect(noticeText({ restored: { characters: 1, packs: 2 } }, t)).toBe(
      'Restored 1 character and 2 packs.'
    );
    expect(noticeText({ key: 'list.notice.removed', values: { name: 'Thía' } }, t)).toBe(
      'Removed "Thía".'
    );
    expect(lineText('as it came', t)).toBe('as it came');
    expect(lineText({ key: 'error.characterOperation' }, t)).toBe('the character operation failed');
  });
});
