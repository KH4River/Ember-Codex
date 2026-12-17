import type { PackSource } from '../../models/ContentPack';
import type { PackSummary } from '../../models/PackSummary';
import type { DatabasePort } from '../DatabasePort';

export interface PackSourceRow {
  id: number;
  slug: string;
}

export async function listPacks(port: DatabasePort): Promise<PackSummary[]> {
  return port.all<PackSummary>(
    `SELECT s.slug, s.name, s.version, s.locale, s.imported_at AS importedAt,
            p.slug AS supersededBy, s.license, s.attribution
       FROM source s LEFT JOIN source p ON p.id = s.superseded_by
      ORDER BY s.slug`,
  );
}

export async function getPack(
  port: DatabasePort,
  slug: string,
): Promise<PackSummary | undefined> {
  return port.get<PackSummary>(
    `SELECT s.slug, s.name, s.version, s.locale, s.imported_at AS importedAt,
            p.slug AS supersededBy, s.license, s.attribution
       FROM source s LEFT JOIN source p ON p.id = s.superseded_by
      WHERE s.slug = ?`,
    [slug],
  );
}

export async function findPackSource(
  port: DatabasePort,
  slug: string,
): Promise<PackSourceRow | undefined> {
  return port.get<PackSourceRow>('SELECT id, slug FROM source WHERE slug = ?', [slug]);
}

/** The edition the installed rows are, read back after a seed or a switch. */
export async function readSourceLocale(
  port: DatabasePort,
  slug: string,
): Promise<string | undefined> {
  const row = await port.get<{ locale: string }>(
    'SELECT locale FROM source WHERE slug = ?',
    [slug],
  );
  return row?.locale;
}

export async function setSourceLocale(
  port: DatabasePort,
  slug: string,
  locale: string,
): Promise<void> {
  await port.run('UPDATE source SET locale = ? WHERE slug = ?', [locale, slug]);
}

/** Replacing a pack touches its row in place, so characters keep pointing at
 *  the same content ids. A new key inserts. */
export async function upsertPackSource(
  port: DatabasePort,
  source: PackSource,
  existing: PackSourceRow | undefined,
  slug: string,
): Promise<number> {
  if (existing && existing.slug === slug) {
    await port.run(
      `UPDATE source
          SET name = ?, version = ?, locale = ?, license = ?, attribution = ?,
              imported_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now'),
              superseded_by = NULL
        WHERE id = ?`,
      [
        source.name,
        source.version,
        source.locale ?? 'en',
        source.license,
        source.attribution,
        existing.id,
      ],
    );
    return existing.id;
  }

  await port.run(
    'INSERT INTO source (slug, name, version, locale, license, attribution) VALUES (?, ?, ?, ?, ?, ?)',
    [
      slug,
      source.name,
      source.version,
      source.locale ?? 'en',
      source.license,
      source.attribution,
    ],
  );
  return (await findPackSource(port, slug))!.id;
}

/** The keep-both pointer. The old pack stays installed and keeps its content. */
export async function markSuperseded(
  port: DatabasePort,
  oldId: number,
  newId: number,
): Promise<void> {
  await port.run('UPDATE source SET superseded_by = ? WHERE id = ?', [newId, oldId]);
}

export async function deletePackSource(port: DatabasePort, id: number): Promise<void> {
  await port.run('DELETE FROM source WHERE id = ?', [id]);
}
