import type { DatabasePort } from '../db/DatabasePort';
import { readSettings } from '../db/repositories/settings';
import { findPackSource } from '../db/repositories/sources';
import { importPack } from '../packs/importPack';
import { applyContentLanguage } from './contentLanguage';
import { SRD_PACK_JSON } from './srdPack';
import { STARTER_PACK_JSON, STARTER_PACK_KEY } from './starterPack';

/** The database carries the SRD on first launch and the app's own starter
 *  premades beside it. Both go through the same importer a user's pack does.
 *  An install without the proficiency tables is the previous SRD seed, so it
 *  is replaced once with the current file; later launches see the choices and
 *  stay cheap. After seeding, the SRD is put in the language the player chose
 *  last time; a matching edition costs one row read. */
export async function ensureSrdContent(port: DatabasePort): Promise<void> {
  await ensureSrdPack(port);
  await ensureStarterPack(port);
  const settings = await readSettings(port);
  await applyContentLanguage(port, settings.uiLocale);
}

async function ensureSrdPack(port: DatabasePort): Promise<void> {
  const installed = await findPackSource(port, 'srd-5.2.1');
  if (installed !== undefined) {
    const choices = await port.get<{ n: number }>(
      'SELECT COUNT(*) AS n FROM class_skill_choice',
    );
    if ((choices?.n ?? 0) > 0) {
      return;
    }
    await importPack(port, JSON.parse(SRD_PACK_JSON), { mode: 'replace' });
    return;
  }
  await importPack(port, JSON.parse(SRD_PACK_JSON));
}

/** The starter pack depends on the SRD refs, so it runs after that import. If
 *  its premade rows disappeared with a removed pack, the count check restores
 *  them on the next launch. */
async function ensureStarterPack(port: DatabasePort): Promise<void> {
  const installed = await findPackSource(port, STARTER_PACK_KEY);
  if (installed !== undefined) {
    const count = await port.get<{ n: number }>(
      'SELECT COUNT(*) AS n FROM premade WHERE source_id = ?',
      [installed.id],
    );
    if ((count?.n ?? 0) > 0) return;
    await importPack(port, JSON.parse(STARTER_PACK_JSON), { mode: 'replace' });
    return;
  }
  await importPack(port, JSON.parse(STARTER_PACK_JSON));
}
