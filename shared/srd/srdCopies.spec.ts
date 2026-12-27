import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import { listPackEntries } from '../db/repositories/authoring';
import { CONTENT_KINDS, type ContentEntry } from '../models/Authoring';
import type { PackFile } from '../models/ContentPack';
import { exportPack } from '../packs/exportPack';
import { importPack } from '../packs/importPack';
import { loadPackEntry } from '../packs/ownPacks';
import { emptyFile, putEntry } from '../packs/packEntries';
import { NodeSqlitePort } from '../testing/node-sqlite.port';
import { ensureSrdContent } from './ensureSrdContent';

const SRD = 'srd-5.2.1';
const COPIES = 'copies';

/** Every key of `copy` replaced by the one `original` has in its place. */
function withOriginalKeys(copy: ContentEntry, original: ContentEntry): unknown {
  let text = JSON.stringify(copy);
  const visit = (made: unknown, from: unknown): void => {
    if (typeof made !== 'object' || made === null) return;
    const { key } = made as { key?: string };
    if (key !== undefined) {
      text = text.replaceAll(`"${key}"`, JSON.stringify((from as { key: string }).key));
    }
    for (const [name, child] of Object.entries(made)) {
      visit(child, (from as Record<string, unknown>)[name]);
    }
  };
  visit(copy, original);
  return JSON.parse(text);
}

describe('copying the SRD into an own pack', () => {
  let port: NodeSqlitePort;

  beforeAll(async () => {
    port = new NodeSqlitePort();
    await port.open();
    await runMigrations(port, MIGRATIONS);
    await ensureSrdContent(port);
  }, 60_000);

  afterAll(() => port.close());

  it.each(CONTENT_KINDS)(
    'writes a copy of every %s that reads back the same',
    async (kind) => {
      const entries = (await listPackEntries(port)).filter(
        (each) => each.kind === kind && each.pack === SRD,
      );
      expect(entries.length).toBeGreaterThan(0);

      const copies: { key: string; original: ContentEntry }[] = [];
      let file: PackFile = emptyFile({
        key: `${COPIES}-${kind}`,
        name: 'Copies',
        version: '1',
        license: null,
        attribution: null,
      });
      for (const { ref } of entries) {
        const original = (await loadPackEntry(port, kind, ref, false))!;
        const copy = (await loadPackEntry(port, kind, ref, true))!;
        copies.push({ key: copy.key, original });
        file = putEntry(file, kind, copy);
      }
      await importPack(port, file);

      for (const { key, original } of copies) {
        const saved = (await loadPackEntry(port, kind, `${COPIES}-${kind}/${key}`, false))!;
        expect(withOriginalKeys(saved, original)).toEqual(original);
      }
    },
    120_000,
  );

  it('leaves what other packs add out of the SRD file', async () => {
    const file = await exportPack(port, SRD);

    expect(file).not.toContain(COPIES);
  });
});
