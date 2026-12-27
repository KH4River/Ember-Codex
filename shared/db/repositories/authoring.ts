import type {
  AuthoringOptions,
  OptionTable,
  PackEntrySummary,
  RowOption,
  SpellOption,
} from '../../models/Authoring';
import type { DatabasePort } from '../DatabasePort';

/** Every installed entry a player can open or copy. */
export async function listPackEntries(port: DatabasePort): Promise<PackEntrySummary[]> {
  return port.all<PackEntrySummary>(
    `SELECT e.kind, s.slug || '/' || e.slug AS ref, e.name, s.slug AS pack, e.class_name AS className,
            e.item_type AS itemType
       FROM (SELECT 'item' AS kind, i.source_id, i.slug, i.name, NULL AS class_name,
                    CASE WHEN w.item_id IS NOT NULL THEN 'weapon'
                         WHEN a.item_id IS NOT NULL THEN 'armour'
                         WHEN m.item_id IS NOT NULL THEN 'ammunition'
                         ELSE 'other' END AS item_type
               FROM item i
               LEFT JOIN weapon w ON w.item_id = i.id
               LEFT JOIN armour a ON a.item_id = i.id
               LEFT JOIN ammunition m ON m.item_id = i.id
             UNION ALL SELECT 'spell', source_id, slug, name, NULL, NULL FROM spell
             UNION ALL SELECT 'feat', source_id, slug, name, NULL, NULL FROM feat
             UNION ALL SELECT 'background', source_id, slug, name, NULL, NULL FROM background
             UNION ALL SELECT 'species', source_id, slug, name, NULL, NULL FROM species
             UNION ALL SELECT 'subclass', sc.source_id, sc.slug, sc.name, c.name, NULL
                         FROM subclass sc JOIN class c ON c.id = sc.class_id
             UNION ALL SELECT 'class', source_id, slug, name, NULL, NULL FROM class
             UNION ALL SELECT 'invocation', source_id, slug, name, NULL, NULL FROM invocation
             UNION ALL SELECT 'metamagic', source_id, slug, name, NULL, NULL FROM metamagic) e
       JOIN source s ON s.id = e.source_id
      ORDER BY e.name COLLATE NOCASE, s.slug, e.slug`,
  );
}

/** A row nobody owns is named by its bare key, and any other by its pack. */
const REF = `CASE WHEN o.slug IS NULL THEN t.slug ELSE o.slug || '/' || t.slug END`;

/** One query for each table. `detail` names the owner where names repeat, and
 *  the pack elsewhere. */
const ROW_QUERIES: Record<Exclude<OptionTable, 'spell'>, string> = {
  class: packRows('class'),
  subclass: `SELECT ${REF} AS ref, t.name, c.name AS detail
               FROM subclass t
               JOIN class c ON c.id = t.class_id
               LEFT JOIN source o ON o.id = t.source_id
              ORDER BY t.name COLLATE NOCASE, detail`,
  feature: `SELECT ${REF} AS ref, t.name,
                   coalesce(c.name, sc.name, sp.name, v.name, b.name) AS detail
              FROM feature t
              LEFT JOIN class c ON c.id = t.class_id
              LEFT JOIN subclass sc ON sc.id = t.subclass_id
              LEFT JOIN species sp ON sp.id = t.species_id
              LEFT JOIN species_variant v ON v.id = t.variant_id
              LEFT JOIN background b ON b.id = t.background_id
              LEFT JOIN source o ON o.id = t.source_id
             ORDER BY t.name COLLATE NOCASE, detail`,
  feat: packRows('feat'),
  item: packRows('item'),
  skill: packRows('skill'),
  tool: packRows('tool'),
  language: packRows('language'),
  condition: packRows('condition'),
  effect: packRows('effect'),
  resource: `SELECT ${REF} AS ref, t.name,
                    coalesce(c.name, fc.name, fs.name, ft.name, i.name, o.name) AS detail
               FROM resource t
               LEFT JOIN class c ON c.id = t.class_id
               LEFT JOIN feature f ON f.id = t.feature_id
               LEFT JOIN class fc ON fc.id = f.class_id
               LEFT JOIN subclass fs ON fs.id = f.subclass_id
               LEFT JOIN feat ft ON ft.id = t.feat_id
               LEFT JOIN invocation i ON i.id = t.invocation_id
               LEFT JOIN source o ON o.id = t.source_id
              ORDER BY t.name COLLATE NOCASE, detail`,
  invocation: packRows('invocation'),
  metamagic: packRows('metamagic'),
};

function packRows(table: OptionTable): string {
  return `SELECT ${REF} AS ref, t.name, o.name AS detail
            FROM "${table}" t LEFT JOIN source o ON o.id = t.source_id
           ORDER BY t.name COLLATE NOCASE, detail`;
}

export async function readAuthoringOptions(port: DatabasePort): Promise<AuthoringOptions> {
  return {
    abilities: await codes(port, 'SELECT code FROM ability ORDER BY id'),
    categories: await codes(port, 'SELECT code FROM weapon_category ORDER BY code'),
    damageTypes: await codes(port, 'SELECT slug AS code FROM damage_type ORDER BY slug'),
    masteries: await codes(port, 'SELECT code FROM mastery_property ORDER BY code'),
    properties: await codes(port, 'SELECT code FROM weapon_property ORDER BY code'),
    rollScopes: await codes(
      port,
      'SELECT code FROM roll_scope WHERE ability_id IS NULL ORDER BY code',
    ),
    grantKinds: await codes(port, 'SELECT code FROM class_grant_kind ORDER BY code'),
    ammunition: await port.all<RowOption>(
      `SELECT ${REF} AS ref, t.name, o.name AS detail
         FROM ammunition a
         JOIN item t ON t.id = a.item_id
         LEFT JOIN source o ON o.id = t.source_id
        ORDER BY t.name COLLATE NOCASE, detail`,
    ),
    rows: {
      class: await rows(port, 'class'),
      subclass: await rows(port, 'subclass'),
      feature: await rows(port, 'feature'),
      feat: await rows(port, 'feat'),
      item: await rows(port, 'item'),
      skill: await rows(port, 'skill'),
      tool: await rows(port, 'tool'),
      language: await rows(port, 'language'),
      condition: await rows(port, 'condition'),
      effect: await rows(port, 'effect'),
      resource: await rows(port, 'resource'),
      invocation: await rows(port, 'invocation'),
      metamagic: await rows(port, 'metamagic'),
      spell: await port.all<SpellOption>(
        `SELECT ${REF} AS ref, t.name, o.name AS detail, t.spell_level AS level, t.school
           FROM spell t LEFT JOIN source o ON o.id = t.source_id
          ORDER BY t.spell_level, t.name COLLATE NOCASE, detail`,
      ),
    },
  };
}

function rows(port: DatabasePort, table: Exclude<OptionTable, 'spell'>): Promise<RowOption[]> {
  return port.all<RowOption>(ROW_QUERIES[table]);
}

async function codes<T extends string>(port: DatabasePort, sql: string): Promise<T[]> {
  return (await port.all<{ code: T }>(sql)).map((row) => row.code);
}
