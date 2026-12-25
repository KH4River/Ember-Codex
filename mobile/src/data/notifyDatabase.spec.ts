import { describe, expect, it, vi } from 'vitest';

import type { DatabaseApi } from '../../../shared/api/DatabaseApi';
import { serverTranslator } from '../../../shared/i18n/server';
import { createImportNotification } from '../../../shared/packs/importNotification';
import type { ImportProgressHandler } from '../../../shared/packs/importPack';
import { notifyDatabase } from './notifyDatabase';

const frame = { phase: 'Origins', percent: 12, rowsWritten: 0 };

let storedLocale: 'en' | 'es' = 'en';

function setup(api: Partial<DatabaseApi>) {
  storedLocale = 'en';
  const shade = {
    start: vi.fn(async () => undefined),
    update: vi.fn(async () => undefined),
    finish: vi.fn(async () => undefined),
  };
  const database = notifyDatabase(
    {
      api: api as DatabaseApi,
      async boot(onProgress?: ImportProgressHandler, onLocale?: (locale: 'en' | 'es') => void) {
        onLocale?.(storedLocale);
        onProgress?.(frame);
      },
    },
    'en',
    (locale) =>
      createImportNotification(shade, (message) => serverTranslator(locale())(message))
  );
  return { shade, database };
}

describe('the notifying database', () => {
  it('reports the first seed and still hands on its progress', async () => {
    const { shade, database } = setup({});
    const seen: number[] = [];

    await database.boot((progress) => seen.push(progress.percent));

    expect(seen).toEqual([12]);
    expect(shade.start).toHaveBeenCalledWith({
      title: 'Importing content',
      text: 'Origins',
      percent: 12,
    });
    expect(shade.finish).toHaveBeenCalledWith({ text: 'Content ready' });
  });

  it('words a later boot in the language the player chose, not the device\'s', async () => {
    const { shade, database } = setup({});
    storedLocale = 'es';

    await database.boot();

    expect(shade.start).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Importando contenido' }),
    );
  });

  it('reports a refused pack import as failed, in its language', async () => {
    const { shade, database } = setup({
      async importPack(_contents, _options, onProgress) {
        onProgress?.(frame);
        return { status: 'invalid', problems: [] };
      },
    });

    await database.api.importPack('{}', { locale: 'es' });

    expect(shade.finish).toHaveBeenCalledWith({ text: 'No se pudo importar el contenido' });
  });

  it('reports a restore that left something out as failed', async () => {
    const { shade, database } = setup({
      async restoreBundle(_contents, _locale, onProgress) {
        onProgress?.(frame);
        return {
          status: 'ok',
          report: {
            packs: { added: [], refused: [{ name: 'a', reason: 'b' }] },
            characters: { added: [], refused: [] },
          },
        };
      },
    });

    await database.api.restoreBundle('{}', 'en');

    expect(shade.finish).toHaveBeenCalledWith({ text: 'Content import failed' });
  });
});
