import type { DatabasePort } from '../db/DatabasePort';
import { readSettings, writeSetting } from '../db/repositories/settings';
import { findPackSource } from '../db/repositories/sources';
import { serverTranslator } from '../i18n/server';
import type { Translate } from '../packs/diagnostics';
import { importPack, type ImportProgress, type ImportProgressHandler } from '../packs/importPack';
import { applyContentLanguage } from './contentLanguage';
import { SRD_PACK_JSON } from './srdPack';
import { STARTER_PACK_JSON, STARTER_PACK_KEY } from './starterPack';

const SRD_CONTENT_HASH_KEY = 'srd_content_hash';

/** A stable fingerprint of the bundled pack. The generated JSON is one string,
 *  so a change to any key changes the hash; an existing database re-imports
 *  the pack instead of keeping the rows it seeded on first launch. */
function contentHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

/** The database carries the SRD on first launch and the app's own starter
 *  premades beside it. Both go through the same importer a user's pack does.
 *  An install without the proficiency tables is the previous SRD seed, so it
 *  is replaced once with the current file; later launches see the choices and
 *  stay cheap. After seeding, the SRD is put in the language the player chose
 *  last time; a matching edition costs one row read. */
export async function ensureSrdContent(
  port: DatabasePort,
  onProgress?: ImportProgressHandler,
): Promise<void> {
  const settings = await readSettings(port);
  const t = serverTranslator(settings.uiLocale);
  let lastPercent = 0;
  const report = (from: number, to: number): ImportProgressHandler | undefined => {
    if (onProgress === undefined) return undefined;
    return (progress) => {
      const staged = scale(progress, from, to);
      lastPercent = staged.percent;
      onProgress(staged);
    };
  };
  // The seed is the bulk of the first launch. Split the bar between the SRD,
  // the small starter pack and the language pass so the screen moves steadily
  // instead of starting over for each pack.
  await ensureSrdPack(port, report(0, 70), t);
  await ensureStarterPack(port, report(70, 80), t);
  await applyContentLanguage(port, settings.uiLocale, report(80, 100), t);
  // A stage with nothing to do emits nothing, so a first launch in the shipped
  // language would stop at the starter's boundary. Close the bar once.
  if (lastPercent > 0 && lastPercent < 100) {
    onProgress?.({ phase: t({ key: 'boot.finishing' }), percent: 100, rowsWritten: 0 });
  }
}

async function ensureSrdPack(
  port: DatabasePort,
  onProgress: ImportProgressHandler | undefined,
  t: Translate,
): Promise<void> {
  const bundled = JSON.parse(SRD_PACK_JSON) as Parameters<typeof importPack>[1];
  const hash = contentHash(SRD_PACK_JSON);
  const stored = await port.get<{ value: string }>(
    'SELECT value FROM app_setting WHERE setting_key = ?',
    [SRD_CONTENT_HASH_KEY],
  );
  const installed = await findPackSource(port, 'srd-5.2.1');
  if (installed !== undefined) {
    const choices = await port.get<{ n: number }>(
      'SELECT COUNT(*) AS n FROM class_skill_choice',
    );
    if (stored?.value === hash && (choices?.n ?? 0) > 0) {
      return;
    }
    await importPack(port, bundled, { mode: 'replace' }, onProgress, t);
    await writeSetting(port, SRD_CONTENT_HASH_KEY, hash);
    return;
  }
  await importPack(port, bundled, {}, onProgress, t);
  await writeSetting(port, SRD_CONTENT_HASH_KEY, hash);
}

/** The starter pack depends on the SRD refs, so it runs after that import. If
 *  its premade rows disappeared with a removed pack, the count check restores
 *  them on the next launch. */
async function ensureStarterPack(
  port: DatabasePort,
  onProgress: ImportProgressHandler | undefined,
  t: Translate,
): Promise<void> {
  const installed = await findPackSource(port, STARTER_PACK_KEY);
  if (installed !== undefined) {
    const count = await port.get<{ n: number }>(
      'SELECT COUNT(*) AS n FROM premade WHERE source_id = ?',
      [installed.id],
    );
    if ((count?.n ?? 0) > 0) return;
    await importPack(
      port,
      JSON.parse(STARTER_PACK_JSON),
      { mode: 'replace' },
      onProgress,
      t,
    );
    return;
  }
  await importPack(port, JSON.parse(STARTER_PACK_JSON), {}, onProgress, t);
}

/** Map one import's 0-100 onto its slice of the whole seed. */
function scale(progress: ImportProgress, from: number, to: number): ImportProgress {
  return {
    ...progress,
    percent: Math.round(from + ((to - from) * progress.percent) / 100),
  };
}
