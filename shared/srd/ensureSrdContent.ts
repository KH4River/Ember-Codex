import type { DatabasePort } from '../db/DatabasePort';
import { findPackSource } from '../db/repositories/sources';
import { importPack } from '../packs/importPack';
import { SRD_PACK_JSON } from './srdPack';

/** The database carries the SRD on first launch. The pack is generated from
 *  the published 5.2.1 API (see tools/generate-srd-pack.mjs), not typed in by
 *  hand, and goes through the same importer a user's pack does. An install
 *  without the proficiency tables is the previous seed, so it is replaced once
 *  with the current file; later launches see the choices and stay cheap. */
export async function ensureSrdContent(port: DatabasePort): Promise<void> {
  const installed = await findPackSource(port, 'srd-5.2.1');
  if (installed !== undefined) {
    const choices = await port.get<{ n: number }>(
      'SELECT COUNT(*) AS n FROM class_skill_choice',
    );
    if ((choices?.n ?? 0) > 0) {
      return;
    }
  }
  await importPack(
    port,
    JSON.parse(SRD_PACK_JSON),
    installed === undefined ? {} : { mode: 'replace' },
  );
}
