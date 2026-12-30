// Validates 001_initial.sql against a real SQLite engine (node:sqlite).
// Run: node tools/verify-migration.mjs
import { DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { readMigrationSources, contentDigest, sourceDigest } from './lib/migration-source.mjs';

const sources = readMigrationSources();
const db = new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys = ON');

// ---- Reporting ----
let failures = 0;
const ok = (m) => console.log('OK  ' + m);
const fail = (m) => {
  failures++;
  console.log('FAIL ' + m);
};

// ---- Running SQL ----
// Nearly every line of this file builds a fixture. Only the three assertion
// forms below say anything about the schema, so grep for expect, accepts and
// expectFail to read what the schema guarantees, and for ins to read setup.
const ins = (sql, ...p) => db.prepare(sql).run(...p);
const q = (sql, ...p) => db.prepare(sql).get(...p);

/** Row count, optionally filtered. */
const count = (table, where = '', ...p) =>
  db.prepare(`SELECT COUNT(*) AS n FROM ${table}${where ? ` WHERE ${where}` : ''}`).get(...p).n;

/** The id of a content row by slug: the lookup the pack importer makes. */
const idOf = (table, slug) => q(`SELECT id FROM ${table} WHERE slug = ?`, slug).id;

const columnsOf = (table) => db.prepare(`PRAGMA table_info('${table}')`).all().map((c) => c.name);

// ---- Asserting ----
/** A stored value is what it should be. Reports both sides on failure. */
const expect = (label, actual, wanted) =>
  JSON.stringify(actual) === JSON.stringify(wanted)
    ? ok(label)
    : fail(`${label} -- got ${JSON.stringify(actual)}, wanted ${JSON.stringify(wanted)}`);

const accepts = (label, fn) => {
  try {
    fn();
    ok(label);
  } catch (e) {
    fail(`${label} -- ${e.message}`);
  }
};

const expectFail = (label, fn) => {
  try {
    fn();
    fail(`${label} -- it was accepted`);
  } catch {
    ok(label);
  }
};

try {
  for (const migration of sources) {
    db.exec(migration.sql);
  }
  ok(`schema applied cleanly (${sources.length} migration files)`);
} catch (e) {
  fail('schema: ' + e.message);
  process.exit(1);
}

expect('user_version is the number of migration files', q('PRAGMA user_version').user_version, sources.length);

const tables = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
  .all();
ok(`${tables.length} tables created`);

// ---- Generated migrations must stay in sync with the .sql source of truth ----
// The app cannot import .sql directly (the Angular builder's `.sql` loader
// disables Node builtin resolution in the spec build), so
// shared/db/migrations.generated.ts is generated from shared/db/migrations/*.sql.
// If someone edits a migration without regenerating, the app would run stale SQL
// while this harness runs the fresh file -- exactly the drift this repo forbids.
const generated = readFileSync(new URL('../shared/db/migrations.generated.ts', import.meta.url), 'utf8');
const hashLine = /^\/\/ source-hash: ([0-9a-f]{64})$/m.exec(generated);
if (!hashLine) {
  fail('migrations.generated.ts has no source-hash header');
} else if (hashLine[1] !== sourceDigest(sources)) {
  fail('migrations.generated.ts is stale; run `node tools/generate-migrations.mjs`');
} else {
  ok('migrations.generated.ts matches shared/db/migrations/*.sql');
}

// ---- The generated diagram must describe the schema that exists ----
// docs/schema/schema.dbml is generated and .gitignored, so generate it when
// missing rather than failing with ENOENT. A stale diagram is worse than none:
// it is what a reader trusts about the delete policy. The checks below also
// verify that each Ref operator matches the schema's key and nullability.
const diagramUrl = new URL('../docs/schema/schema.dbml', import.meta.url);
if (!existsSync(diagramUrl)) {
  execFileSync(process.execPath, [fileURLToPath(new URL('./generate-schema-diagram.mjs', import.meta.url))], {
    stdio: 'ignore',
  });
}
const diagram = readFileSync(diagramUrl, 'utf8');
const diagramHash = /^\/\/ source-hash: ([0-9a-f]{64})$/m.exec(diagram);
if (!diagramHash) {
  fail('schema.dbml has no source-hash header');
} else if (diagramHash[1] !== sourceDigest(sources)) {
  fail('schema.dbml is stale; run `node tools/generate-schema-diagram.mjs`');
} else {
  ok('schema.dbml matches shared/db/migrations/*.sql');
}

// The runtime runner treats user_version as the applied COUNT, so each file's
// trailing PRAGMA user_version must equal its ordinal (001 -> 1). If that ever
// breaks, the runner would skip or replay migrations.
for (const [i, { name, sql }] of sources.entries()) {
  const m = /PRAGMA\s+user_version\s*=\s*(\d+)\s*;?\s*$/.exec(sql.trim());
  if (!m) fail(`${name} does not end with PRAGMA user_version = N`);
  else if (Number(m[1]) !== i + 1) fail(`${name} sets user_version ${m[1]}, expected ${i + 1}`);
  else ok(`${name} sets user_version ${i + 1} (matches its ordinal)`);
}

// ---- A shipped migration is never edited ----
// user_version is the only thing an installed database reports, so editing a
// file it has already run leaves that database behind forever. The lock records
// what each file looked like when it shipped; adding a file means adding its
// digest, which puts the change in the diff on purpose.
const lock = JSON.parse(readFileSync(new URL('./migration-lock.json', import.meta.url), 'utf8'));
const sourceNames = sources.map(({ name }) => name);
const missing = Object.keys(lock).filter((name) => !sourceNames.includes(name));
const unlocked = sourceNames.filter((name) => !(name in lock));
if (missing.length > 0) {
  fail(`migration-lock.json names files that do not exist: ${missing.join(', ')}`);
} else if (unlocked.length > 0) {
  fail(`new migration not in migration-lock.json: ${unlocked.join(', ')}; run \`node tools/lock-migration.mjs\``);
} else {
  const edited = sources.filter(({ name, sql }) => lock[name] !== contentDigest(sql));
  if (edited.length > 0) {
    fail(`${edited.map(({ name }) => name).join(', ')} changed after it shipped; add a numbered migration instead of editing it`);
  } else {
    ok('migration files match migration-lock.json');
  }
}

// ---- Migrations must survive the one-at-a-time statement split ----
// On Android the plugin splits the script on a literal ";\n" and strips line
// comments from each chunk. A comment line ending in ";" can leave an empty
// chunk that execSQL cannot prepare, so the app fails to open its database
// while every other gate passes.
let commentSemicolons = 0;
for (const { name, sql } of sources) {
  sql.split('\n').forEach((line, i) => {
    if (/^\s*--.*;\s*$/.test(line)) {
      commentSemicolons++;
      fail(`${name}:${i + 1} comment line ends with ";" — the phone's driver splits on ";\\n" and builds an empty statement from the comment block`);
    }
  });
}
if (commentSemicolons === 0) {
  expect('no comment line ends with ";" (statement split stays intact)', commentSemicolons, 0);
}

// Every FK must resolve to a real table and column. SQLite resolves FKs
// lazily at DML time, so a typo'd target would not surface on CREATE.
// PRAGMA foreign_key_list takes no argument, so it must be walked per table.
const cols = new Map(tables.map((t) => [t.name, new Set(columnsOf(t.name))]));
let bad = 0;
let fkCount = 0;
// foreign_key_list is one row per column, so a composite key arrives as several
// rows sharing an `id`. The diagram draws one relationship per constraint, so it
// is counted separately -- the column total and the relationship total each
// appear in the output below.
const fkConstraints = new Set();
for (const t of tables) {
  for (const fk of db.prepare(`PRAGMA foreign_key_list('${t.name}')`).all()) {
    fkCount++;
    fkConstraints.add(`${t.name}#${fk.id}`);
    if (!cols.has(fk.table)) {
      fail(`FK target table missing: ${fk.table} (from ${t})`);
      bad++;
    } else if (!cols.get(fk.table).has(fk.to)) {
      fail(`FK target column missing: ${fk.table}.${fk.to} (from ${t})`);
      bad++;
    }
  }
}
expect(`all ${fkCount} foreign keys resolve to a real table and column`, bad, 0);

// ---- The import order must match the FK graph ----
// The pack importer inserts parents before children. That order is written
// down in shared/packs/importPack.ts, so it is checked here against the
// graph rather than trusted. A table that gains a reference to one the
// importer has not reached yet fails at resolve time, and a bare
// "FOREIGN KEY constraint failed" names nothing worth reading.
const IMPORT_STEP = {
  source: 0,
  skill: 1, tool: 1, language: 1, condition: 1,
  species: 2, species_variant: 3, background: 4, class: 5, subclass: 6,
  feat: 7, invocation: 7, duration: 7, feature: 8, spell: 9, resource: 9, metamagic: 9, effect: 10, item: 11,
  starting_equipment_option: 12, ability_action: 12, premade: 13,
  // Written in the satellite pass, after every content row it joins.
  class_spell: 14,
};
// Every pack-owned table needs a step. A new content table with no step
// would be silently skipped by the importer, and nothing else would say so.
const unstepped = [...cols.keys()].filter((t) => cols.get(t).has('source_id') && IMPORT_STEP[t] === undefined);
if (unstepped.length === 0) ok('every pack-owned table has a step in the import order');
else fail(`no import step for: ${unstepped.join(', ')}`);

let backwards = 0;
for (const [t, step] of Object.entries(IMPORT_STEP)) {
  for (const fk of db.prepare(`PRAGMA foreign_key_list('${t}')`).all()) {
    const target = IMPORT_STEP[fk.table];
    if (target !== undefined && target > step) {
      fail(`import order is backwards: ${t} (step ${step}) references ${fk.table} (step ${target})`);
      backwards++;
    }
  }
}
if (backwards === 0) expect('no pack table references one the importer reaches later', backwards, 0);

// The digest proves the file came from the schema, not that the generator wrote
// all of it. Count what the schema says must be there against what the file has.
// CHECK bodies are counted by an independent scan, so the two implementations
// have to agree.
let checksInDdl = 0;
for (const { sql: ddlText } of db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND sql IS NOT NULL").all()) {
  for (const m of ddlText.matchAll(/check\s*\(/gi)) {
    let depth = 0;
    let j = m.index + m[0].length - 1;
    for (; j < ddlText.length; j++) {
      const c = ddlText[j];
      if (c === "'") {
        while (++j < ddlText.length && ddlText[j] !== "'") if (ddlText[j] === "'" && ddlText[j + 1] === "'") j++;
        continue;
      }
      if (c === '(') depth++;
      else if (c === ')' && --depth === 0) break;
    }
    if (ddlText.slice(m.index + m[0].length, j).trim()) checksInDdl++;
  }
}

const dbmlTables = [...diagram.matchAll(/^Table (\w+) \{$/gm)].map((m) => m[1]);
for (const [what, got, want] of [
  ['tables', dbmlTables.length, tables.length],
  ['foreign keys', (diagram.match(/^Ref: /gm) ?? []).length, fkConstraints.size],
  ['checks', (diagram.match(/^ {4}`/gm) ?? []).length, checksInDdl],
]) {
  if (got === want) ok(`schema.dbml has all ${want} ${what}`);
  else fail(`schema.dbml has ${got} ${what}, expected ${want}`);
}
// Counts can still add up with a name wrong in two places, so check uniqueness.
const repeated = dbmlTables.filter((t, i) => dbmlTables.indexOf(t) !== i);
if (repeated.length === 0) ok('schema.dbml names every table exactly once');
else fail(`schema.dbml repeats: ${[...new Set(repeated)].join(', ')}`);

// ---- Every Ref: operator must agree with the schema's own facts ----
// dbdiagram warns when an operator contradicts the columns: '-' needs a unique
// key, a non-'?' operator needs non-null columns. This re-derives the operator
// independently rather than importing the generator's helper.
const refOps = new Map([
  ['-', { key: true, notNull: true }],
  ['-?', { key: true, notNull: false }],
  ['>', { key: false, notNull: true }],
  ['>?', { key: false, notNull: false }],
]);
let checkedRefs = 0;
let badRefOps = 0;
// The loop below must parse every line counting as a Ref, not just most of
// them: an unparsed line fails nothing and would sit inside the ok count.
const refLineCount = (diagram.match(/^Ref: /gm) ?? []).length;
for (const [, child, fromRaw, op] of diagram.matchAll(/^Ref: (\w+)\.(\([\w, ()]+\)|\w+) (\S+) /gm)) {
  checkedRefs++;
  const want = refOps.get(op);
  if (!want) {
    fail(`schema.dbml ref ${child}.${fromRaw} has unknown operator '${op}'`);
    badRefOps++;
    continue;
  }
  const childCols = fromRaw.replace(/^\(|\)$/g, '').split(',').map((s) => s.trim());
  const info = db.prepare(`PRAGMA table_info('${child}')`).all();
  const pkCols = info.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => c.name);
  const uniqueSets = [pkCols.join(',')];
  for (const idx of db.prepare(`PRAGMA index_list('${child}')`).all()) {
    if (!idx.unique) continue;
    // A partial index constrains only its matching rows, so it makes nothing
    // a key of the whole table.
    const indexSql = db.prepare(`SELECT sql FROM sqlite_master WHERE type='index' AND name=?`).get(idx.name)?.sql ?? '';
    if (/\bwhere\b/i.test(indexSql)) continue;
    uniqueSets.push(
      db.prepare(`PRAGMA index_info('${idx.name}')`).all().sort((a, b) => a.seqno - b.seqno).map((c) => c.name).join(','),
    );
  }
  const isKey = uniqueSets.includes(childCols.join(','));
  // The rowid-alias rule again, written out: a single-column INTEGER PRIMARY
  // KEY reports notnull 0 whatever the declaration says.
  const allNotNull = childCols.every((name) => {
    const c = info.find((x) => x.name === name);
    return c.notnull || (c.pk > 0 && pkCols.length === 1);
  });
  if (isKey !== want.key || allNotNull !== want.notNull) {
    fail(`schema.dbml ref ${child}.${fromRaw} uses '${op}' but the schema says key=${isKey} notNull=${allNotNull}`);
    badRefOps++;
  }
}
if (checkedRefs === refLineCount && checkedRefs > 0 && badRefOps === 0) {
  ok(`all ${checkedRefs} Ref: operators agree with the schema's cardinality and nullability`);
}

// ---- Behavioural checks against real 2024 rules ----

// ---- Source licence provenance ----
// Claiming CC-BY without the credit it demands is the one bad state, and the
// CHECK is the only thing standing between a pack and that state. These rows
// are deleted before the fixture is read so the behavioural section starts
// from the pack it inserts.

expectFail('a licence claim without attribution is rejected', () =>
  ins(`INSERT INTO source (slug, name, version, license)
       VALUES ('no-credit', 'No Credit', '1.0', 'CC-BY-4.0')`));

// An empty string is not NULL, so it would satisfy a bare IS NOT NULL test
// while crediting nobody.
expectFail('a licence claim with empty attribution is rejected', () =>
  ins(`INSERT INTO source (slug, name, version, license, attribution)
       VALUES ('blank-credit', 'Blank Credit', '1.0', 'CC-BY-4.0', '')`));

accepts('original content needs no licence or attribution', () =>
  ins(`INSERT INTO source (slug, name, version) VALUES ('homebrew', 'Homebrew', '1.0')`));

accepts('attribution without a licence is accepted', () =>
  ins(`INSERT INTO source (slug, name, version, attribution)
       VALUES ('credited', 'Credited', '1.0', 'written by me')`));

ins(`DELETE FROM source WHERE slug IN ('homebrew', 'credited')`);

ins(
  `INSERT INTO source (slug, name, version, license, attribution)
   VALUES ('srd-5.2.1', 'SRD', '5.2.1', 'CC-BY-4.0',
           'D&D System Reference Document 5.2.1, (c) Wizards of the Coast, CC-BY-4.0')`,
);
const src = q(`SELECT id FROM source WHERE slug = 'srd-5.2.1'`).id;

// The fixture must survive the round trip, since the rest of the harness
// assumes the pack it belongs to carries its credit.
const srd = q('SELECT license, attribution FROM source WHERE id = ?', src);
expect('SRD pack stores licence and attribution, and reads back',
  `${srd.license} / ${srd.attribution.length > 0 ? 'credited' : 'no credit'}`,
  'CC-BY-4.0 / credited');

ins(`INSERT INTO species (source_id, slug, name, size, speed) VALUES (?, 'elf', 'Elf', 'medium', 30)`, src);
const elf = idOf('species', 'elf');
ins(`INSERT INTO background (source_id, slug, name) VALUES (?, 'wayfarer', 'Wayfarer')`, src);
const bg = idOf('background', 'wayfarer');
const uuid = 'x'.repeat(8) + '-1111-1111-1111-' + 'x'.repeat(12);
accepts('hp_current 0 accepted (a dying character)', () =>
  ins(
    `INSERT INTO player_character (uuid, name, species_id, background_id, hp_max, hp_current)
     VALUES (?, 'Test', ?, ?, 20, 0)`,
    uuid, elf, bg,
  ));
const pc = q('SELECT id FROM player_character').id;

expectFail('negative hp_current rejected', () =>
  ins('UPDATE player_character SET hp_current = -1 WHERE id = ?', pc));

expectFail('hp_current above hp_max rejected', () =>
  ins('UPDATE player_character SET hp_current = 999 WHERE id = ?', pc));

// ---- The image the creator collects ----
// 002 adds the two columns; without them a save would silently drop the
// creator's avatar instead of storing the URL it was given.
expect('a character can store the image the creator collects',
  columnsOf('player_character').filter((name) => name === 'image_src' || name === 'image_alt_text'),
  ['image_src', 'image_alt_text']);

ins(`UPDATE player_character SET image_src = ?, image_alt_text = ? WHERE id = ?`,
  'https://placehold.co/100x100', 'Thia', pc);
expect('the image URL and alt text round-trip',
  q('SELECT image_src, image_alt_text FROM player_character WHERE id = ?', pc),
  { image_src: 'https://placehold.co/100x100', image_alt_text: 'Thia' });

// ---- Manual AC and speed overrides ----
// 019 adds the two columns. Without them a homebrew formula the derivation
// cannot express has nowhere to live, and the sheet would lie.
expect('a character can store manual AC and speed overrides',
  columnsOf('character_rule_preference').filter(
    (name) => name === 'armour_class_override' || name === 'speed_override',
  ),
  ['armour_class_override', 'speed_override']);

ins(`INSERT INTO character_rule_preference
       (character_id, hp_type, hp_roll_l1, ignore_coin_weight,
        obey_multiclass_requirements, ability_method, strict_rules,
        allow_custom_equipment, armour_class_override, speed_override)
     VALUES (?, 'fixed', NULL, 0, 0, 'manual', 0, 0, 21, 25)`, pc);
expect('the manual overrides round-trip',
  q('SELECT armour_class_override, speed_override FROM character_rule_preference WHERE character_id = ?', pc),
  { armour_class_override: 21, speed_override: 25 });
expectFail('a negative AC override is rejected', () =>
  ins('UPDATE character_rule_preference SET armour_class_override = -1 WHERE character_id = ?', pc));

// ---- Advantage habits ----
// 062 keeps a character's own habit per kind of d20 roll.
ins(`INSERT INTO character_roll_preference (character_id, roll_kind, preference)
     VALUES (?, 'weapon_attack', 'always')`, pc);
expect('an advantage habit round-trips',
  q('SELECT preference FROM character_roll_preference WHERE character_id = ?', pc).preference,
  'always');
expectFail('an unknown habit is rejected', () =>
  ins(`INSERT INTO character_roll_preference (character_id, roll_kind, preference)
       VALUES (?, 'save', 'sometimes')`, pc));
expectFail('an unknown kind of roll is rejected', () =>
  ins(`INSERT INTO character_roll_preference (character_id, roll_kind, preference)
       VALUES (?, 'damage', 'ask')`, pc));

// ---- Spell speeds and a minimum AC ----
// 063 adds a multiplier and a fixed number to a speed row; 064 adds the
// minimum armour class.
expect('a speed row can be multiplied or fixed',
  columnsOf('effect_speed').filter((name) => name === 'multiplier' || name === 'fixed_speed'),
  ['multiplier', 'fixed_speed']);
ins(`INSERT INTO effect (source_id, slug, name) VALUES (?, 'barkskin-probe', 'Barkskin')`, src);
const barkskin = idOf('effect', 'barkskin-probe');
accepts('a minimum armour class is accepted', () =>
  ins(`INSERT INTO effect_armour_class (effect_id, kind, base_ac) VALUES (?, 'minimum', 17)`, barkskin));
expectFail('a multiplier below one is rejected', () =>
  ins(`INSERT INTO effect_speed (effect_id, kind, speed_delta, multiplier)
       VALUES (?, 'walk', 0, 0)`, barkskin));
ins('DELETE FROM effect WHERE id = ?', barkskin);

// ---- Spell damage rolled on its own ----
// 065 marks damage that is not part of the cast, at the base slot and above.
for (const table of ['spell_damage', 'spell_scaling']) {
  expect(`${table} marks damage rolled on its own`,
    columnsOf(table).filter((name) => name === 'separate'), ['separate']);
}

// 066 names the save of damage whose save is not the spell's own.
expect('spell damage can name its own save',
  columnsOf('spell_damage').filter((name) => name === 'save_ability_id'), ['save_ability_id']);

// 068 keeps the order the classes were taken: the first one is the starting class.
expect('a class row records its place',
  columnsOf('character_class').filter((name) => name === 'position'), ['position']);

// 069 stores the part of a class's proficiencies an added class grants.
expect('a multiclass skill pool hangs off its traits row',
  db.prepare('PRAGMA foreign_key_list(class_multiclass_skill_choice)').all()
    .map((row) => row.table).sort(), ['class_multiclass_traits', 'skill']);

// ---- Generalised grant model ----
ins(`INSERT INTO class (source_id, slug, name, hit_die, casting_progression) VALUES (?, 'fighter', 'Fighter', 10, 'none')`, src);
const fighter = idOf('class', 'fighter');
ins(`INSERT INTO character_class (character_id, class_id, level) VALUES (?, ?, 5)`, pc, fighter);

// 070 lets a subclass feature replace a class feature and a subclass name the
// level it is usually taken from.
expect('a feature names the feature it replaces',
  columnsOf('feature').filter((name) => name === 'replaces_feature_id'), ['replaces_feature_id']);
expect('replaces_feature_id points at feature',
  db.prepare('PRAGMA foreign_key_list(feature)').all()
    .filter((row) => row.from === 'replaces_feature_id').map((row) => row.table), ['feature']);
ins(`INSERT INTO subclass (source_id, slug, class_id, name, unlock_level) VALUES (?, 'replacer', ?, 'Replacer', 1)`, src, fighter);
const replacer = idOf('subclass', 'replacer');
expect('a subclass has no recommended level until one is set',
  q('SELECT recommended_level AS level FROM subclass WHERE id = ?', replacer).level, null);
accepts('a subclass takes a recommended level of 3',
  () => ins('UPDATE subclass SET recommended_level = 3 WHERE id = ?', replacer));
expectFail('a recommended level of 0 is refused',
  () => ins('UPDATE subclass SET recommended_level = 0 WHERE id = ?', replacer));
expectFail('a recommended level of 21 is refused',
  () => ins('UPDATE subclass SET recommended_level = 21 WHERE id = ?', replacer));
ins(`INSERT INTO feature (source_id, slug, name, description, level, class_id)
     VALUES (?, 'replaced-base', 'Base', 'x', 1, ?)`, src, fighter);
ins(`INSERT INTO feature (source_id, slug, name, description, level, subclass_id, replaces_feature_id)
     VALUES (?, 'replacing-sub', 'Sub', 'x', 1, ?, ?)`, src, replacer, idOf('feature', 'replaced-base'));
db.prepare('DELETE FROM feature WHERE slug = ?').run('replaced-base');
expect('removing the replaced feature leaves the replacing one with no target',
  q(`SELECT replaces_feature_id AS id FROM feature WHERE slug = 'replacing-sub'`).id, null);

// 071 lets a subclass feature name the class feature it widens.
expect('a feature names the feature it expands',
  columnsOf('feature').filter((name) => name === 'expands_feature_id'), ['expands_feature_id']);
expect('expands_feature_id points at feature',
  db.prepare('PRAGMA foreign_key_list(feature)').all()
    .filter((row) => row.from === 'expands_feature_id').map((row) => row.table), ['feature']);
ins(`INSERT INTO feature (source_id, slug, name, description, level, class_id)
     VALUES (?, 'widened-base', 'Base', 'x', 1, ?)`, src, fighter);
ins(`INSERT INTO feature (source_id, slug, name, description, level, subclass_id, expands_feature_id)
     VALUES (?, 'widening-sub', 'Sub', 'x', 1, ?, ?)`, src, replacer, idOf('feature', 'widened-base'));
db.prepare('DELETE FROM feature WHERE slug = ?').run('widened-base');
expect('removing the widened feature leaves the widening one with no target',
  q(`SELECT expands_feature_id AS id FROM feature WHERE slug = 'widening-sub'`).id, null);

// 072 lets a spell choice name the class whose list it draws from.
expect('a feature choice and a feat choice name a spell class',
  [columnsOf('feature_choice'), columnsOf('feat_choice')].map((names) => names.includes('spell_class_id')),
  [true, true]);
expect('spell_class_id points at class',
  db.prepare('PRAGMA foreign_key_list(feat_choice)').all()
    .filter((row) => row.from === 'spell_class_id').map((row) => row.table), ['class']);

// 073 lets a recovery start at an owner level; every existing row is level 1.
ins(`INSERT INTO resource (source_id, slug, name) VALUES (?, 'inspiration-pool', 'Inspiration Pool')`, src);
const inspiration = idOf('resource', 'inspiration-pool');
ins(`INSERT INTO resource_recovery (resource_id, event) VALUES (?, 'long_rest')`, inspiration);
expect('a recovery applies from level 1 unless it says otherwise',
  q(`SELECT from_level FROM resource_recovery WHERE resource_id = ?`, inspiration).from_level, 1);
ins(`INSERT INTO resource_recovery (resource_id, event, from_level) VALUES (?, 'short_rest', 5)`, inspiration);
expect('a recovery can start at level 5',
  q(`SELECT from_level FROM resource_recovery WHERE resource_id = ? AND event = 'short_rest'`, inspiration).from_level, 5);
expectFail('a recovery level above 20 is refused', () =>
  ins(`INSERT INTO resource_recovery (resource_id, event, from_level) VALUES (?, 'turn_start', 21)`, inspiration));

ins(`INSERT INTO species (source_id, slug, name, size, speed) VALUES (?, 'human', 'Human', 'medium', 30)`, src);
const human = idOf('species', 'human');
ins(`INSERT INTO species_variant (source_id, slug, species_id, variant_kind, name)
     VALUES (?, 'premade-elf', ?, 'lineage', 'Premade Elf')`, src, elf);
const premadeVariant = idOf('species_variant', 'premade-elf');
ins(`INSERT INTO premade (source_id, slug, name, class_id, species_id, variant_id, background_id)
     VALUES (?, 'roadwarden', 'Roadwarden', ?, ?, ?, ?)`, src, fighter, elf, premadeVariant, bg);
expect('a premade stores its level-1 recipe',
  q('SELECT name FROM premade WHERE slug = ?', 'roadwarden').name, 'Roadwarden');
expectFail('a premade variant must belong to its species', () =>
  ins(`INSERT INTO premade (source_id, slug, name, class_id, species_id, variant_id, background_id)
       VALUES (?, 'wrong-elf', 'Wrong Elf', ?, ?, ?, ?)`, src, fighter, human, premadeVariant, bg));
ins(`INSERT INTO class_grant_slot (class_id, class_level, grant_kind, opens) VALUES (?, 4, 'asi_or_feat', 1)`, fighter);
ins(`INSERT INTO class_grant_slot (class_id, class_level, grant_kind, opens) VALUES (?, 6, 'asi_or_feat', 1)`, fighter);
ins(`INSERT INTO class_grant_slot (class_id, class_level, grant_kind, opens) VALUES (?, 1, 'fighting_style', 1)`, fighter);
ins(`INSERT INTO class_grant_slot (class_id, class_level, grant_kind, opens) VALUES (?, 1, 'weapon_mastery', 3)`, fighter);

// ---- Prepared spells: one total per class level ----
// The 2024 tables publish a single prepared count for each class level. 020
// dropped the 2014 per-spell-level column, so one row per level is the whole
// shape and a second row for the same level cannot exist.
expect('class_prepared_count stores one total per level',
  columnsOf('class_prepared_count'), ['class_id', 'class_level', 'max_prepared']);
expect('subclass_prepared_count stores one total per level',
  columnsOf('subclass_prepared_count'), ['subclass_id', 'class_level', 'max_prepared']);
ins(`INSERT INTO class_prepared_count (class_id, class_level, max_prepared) VALUES (?, 1, 4)`, fighter);
expect('the prepared total reads back as written',
  q('SELECT max_prepared FROM class_prepared_count WHERE class_id = ? AND class_level = 1', fighter).max_prepared, 4);
expectFail('a second prepared row for the same class level is rejected', () =>
  ins(`INSERT INTO class_prepared_count (class_id, class_level, max_prepared) VALUES (?, 1, 5)`, fighter));
expectFail('a negative prepared total is rejected', () =>
  ins(`INSERT INTO class_prepared_count (class_id, class_level, max_prepared) VALUES (?, 2, -1)`, fighter));

// ---- Resources: the printed uses table, and a floor ----
// 021. Uses that change at breakpoints are data, not a term sum, and a
// resource can carry a floor ("Charisma modifier, minimum of once").
expect('resource_max_by_level stores one total per class level',
  columnsOf('resource_max_by_level'), ['resource_id', 'class_level', 'max_uses']);
ins(`INSERT INTO resource (source_id, slug, name, class_id, display_order)
     VALUES (?, 'ki', 'Ki', ?, 0)`, src, fighter);
const ki = idOf('resource', 'ki');
ins('INSERT INTO resource_max_by_level (resource_id, class_level, max_uses) VALUES (?, 1, 2), (?, 5, 3)', ki, ki);
expect('the uses table reads back in level order',
  db.prepare('SELECT class_level, max_uses FROM resource_max_by_level WHERE resource_id = ? ORDER BY class_level').all(ki),
  [{ class_level: 1, max_uses: 2 }, { class_level: 5, max_uses: 3 }]);
expectFail('a second uses row for one level is rejected', () =>
  ins('INSERT INTO resource_max_by_level (resource_id, class_level, max_uses) VALUES (?, 1, 9)', ki));
expectFail('a negative uses total is rejected', () =>
  ins('INSERT INTO resource_max_by_level (resource_id, class_level, max_uses) VALUES (?, 6, -1)', ki));
ins('UPDATE resource SET max_minimum = 1 WHERE id = ?', ki);
expect('a resource floor reads back as written',
  q('SELECT max_minimum FROM resource WHERE id = ?', ki).max_minimum, 1);
expectFail('a negative resource floor is rejected', () =>
  ins('UPDATE resource SET max_minimum = -1 WHERE id = ?', ki));

// ---- Attacks: the class table, not an app constant ----
// 022. Extra Attack is printed per class level, so a homebrew class can grant
// it without a code change. The CHECK stops a row that grants zero attacks,
// which would read as "Attacking does nothing".
expect('class_attack_count stores one attacks row per class level',
  columnsOf('class_attack_count'), ['class_id', 'class_level', 'attacks']);
ins(`INSERT INTO class_attack_count (class_id, class_level, attacks) VALUES (?, 1, 1), (?, 5, 2)`,
  fighter, fighter);
expect('the attack table reads back in level order',
  db.prepare('SELECT class_level, attacks FROM class_attack_count WHERE class_id = ? ORDER BY class_level').all(fighter),
  [{ class_level: 1, attacks: 1 }, { class_level: 5, attacks: 2 }]);
expectFail('a second attacks row for one level is rejected', () =>
  ins('INSERT INTO class_attack_count (class_id, class_level, attacks) VALUES (?, 5, 3)', fighter));
expectFail('a zero-attack row is rejected', () =>
  ins('INSERT INTO class_attack_count (class_id, class_level, attacks) VALUES (?, 6, 0)', fighter));
expectFail('an attacks row above level 20 is rejected', () =>
  ins('INSERT INTO class_attack_count (class_id, class_level, attacks) VALUES (?, 21, 2)', fighter));

// ---- Spell rolls and the proficiency mode ----
// 023. A spell's attack, save, damage and upcasting are its own rows, so a
// pack can author a rollable spell with no `actions` entry. The proficiency
// column is what stops a spell attack from borrowing the save proficiency.
expect('ability_action_step stores the proficiency mode',
  columnsOf('ability_action_step').includes('proficiency'), true);
ins(`INSERT INTO feature (source_id, slug, name, description, level, class_id)
     VALUES (?, 'proficiency-feature', 'Proficiency Feature', 'text', 1, ?)`, src, fighter);
ins(`INSERT INTO ability_action (source_id, slug, name, feature_id, activation)
     VALUES (?, 'proficient-bolt', 'Proficient Bolt', ?, 'action')`,
  src, idOf('feature', 'proficiency-feature'));
const boltAction = q(`SELECT id FROM ability_action WHERE slug = 'proficient-bolt'`).id;
ins(`INSERT INTO ability_action_step (action_id, step_no, kind, proficient)
     VALUES (?, 1, 'attack', 1)`, boltAction);
ins(`INSERT INTO ability_action_step (action_id, step_no, kind, proficient)
     VALUES (?, 2, 'attack', 0)`, boltAction);
// The backfill only sees rows that existed before 023, so replay it on a
// database migrated to 022 and read the result after 023.
const before = new DatabaseSync(':memory:');
for (const source of sources.slice(0, 22)) before.exec(source.sql);
before.exec(`INSERT INTO source (slug, name, version) VALUES ('backfill', 'Backfill', '1.0')`);
before.exec(`INSERT INTO spell (source_id, slug, name, spell_level, school, casting_time, spell_range, duration)
             VALUES ((SELECT id FROM source), 'backfill-spell', 'Backfill', 1, 'evocation', '1 action', 'Self', 'Instant')`);
before.exec(`INSERT INTO ability_action (source_id, slug, name, spell_id, activation)
             VALUES ((SELECT id FROM source), 'backfill-action', 'Backfill', (SELECT id FROM spell), 'action')`);
before.exec(`INSERT INTO ability_action_step (action_id, step_no, kind, proficient)
             VALUES ((SELECT id FROM ability_action), 1, 'attack', 1),
                    ((SELECT id FROM ability_action), 2, 'attack', 0)`);
before.exec(sources[22].sql);
expect('an old proficient flag backfills to weapon, a plain step to none',
  before.prepare('SELECT step_no, proficiency FROM ability_action_step ORDER BY step_no').all(),
  [{ step_no: 1, proficiency: 'weapon' }, { step_no: 2, proficiency: 'none' }]);
before.close();
accepts('a spell attack step may say spell', () =>
  ins(`UPDATE ability_action_step SET proficiency = 'spell' WHERE action_id = ? AND step_no = 1`, boltAction));
expectFail('an unknown proficiency mode is rejected', () =>
  ins(`UPDATE ability_action_step SET proficiency = 'sneak' WHERE action_id = ? AND step_no = 1`, boltAction));

expect('spell_attack, spell_save, spell_damage, spell_heal and spell_scaling exist',
  ['spell_attack', 'spell_save', 'spell_damage', 'spell_heal', 'spell_scaling']
    .filter((name) => !tables.some((table) => table.name === name)),
  []);
const spell = (() => {
  ins(`INSERT INTO spell (source_id, slug, name, spell_level, school, casting_time, spell_range, duration)
       VALUES (?, 'proficiency-spell', 'Proficiency Spell', 1, 'evocation', '1 action', 'Self', 'Instant')`, src);
  return q(`SELECT id FROM spell WHERE slug = 'proficiency-spell'`).id;
})();
const fireType = q(`SELECT id FROM damage_type WHERE slug = 'fire'`).id;
const wisdomAbility = q(`SELECT id FROM ability WHERE code = 'WIS'`).id;
ins('INSERT INTO spell_attack (spell_id, ability_id, bonus) VALUES (?, ?, 3)', spell, wisdomAbility);
expectFail('a spell cannot have two attack rows', () =>
  ins('INSERT INTO spell_attack (spell_id, ability_id, bonus) VALUES (?, NULL, 0)', spell));
ins('INSERT INTO spell_save (spell_id, ability_id) VALUES (?, ?)', spell, wisdomAbility);
ins('INSERT INTO spell_damage (spell_id, damage_no, dice, damage_type_id) VALUES (?, 1, ?, ?)', spell, '2d6', fireType);
expectFail('a spell damage row needs a positive number', () =>
  ins('INSERT INTO spell_damage (spell_id, damage_no, dice, damage_type_id) VALUES (?, 0, ?, ?)', spell, '1d6', fireType));
ins('INSERT INTO spell_heal (spell_id, dice) VALUES (?, ?)', spell, '1d8');
expectFail('a second heal row for one spell is rejected', () =>
  ins('INSERT INTO spell_heal (spell_id, dice) VALUES (?, ?)', spell, '2d8'));
ins(`INSERT INTO spell_scaling (spell_id, level, damage_no, dice, damage_type_id)
     VALUES (?, 5, 1, ?, ?)`, spell, '4d6', fireType);
expectFail('a scaling level above 20 is rejected', () =>
  ins('INSERT INTO spell_scaling (spell_id, level, damage_no) VALUES (?, 21, 0)', spell));
expectFail('a scaling row without a damage type is rejected', () =>
  ins('INSERT INTO spell_scaling (spell_id, level, damage_no, dice) VALUES (?, 6, 1, ?)', spell, '5d6'));
expect('a scaling row reads back at its level',
  q('SELECT dice FROM spell_scaling WHERE spell_id = ? AND level = 5', spell), { dice: '4d6' });

// ---- An empty quiver ----
// 024. Firing the last arrow must store zero, not refill the row.
ins(`INSERT INTO item (source_id, slug, name) VALUES (?, 'arrow', 'Arrow')`, src);
ins(`INSERT INTO character_item (character_id, item_id, quantity) VALUES (?, ?, 0)`, pc, idOf('item', 'arrow'));
expect('a carried row can reach zero', q('SELECT quantity FROM character_item WHERE character_id = ?', pc).quantity, 0);
expectFail('a negative carried quantity is rejected', () =>
  ins('UPDATE character_item SET quantity = -1 WHERE character_id = ?', pc));


// ---- Creation proficiencies: fixed grants vs counted choices ----
// A background grants fixed skills/tools; a class offers a pool plus the
// number the player picks. Keeping them apart is what stops the creation page
// from presenting the whole vocabulary as if it were a free checklist.
ins(`INSERT INTO skill (source_id, slug, name, ability_id) VALUES (?, 'insight', 'Insight', 5)`, src);
ins(`INSERT INTO skill (source_id, slug, name, ability_id) VALUES (?, 'religion', 'Religion', 4)`, src);
const insight = idOf('skill', 'insight');
const religion = idOf('skill', 'religion');
ins(`INSERT INTO tool (source_id, slug, name, is_artisan) VALUES (?, 'calligraphers-supplies', 'Calligrapher''s Supplies', 1)`, src);
ins(`INSERT INTO tool (source_id, slug, name, is_artisan) VALUES (?, 'smiths-tools', 'Smith''s Tools', 1)`, src);
const calligraphers = idOf('tool', 'calligraphers-supplies');
const smiths = idOf('tool', 'smiths-tools');

ins(`INSERT INTO background_skill (background_id, skill_id) VALUES (?, ?)`, bg, insight);
ins(`INSERT INTO background_tool (background_id, tool_id) VALUES (?, ?)`, bg, calligraphers);
ins(`INSERT INTO class_skill_choice (class_id, skill_id) VALUES (?, ?)`, fighter, insight);
ins(`INSERT INTO class_skill_choice (class_id, skill_id) VALUES (?, ?)`, fighter, religion);
ins(`INSERT INTO class_skill_choice_rule (class_id, choose) VALUES (?, 2)`, fighter);
ins(`INSERT INTO class_tool_choice (class_id, tool_id) VALUES (?, ?)`, fighter, calligraphers);
ins(`INSERT INTO class_tool_choice (class_id, tool_id) VALUES (?, ?)`, fighter, smiths);
ins(`INSERT INTO class_tool_choice_rule (class_id, choose) VALUES (?, 1)`, fighter);

expect('a background grants fixed skills and tools',
  `${count('background_skill', 'background_id = ?', bg)} skill, ${count('background_tool', 'background_id = ?', bg)} tool`,
  '1 skill, 1 tool');
expect('a class can require two picks from a skill pool',
  q('SELECT choose FROM class_skill_choice_rule WHERE class_id = ?', fighter).choose, 2);
expect('the class skill pool and tool pool hold their rows',
  `${count('class_skill_choice', 'class_id = ?', fighter)} skills, ${count('class_tool_choice', 'class_id = ?', fighter)} tools`,
  '2 skills, 2 tools');
expectFail('a choice count must be positive', () =>
  ins(`UPDATE class_skill_choice_rule SET choose = 0 WHERE class_id = ?`, fighter));

ins(`INSERT INTO feat (source_id, slug, name, description, category_id, prereq_text) VALUES (?, 'alert', 'Alert', 'x', 2, 'Level 4+')`, src);
const alert = idOf('feat', 'alert');
expect('a feat keeps the prerequisite sentence it prints',
  q('SELECT prereq_text FROM feat WHERE id = ?', alert).prereq_text,
  'Level 4+');
ins(`INSERT INTO feat (source_id, slug, name, description, category_id) VALUES (?, 'great-weapon-fighting', 'GWF', 'x', 3)`, src);
const gwf = idOf('feat', 'great-weapon-fighting');
// The ASI branch: a pick with both source columns NULL.
ins(`INSERT INTO character_grant_pick (character_id, class_id, class_level, grant_kind) VALUES (?, ?, 4, 'asi_or_feat')`, pc, fighter);
accepts('an asi_or_feat pick with no feat accepts ASI bonuses', () =>
  ins(`INSERT INTO character_asi_bonus (character_id, class_id, class_level, pick_no, ability_id, bonus) VALUES (?, ?, 4, 1, 1, 2)`, pc, fighter));

ins(`INSERT INTO character_grant_pick (character_id, class_id, class_level, grant_kind, feat_id) VALUES (?, ?, 6, 'asi_or_feat', ?)`, pc, fighter, alert);
expectFail('a slot holding a feat rejects ASI bonuses', () =>
  ins(`INSERT INTO character_asi_bonus (character_id, class_id, class_level, pick_no, ability_id, bonus) VALUES (?, ?, 6, 1, 1, 2)`, pc, fighter));

expectFail('no pick possible at a class level with no grant slot', () =>
  ins(`INSERT INTO character_grant_pick (character_id, class_id, class_level, grant_kind, feat_id) VALUES (?, ?, 7, 'asi_or_feat', ?)`, pc, fighter, gwf));

expectFail('a single pick cannot carry both a feat and an item', () =>
  ins(`INSERT INTO character_grant_pick (character_id, class_id, class_level, grant_kind, pick_no, feat_id, item_id) VALUES (?, ?, 4, 'asi_or_feat', 2, ?, ?)`, pc, fighter, alert, 1));

// ---- 057: a feat can declare choices ----
ins(`INSERT INTO feat (source_id, slug, name, description, category_id) VALUES (?, 'ritual-caster', 'Ritual Caster', 'x', 2)`, src);
const ritualCaster = idOf('feat', 'ritual-caster');
ins(`INSERT INTO feat_choice (feat_id, choice_key, kind, choose, ability_bonus, count_basis, ritual_only)
     VALUES (?, 'ability', 'ability', 1, 1, 'proficiency', 0)`, ritualCaster);
const featAbilityChoice = q(`SELECT id FROM feat_choice WHERE feat_id = ? AND choice_key = 'ability'`, ritualCaster).id;
ins(`INSERT INTO feat_choice_option (choice_id, option_no, ability_id) VALUES (?, 1, 1)`, featAbilityChoice);
ins(`INSERT INTO feat_choice_count (choice_id, level, count) VALUES (?, 1, 1)`, featAbilityChoice);
expect('a feat choice keeps its ability bonus and count basis',
  q(`SELECT ability_bonus, count_basis FROM feat_choice WHERE id = ?`, featAbilityChoice),
  { ability_bonus: 1, count_basis: 'proficiency' });
ins(`INSERT INTO character_feat_choice (character_id, feat_id, choice_key, pick_no, ability_id)
     VALUES (?, ?, 'ability', 1, 1)`, pc, ritualCaster);
expect('a feat pick reads back', q(`SELECT ability_id FROM character_feat_choice WHERE character_id = ?`, pc).ability_id, 1);
expectFail('a feat pick must name a choice the feat declares', () =>
  ins(`INSERT INTO character_feat_choice (character_id, feat_id, choice_key, pick_no, ability_id)
       VALUES (?, ?, 'missing', 1, 1)`, pc, ritualCaster));
expectFail('a feat pick carries exactly one payload', () =>
  ins(`INSERT INTO character_feat_choice (character_id, feat_id, choice_key, pick_no, ability_id, value_text)
       VALUES (?, ?, 'ability', 2, 1, 'x')`, pc, ritualCaster));
expectFail('a feat in use cannot be deleted', () =>
  db.prepare('DELETE FROM feat WHERE id = ?').run(ritualCaster));

// ---- Weapon Mastery ----
const cat = q(`SELECT id FROM weapon_category WHERE code = 'martial_melee'`).id;
ins(`INSERT INTO item (source_id, slug, name, weight) VALUES (?, 'longsword', 'Longsword', 3)`, src);
const sword = idOf('item', 'longsword');
ins(`INSERT INTO item (source_id, slug, name, weight) VALUES (?, 'torch', 'Torch', 1)`, src);
const torch = idOf('item', 'torch');
const sap = q(`SELECT id FROM mastery_property WHERE code = 'sap'`).id;
const slashing = idOf('damage_type', 'slashing');
accepts('2024 longsword stored with its Sap mastery property', () =>
  ins(`INSERT INTO weapon (item_id, category_id, damage_dice, damage_type_id, mastery_property_id) VALUES (?, ?, '1d8', ?, ?)`, sword, cat, slashing, sap));

// The action table prints a range on every row, so a weapon keeps its reach
// and, for a ranged weapon, the long range beside it.
ins(`UPDATE weapon SET range_normal = 20, range_long = 60 WHERE item_id = ?`, sword);
expect('a weapon keeps its normal and long range',
  q(`SELECT range_normal || '/' || range_long AS range FROM weapon WHERE item_id = ?`, sword).range,
  '20/60');
expectFail('a zero range is refused', () =>
  ins(`UPDATE weapon SET range_normal = 0 WHERE item_id = ?`, sword));
ins(`UPDATE weapon SET thrown_range = 20, thrown_range_long = 60 WHERE item_id = ?`, sword);
expect('a thrown weapon keeps its normal and long range',
  q(`SELECT thrown_range || '/' || thrown_range_long AS range FROM weapon WHERE item_id = ?`, sword).range,
  '20/60');
expectFail('a zero thrown long range is refused', () =>
  ins(`UPDATE weapon SET thrown_range_long = 0 WHERE item_id = ?`, sword));

expectFail('weapon_mastery rejects a non-weapon item', () =>
  ins(`INSERT INTO character_grant_pick (character_id, class_id, class_level, grant_kind, pick_no, item_id) VALUES (?, ?, 1, 'weapon_mastery', 1, ?)`, pc, fighter, torch));
ins(`INSERT INTO character_grant_pick (character_id, class_id, class_level, grant_kind, pick_no, item_id) VALUES (?, ?, 1, 'weapon_mastery', 1, ?)`, pc, fighter, sword);
ins(`INSERT INTO character_grant_pick (character_id, class_id, class_level, grant_kind, feat_id) VALUES (?, ?, 1, 'fighting_style', ?)`, pc, fighter, gwf);
expect('weapon_mastery and fighting_style picks recorded',
  `${count('character_grant_pick', 'item_id = ?', sword)} mastery, ${count('character_grant_pick', 'feat_id = ?', gwf)} fighting style`,
  '1 mastery, 1 fighting style');

expectFail('medium rejected as a weapon property', () =>
  ins(`INSERT INTO weapon_property (code) VALUES ('medium')`));

expect('improvised is seeded as a weapon property',
  count('weapon_property', 'code = ?', 'improvised'), 1);

// A sheet can name a condition; the app has to be able to explain it too.
expect('every global condition explains itself',
  count('condition', "source_id IS NULL AND description IS NOT NULL AND description <> ''"),
  count('condition', 'source_id IS NULL'));

// ---- Species-granted spells are derived, so class_id can stay NOT NULL ----
ins(`INSERT INTO species_variant (source_id, slug, species_id, variant_kind, name) VALUES (?, 'high-elf', ?, 'lineage', 'High Elf')`, src, elf);
const highElf = idOf('species_variant', 'high-elf');
ins(`INSERT INTO spell (source_id, slug, name, spell_level, school, casting_time, spell_range, duration) VALUES (?, 'speak-with-animals', 'Speak With Animals', 1, 'divination', '1 action', 'Self', '10 min')`, src);
const swa = idOf('spell', 'speak-with-animals');
ins(`INSERT INTO spell (source_id, slug, name, spell_level, school, casting_time, spell_range, duration) VALUES (?, 'prestidigitation', 'Prestidigitation', 0, 'transmutation', '1 action', 'Self', '1 hour')`, src);
const prest = idOf('spell', 'prestidigitation');

// 074 lets a feat own a pool of uses and cast a fixed spell without a slot.
ins(`INSERT INTO resource (source_id, slug, name, feat_id) VALUES (?, 'alert-pool', 'Alert Pool', ?)`, src, alert);
const alertPool = idOf('resource', 'alert-pool');
expect('a resource can name the feat that grants it',
  q(`SELECT feat_id FROM resource WHERE id = ?`, alertPool).feat_id, alert);
ins(`INSERT INTO feat_free_cast (feat_id, spell_id, interval, resource_id) VALUES (?, ?, 'long_rest', ?)`, alert, swa, alertPool);
expect('a feat casts a fixed spell once until a rest',
  q(`SELECT interval, resource_id FROM feat_free_cast WHERE feat_id = ?`, alert), { interval: 'long_rest', resource_id: alertPool });
expectFail('a feat free cast refuses an unknown interval', () =>
  ins(`INSERT INTO feat_free_cast (feat_id, spell_id, interval) VALUES (?, ?, 'turn')`, alert, prest));
db.prepare('DELETE FROM resource WHERE id = ?').run(alertPool);
expect('removing the pool leaves the free cast with no pool',
  q(`SELECT resource_id FROM feat_free_cast WHERE feat_id = ?`, alert).resource_id, null);

// 075 lets a long-rest recovery wait a rolled number of rests.
ins(`INSERT INTO resource (source_id, slug, name) VALUES (?, 'lethargy', 'Lethargy')`, src);
const lethargy = idOf('resource', 'lethargy');
accepts('a long-rest recovery names the dice it waits on', () =>
  ins(`INSERT INTO resource_recovery (resource_id, event, rest_dice) VALUES (?, 'long_rest', '1d4')`, lethargy));
expectFail('a short-rest recovery cannot wait on rest dice', () =>
  ins(`INSERT INTO resource_recovery (resource_id, event, rest_dice) VALUES (?, 'short_rest', '1d4')`, lethargy));
expectFail('rest dice must look like dice', () =>
  ins(`INSERT INTO resource_recovery (resource_id, event, rest_dice) VALUES (?, 'turn_start', 'many')`, lethargy));
ins(`INSERT INTO character_resource (character_id, resource_id, spent, rests_left) VALUES (?, ?, 1, 2)`, pc, lethargy);
expect('a character keeps the rests a spent use waits for',
  q(`SELECT rests_left FROM character_resource WHERE character_id = ? AND resource_id = ?`, pc, lethargy).rests_left, 2);
expectFail('the rests left cannot be negative', () =>
  db.prepare('UPDATE character_resource SET rests_left = -1 WHERE resource_id = ?').run(lethargy));
// 076 lets a feat grant a spell the character always has prepared.
ins(`INSERT INTO feat_granted_spell (feat_id, spell_id) VALUES (?, ?)`, alert, prest);
expect('a feat grants a spell',
  q(`SELECT spell_id FROM feat_granted_spell WHERE feat_id = ?`, alert).spell_id, prest);
expectFail('a feat grants a spell only once', () =>
  ins(`INSERT INTO feat_granted_spell (feat_id, spell_id) VALUES (?, ?)`, alert, prest));

ins(`INSERT INTO feature (source_id, slug, name, description, variant_id) VALUES (?, 'speak-with-small-beasts', 'Speak With Small Beasts', 'x', ?)`, src, highElf);
const lineageFeat = idOf('feature', 'speak-with-small-beasts');
ins(`INSERT INTO granted_spell (feature_id, spell_id, grant_level, replaceable) VALUES (?, ?, NULL, 0)`, lineageFeat, swa);
ins(`INSERT INTO granted_spell (feature_id, spell_id, grant_level, replaceable) VALUES (?, ?, NULL, 1)`, lineageFeat, prest);

ins(`INSERT INTO feature (source_id, slug, name, description, species_id) VALUES (?, 'no-class-spell', 'Species Spell', 'x', ?)`, src, elf);
const speciesFeat = idOf('feature', 'no-class-spell');
ins(`INSERT INTO granted_spell (feature_id, spell_id, grant_level, replaceable) VALUES (?, ?, NULL, 0)`, speciesFeat, swa);

expect('species-granted spells derived from features, no class row needed',
  q(`SELECT COUNT(*) AS n FROM granted_spell g
      JOIN feature f ON f.id = g.feature_id
      WHERE f.species_id IS NOT NULL OR f.variant_id IS NOT NULL`).n,
  3);

ins(`INSERT INTO character_granted_spell (character_id, feature_id, spell_id) VALUES (?, ?, ?)`, pc, lineageFeat, prest);
expect('replaceable species cantrip swap recorded',
  q('SELECT spell_id FROM character_granted_spell WHERE character_id = ?', pc).spell_id,
  prest);

expectFail('character_cantrip requires a class id', () =>
  ins('INSERT INTO character_cantrip (character_id, spell_id, class_id) VALUES (?, ?, NULL)', pc, prest));

// ---- Damage types ----
expect('all 13 damage types seeded', count('damage_type'), 13);

// Making skill, tool, language and condition pack-extensible split the
// vocabularies in two. The closed half is CHECK-constrained and deliberately
// did not change; a damage type is a rules-bearing join key, so two packs
// producing two "fire" rows would split every resistance lookup. Pin all
// eight, not just damage_type, because the split is what drifts one table at
// a time.
const CLOSED_VOCABULARY = ['ability', 'damage_type', 'feat_category', 'roll_scope',
                           'weapon_property', 'weapon_category', 'mastery_property', 'class_grant_kind'];
for (const t of CLOSED_VOCABULARY) {
  expect(`${t} has no source_id (closed vocabulary)`, columnsOf(t).includes('source_id'), false);
}
const PACK_EXTENSIBLE = ['skill', 'tool', 'language', 'condition'];
expectFail('unknown damage type rejected', () =>
  ins(`INSERT INTO damage_type (slug, name) VALUES ('sonic', 'Sonic')`));

// A partial index, not just UNIQUE (source_id, slug). SQLite treats NULLs as
// distinct in a UNIQUE constraint, so two GLOBAL rows could otherwise share a
// slug, which is the two-rows split the closed vocabularies exist to prevent.
for (const t of PACK_EXTENSIBLE) {
  const idx = db.prepare(`PRAGMA index_list('${t}')`).all().find((i) => /_global_slug$/.test(i.name));
  expect(`${t} enforces global slug uniqueness via a partial index`, !!idx?.partial, true);
}

expectFail('a second global skill with the same slug is rejected', () => {
  ins(`INSERT INTO skill (slug, name, ability_id) VALUES ('acrobatics', 'Acrobatics', 2)`);
  ins(`INSERT INTO skill (slug, name, ability_id) VALUES ('acrobatics', 'Acrobatics', 2)`);
});

// Cross-pack collisions stay legal and stay unambiguous: a bare key is always
// scoped to the importing pack, and a qualified source/key names the other.
ins(`INSERT INTO source (slug, name, version) VALUES ('other-pack', 'Other Pack', '1.0')`);
const otherPack = idOf('source', 'other-pack');
ins(`INSERT INTO skill (source_id, slug, name, ability_id) VALUES (?, 'acrobatics', 'Acrobatics', 2)`, src);
ins(`INSERT INTO skill (source_id, slug, name, ability_id) VALUES (?, 'acrobatics', 'Acrobatics', 2)`, otherPack);
expect('two packs may each own the same slug; only the global row is exclusive',
  count('skill', 'slug = ?', 'acrobatics'), 3);
ins(`DELETE FROM source WHERE slug = 'other-pack'`);
ins(`DELETE FROM skill WHERE slug = 'acrobatics'`);

const fire = idOf('damage_type', 'fire');
const cold = idOf('damage_type', 'cold');
const poison = idOf('damage_type', 'poison');

// ---- Spell damage: fixed vs caster choice, and delivery ----
ins(`INSERT INTO spell (source_id, slug, name, spell_level, school, casting_time, spell_range, duration) VALUES (?, 'firebolt', 'Firebolt', 0, 'evocation', '1 action', 'Self', 'Instant')`, src);
const firebolt = q('SELECT id FROM spell WHERE slug = ?', 'firebolt').id;
ins(`INSERT INTO spell_damage_type (spell_id, damage_type_id, selection, delivery) VALUES (?, ?, 'fixed', 'cast')`, firebolt, fire);
expect('Firebolt recorded as fixed fire, delivered on cast',
  q('SELECT selection, delivery FROM spell_damage_type WHERE spell_id = ?', firebolt).selection, 'fixed');

ins(`INSERT INTO spell (source_id, slug, name, spell_level, school, casting_time, spell_range, duration) VALUES (?, 'chromatic-orb', 'Chromatic Orb', 1, 'evocation', '1 action', '90 feet', 'Instant')`, src);
const orb = idOf('spell', 'chromatic-orb');
ins(`INSERT INTO spell_damage_type (spell_id, damage_type_id, selection, delivery) VALUES (?, ?, 'choice', 'cast')`, orb, fire);
ins(`INSERT INTO spell_damage_type (spell_id, damage_type_id, selection, delivery) VALUES (?, ?, 'choice', 'cast')`, orb, cold);
expect('caster-choice damage recorded as two choice rows',
  count('spell_damage_type', 'spell_id = ? AND selection = ?', orb, 'choice'), 2);

// Cloudkill repeats on a trigger, so it is an aura, not a cast roll.
ins(`INSERT INTO spell (source_id, slug, name, spell_level, school, casting_time, spell_range, duration) VALUES (?, 'cloudkill', 'Cloudkill', 5, 'conjuration', '1 action', '120 feet', '1 hour')`, src);
const cloudkill = idOf('spell', 'cloudkill');
accepts('conditional (aura) damage shape recorded', () =>
  ins(`INSERT INTO spell_damage_type (spell_id, damage_type_id, selection, delivery) VALUES (?, ?, 'fixed', 'aura')`, cloudkill, poison));

expectFail('invalid delivery rejected', () =>
  ins(`INSERT INTO spell_damage_type (spell_id, damage_type_id, delivery) VALUES (?, ?, 'whenever')`, firebolt, cold));

// ---- Cantrip scaling ----
for (const [lvl, dice] of [[1, '1d10'], [5, '2d10'], [11, '3d10'], [17, '4d10']]) {
  ins('INSERT INTO cantrip_damage_dice (class_id, spell_id, from_level, dice) VALUES (?, ?, ?, ?)', fighter, firebolt, lvl, dice);
}
expect('cantrip scaling resolves at level 9 to 2d10',
  q(`SELECT dice FROM cantrip_damage_dice WHERE class_id = ? AND spell_id = ?
      AND from_level <= 9 ORDER BY from_level DESC LIMIT 1`, fighter, firebolt).dice,
  '2d10');
expect('cantrip scaling stored as data rows at 1/5/11/17',
  count('cantrip_damage_dice', 'spell_id = ?', firebolt), 4);

// ---- Damage relations ----
// damage_modifier has no UNIQUE on (damage_type_id, relation), so a blind
// re-import would duplicate it silently. The importer must SELECT before INSERT;
// this pins the absence so that guard is not forgotten.
ins(`INSERT INTO damage_modifier (damage_type_id, relation) VALUES (?, 'resistant')`, fire);
ins(`INSERT INTO damage_modifier (damage_type_id, relation) VALUES (?, 'resistant')`, fire);
expect('damage_modifier has no UNIQUE, so the importer must SELECT before INSERT',
  count('damage_modifier', 'damage_type_id = ? AND relation = ?', fire, 'resistant'), 2);
ins(`DELETE FROM damage_modifier WHERE damage_type_id = ? AND relation = 'resistant'`, fire);

const dm = ins(`INSERT INTO damage_modifier (damage_type_id, relation) VALUES (?, 'resistant')`, fire);
ins(
  `INSERT INTO feature_damage_modifier (feature_id, damage_modifier_id, conditions_note) VALUES (?, ?, 'only while raging')`,
  lineageFeat,
  Number(dm.lastInsertRowid),
);
expect('conditional resistance keeps its conditions_note',
  q('SELECT conditions_note FROM feature_damage_modifier WHERE feature_id = ?', lineageFeat).conditions_note,
  'only while raging');

ins(`INSERT INTO character_damage_modifier (character_id, damage_type_id, relation) VALUES (?, ?, 'resistant')`, pc, poison);
expect('hand-entered resistance accepted with no provenance owner',
  q('SELECT feature_id FROM character_damage_modifier WHERE character_id = ?', pc).feature_id,
  null);
expectFail('duplicate resistance for the same type rejected', () =>
  ins(`INSERT INTO character_damage_modifier (character_id, damage_type_id, relation) VALUES (?, ?, 'resistant')`, pc, poison));

// The polymorphic source_kind + source_ref pair is gone. It could not be a
// foreign key, so it could be neither cascaded nor checked, and nothing in
// this schema uses AUTOINCREMENT, so SQLite reissues a freed id and a stale
// source_ref could name a different feature entirely.
expect('character_damage_modifier has no polymorphic source_ref/source_kind pair',
  columnsOf('character_damage_modifier').filter((c) => c === 'source_ref' || c === 'source_kind'),
  []);

// At most one provenance owner, not exactly one -- the hand-entered row above
// has none, and must still be allowed.
expectFail('a resistance cannot claim two provenance owners at once', () =>
  ins(`INSERT INTO character_damage_modifier
         (character_id, damage_type_id, relation, feature_id, item_id)
       VALUES (?, ?, 'immune', ?, ?)`, pc, cold, lineageFeat, sword));

// ---- Species variant kinds ----
expectFail('invalid variant_kind rejected', () =>
  ins(`INSERT INTO species_variant (source_id, slug, species_id, variant_kind, name) VALUES (?, 'bad', ?, 'bloodline', 'Bad')`, src, elf));
ins(`INSERT INTO species_variant (source_id, slug, species_id, variant_kind, name) VALUES (?, 'infernal', ?, 'legacy', 'Infernal')`, src, elf);
const kind = q('SELECT variant_kind FROM species_variant WHERE slug = ?', 'infernal').variant_kind;
expect('Fiendish Legacy stored with variant_kind = legacy', kind, 'legacy');

// ---- Ability caps ----
expectFail('base_score above 30 rejected (hard ceiling)', () =>
  ins('INSERT INTO character_ability (character_id, ability_id, base_score) VALUES (?, 1, 31)', pc));

ins(`INSERT INTO effect (source_id, slug, name, base_value) VALUES (?, 'tome-str', 'Tome of Strength', 0)`, src);
const tome = idOf('effect', 'tome-str');
ins(`INSERT INTO effect_modifier (effect_id, ability_id, amount, max_score, max_delta, sets_to_personal_max) VALUES (?, 1, 0, 22, 2, 1)`, tome);
const em = q('SELECT * FROM effect_modifier WHERE effect_id = ?', tome);
expect(`Tome modelled as set-to-personal-max, max_delta=${em.max_delta} (two tomes reach 24, not 22)`, em.max_delta, 2);

ins(`INSERT INTO effect (source_id, slug, name, base_value) VALUES (?, 'unarmored-defense', 'Unarmored Defense', 10)`, src);
const ud = idOf('effect', 'unarmored-defense');
accepts('Unarmored Defense = base_value 10 + the linked ability modifier', () =>
  ins(`INSERT INTO effect_modifier (effect_id, ability_id, amount, max_score) VALUES (?, 6, 0, 20)`, ud));

const sum = db
  .prepare('SELECT bonus FROM character_background_asi WHERE character_id = ?')
  .all(pc)
  .reduce((a, r) => a + r.bonus, 0);
expect('background ASI distribution is app-enforced (sum 0 or 3)', sum === 0 || sum === 3, true);

// ---- Roll modifiers, recharge and spends ----
const initiative = q(`SELECT id FROM roll_scope WHERE code = 'initiative'`).id;
const checkScope = q(`SELECT id FROM roll_scope WHERE code = 'ability_check'`).id;
const saveScope = q(`SELECT id FROM roll_scope WHERE code = 'save'`).id;
const wpnDamage = q(`SELECT id FROM roll_scope WHERE code = 'weapon_damage'`).id;
const strAbility = q(`SELECT id FROM ability WHERE code = 'STR'`).id;
const dexAbility = q(`SELECT id FROM ability WHERE code = 'DEX'`).id;
const wisAbility = q(`SELECT id FROM ability WHERE code = 'WIS'`).id;

ins(`INSERT INTO effect (source_id, slug, name, base_value) VALUES (?, 'alert', 'Alert', 0)`, src);
ins(`INSERT INTO effect (source_id, slug, name, base_value) VALUES (?, 'searing-smite', 'Searing Smite', 0)`, src);
ins(`INSERT INTO effect (source_id, slug, name, base_value) VALUES (?, 'flat-save-bonus', 'Flat Save Bonus', 0)`, src);
ins(`INSERT INTO effect (source_id, slug, name, base_value) VALUES (?, 'channel-divinity', 'Channel Divinity', 0)`, src);

// Danger Sense: advantage on DEX saves, so the scope row carries the ability.
ins(`UPDATE roll_scope SET ability_id = 3 WHERE id = ?`, saveScope);
expect('a roll scope can be narrowed to one ability (Danger Sense)',
  q('SELECT ability_id FROM roll_scope WHERE id = ?', saveScope).ability_id, 3);

const alertFx = idOf('effect', 'alert');
accepts('advantage recorded as a roll modifier', () =>
  ins(`INSERT INTO effect_roll_modifier (effect_id, scope_id, kind) VALUES (?, ?, 'advantage')`, alertFx, initiative));

// Searing Smite: extra fire damage on a weapon hit, with a trigger.
const smite = idOf('effect', 'searing-smite');
accepts('typed damage rider with a trigger recorded (Searing Smite)', () =>
  ins(
    `INSERT INTO effect_roll_modifier (effect_id, scope_id, kind, dice, damage_type_id, trigger_text)
     VALUES (?, ?, 'dice', '+1d6', ?, 'when you hit with a weapon, next attack')`,
    smite, wpnDamage, fire,
  ));
const rider = q('SELECT dice, damage_type_id, trigger_text FROM effect_roll_modifier WHERE effect_id = ?', smite);
expect('the rider stored its dice, damage type and trigger',
  `${rider.dice} / ${rider.damage_type_id === fire ? 'fire' : rider.damage_type_id} / ${rider.trigger_text ? 'has trigger' : 'NO TRIGGER'}`,
  '+1d6 / fire / has trigger');

const flatSaveEffect = idOf('effect', 'flat-save-bonus');
accepts('flat modifier plus an unlimited-use recharge recorded', () => {
  ins(`INSERT INTO effect_roll_modifier (effect_id, scope_id, kind, amount) VALUES (?, ?, 'flat', 2)`, flatSaveEffect, saveScope);
  ins(`INSERT INTO effect_recharge (effect_id, interval, uses_max) VALUES (?, 'long_rest', 0)`, flatSaveEffect);
});

expectFail('invalid roll modifier kind rejected', () =>
  ins(`INSERT INTO effect_roll_modifier (effect_id, scope_id, kind) VALUES (?, ?, 'sideways')`, alertFx, initiative));

// ---- 032: a bonus can be a fraction of a value, under a predicate ----
// Jack of All Trades adds half the proficiency bonus, and only to a check that
// does not already add it. `amount` stays 0 for every base kind; the fraction
// is exact because it is a numerator over a denominator.

/** A fresh effect for one rule, so an assertion never collides with another. */
const effectFor = (slug) => {
  ins(`INSERT INTO effect (source_id, slug, name, base_value) VALUES (?, ?, ?, 0)`, src, slug, slug);
  return idOf('effect', slug);
};

const jack = effectFor('jack-of-all-trades');
accepts('half the proficiency bonus when the check lacks it (Jack of All Trades)', () =>
  ins(`INSERT INTO effect_roll_modifier
         (effect_id, scope_id, kind, multiplier_num, multiplier_den, when_kind)
       VALUES (?, ?, 'proficiency', 1, 2, 'not_proficient')`, jack, checkScope));

expectFail('a base kind cannot also carry a flat amount', () =>
  ins(`INSERT INTO effect_roll_modifier (effect_id, scope_id, kind, amount)
       VALUES (?, ?, 'proficiency', 1)`, effectFor('amount-guard'), checkScope));

// 077 lets an effect raise the hit point maximum for each level its owner has,
// and a character remember how much of its maximum the effects gave.
const toughness = effectFor('toughness');
ins(`INSERT INTO effect_hp_max (effect_id, per_level) VALUES (?, 1)`, toughness);
expect('an effect raises the hit point maximum per level',
  q(`SELECT per_level FROM effect_hp_max WHERE effect_id = ?`, toughness).per_level, 1);
expectFail('the per-level hit point bonus must be positive', () =>
  ins(`INSERT INTO effect_hp_max (effect_id, per_level) VALUES (?, 0)`, effectFor('no-toughness')));
expectFail('an effect raises the hit point maximum once', () =>
  ins(`INSERT INTO effect_hp_max (effect_id, per_level) VALUES (?, 2)`, toughness));
expect('a character starts with no effect bonus in its maximum',
  q(`SELECT hp_max_bonus FROM player_character WHERE id = ?`, pc).hp_max_bonus, 0);
expectFail('the bonus in the maximum cannot be negative', () =>
  db.prepare('UPDATE player_character SET hp_max_bonus = -1 WHERE id = ?').run(pc));

// 078 remembers the hit point dice a character has spent, by die size.
for (const size of ['d6', 'd8', 'd10', 'd12']) {
  const column = `hit_dice_spent_${size}`;
  expect(`a character starts with no ${size} spent`,
    q(`SELECT ${column} AS spent FROM player_character WHERE id = ?`, pc).spent, 0);
  expectFail(`the ${size} spent cannot be negative`, () =>
    db.prepare(`UPDATE player_character SET ${column} = -1 WHERE id = ?`).run(pc));
  accepts(`${size} spent are stored`, () => {
    ins(`UPDATE player_character SET ${column} = 3 WHERE id = ?`, pc);
    expect(`the spent ${size} read back`,
      q(`SELECT ${column} AS spent FROM player_character WHERE id = ?`, pc).spent, 3);
    ins(`UPDATE player_character SET ${column} = 0 WHERE id = ?`, pc);
  });
}
// 079 states when a class changes its prepared spells.
for (const change of ['level_up', 'long_rest_one', 'long_rest_any']) {
  accepts(`a class changes its prepared spells on ${change}`, () =>
    db.prepare('UPDATE class SET prepared_change = ?').run(change));
}
expectFail('an unknown prepared change is refused', () =>
  db.prepare("UPDATE class SET prepared_change = 'daily'").run());
ins('UPDATE class SET prepared_change = NULL');

// 080 states what a rule asks for before it applies.
const suit = (() => {
  ins(`INSERT INTO item (source_id, slug, name) VALUES (?, 'test-mail', 'Test Mail')`, src);
  return idOf('item', 'test-mail');
})();
accepts('armour names the Strength it asks for', () =>
  ins(`INSERT INTO armour (item_id, armour_type, base_ac, max_dex_bonus, stealth_disadvantage, strength)
       VALUES (?, 'heavy', 16, 0, 1, 13)`, suit));
expectFail('armour cannot ask for no Strength at all', () =>
  ins('UPDATE armour SET strength = 0 WHERE item_id = ?', suit));

const armouredBonus = effectFor('armoured-bonus');
accepts('an armour class bonus can need armour worn', () =>
  ins(`INSERT INTO effect_armour_class (effect_id, kind, base_ac, requires_armour)
       VALUES (?, 'bonus', 1, 1)`, armouredBonus));

const rangedBonus = effectFor('ranged-bonus');
const weaponAttackScope = q(`SELECT id FROM roll_scope WHERE code = 'weapon_attack'`).id;
accepts('a roll bonus can need a ranged weapon', () =>
  ins(`INSERT INTO effect_roll_modifier (effect_id, scope_id, kind, amount, weapon_range)
       VALUES (?, ?, 'flat', 2, 'ranged')`, rangedBonus, weaponAttackScope));
expectFail('a weapon range is melee or ranged', () =>
  ins(`UPDATE effect_roll_modifier SET weapon_range = 'thrown' WHERE effect_id = ?`, rangedBonus));

const style = effectFor('weapon-style');
accepts('a fighting style sets the least a damage die counts as', () =>
  ins('INSERT INTO effect_weapon_style (effect_id, two_handed_minimum) VALUES (?, 3)', style));
expectFail('a least die of 1 changes nothing', () =>
  ins('UPDATE effect_weapon_style SET two_handed_minimum = 1 WHERE effect_id = ?', style));

const attunement = effectFor('more-attunement');
expectFail('an attunement row raises the usual three', () =>
  ins('INSERT INTO effect_attunement (effect_id, max_items) VALUES (?, 3)', attunement));
accepts('a feature can allow a fourth attuned item', () =>
  ins('INSERT INTO effect_attunement (effect_id, max_items) VALUES (?, 4)', attunement));

expectFail('a feat reads its abilities as all or any', () =>
  ins(`UPDATE feat SET ability_prereq_mode = 'some'`));
expectFail('a feat casts free on a known interval', () =>
  ins(`UPDATE feat SET free_cast = 'daily'`));
expect('the two new choice kinds are seeded',
  q(`SELECT COUNT(*) AS n FROM feature_choice_kind
      WHERE code IN ('fighting_style', 'skill_or_tool')`).n, 2);

expect('Stunned no longer stops movement',
  /cannot move/.test(q(`SELECT description FROM condition WHERE slug = 'stunned' AND source_id IS NULL`).description),
  false);

// 081 states which picks may be replaced later, and when.
const changingFeature = q('SELECT id FROM feature LIMIT 1').id;
const changingFeat = q('SELECT id FROM feat LIMIT 1').id;
for (const [owner, id] of [['feature', changingFeature], ['feat', changingFeat]]) {
  const choice = `INSERT INTO ${owner}_choice (${owner}_id, choice_key, kind, choose, change_rule)
                  VALUES (?, 'changeable', 'skill', 1, ?)`;
  expectFail(`an unknown change rule on a ${owner} choice is refused`, () =>
    ins(choice, id, 'daily'));
  accepts(`a ${owner} choice can change on gaining a level`, () =>
    ins(choice, id, 'level_up'));
}
expectFail('an unknown cantrip change is refused', () =>
  ins(`UPDATE class SET cantrip_change = 'long_rest_any'`));
expectFail('a feature changes one prepared spell after a short rest only', () =>
  ins(`UPDATE feature SET prepared_change = 'long_rest_any'`));
const changingClass = q('SELECT id FROM class LIMIT 1').id;
accepts('a class lets a weapon mastery change after a long rest', () =>
  ins(`INSERT INTO class_grant_change (class_id, grant_kind, change_rule)
       VALUES (?, 'weapon_mastery', 'long_rest_one')`, changingClass));
expectFail('a grant kind changes by one rule', () =>
  ins(`INSERT INTO class_grant_change (class_id, grant_kind, change_rule)
       VALUES (?, 'weapon_mastery', 'long_rest_any')`, changingClass));

const scholar = effectFor('scholar');
const [firstSkill, secondSkill] = db.prepare('SELECT id FROM skill LIMIT 2').all();
const skillBonus = `INSERT INTO effect_roll_modifier
    (effect_id, scope_id, kind, basis_id, skill_id, min_amount)
  VALUES (?, ?, 'ability', ?, ?, 1)`;
accepts('one effect adds its bonus to two skills', () => {
  ins(skillBonus, scholar, checkScope, strAbility, firstSkill.id);
  ins(skillBonus, scholar, checkScope, strAbility, secondSkill.id);
});
expectFail('the same skill does not take the bonus twice', () =>
  ins(skillBonus, scholar, checkScope, strAbility, firstSkill.id));

const reach = effectFor('longer-cantrips');
expectFail('a longer range adds feet', () =>
  ins(`INSERT INTO effect_cantrip_range (effect_id, class_id, min_range, bonus_range)
       VALUES (?, ?, 10, 0)`, reach, changingClass));
accepts('an effect makes the cantrips of a class reach further', () =>
  ins(`INSERT INTO effect_cantrip_range (effect_id, class_id, owner_level, min_range, bonus_range)
       VALUES (?, ?, 15, 10, 300)`, reach, changingClass));
expect('a step heals real hit points unless it says otherwise',
  q(`SELECT dflt_value AS value FROM pragma_table_info('ability_action_step')
      WHERE name = 'temporary'`).value, '0');

const strengthBasis = effectFor('strength-basis');
accepts('an ability basis names the ability it scales', () =>
  ins(`INSERT INTO effect_roll_modifier
         (effect_id, scope_id, kind, basis_id, multiplier_num, multiplier_den)
       VALUES (?, ?, 'ability', ?, 1, 2)`, strengthBasis, checkScope, strAbility));

expectFail('an ability basis without its ability is refused', () =>
  ins(`INSERT INTO effect_roll_modifier (effect_id, scope_id, kind) VALUES (?, ?, 'ability')`,
    effectFor('basis-guard'), checkScope));

const levelBasis = effectFor('level-basis');
accepts('a level basis carries no ability', () =>
  ins(`INSERT INTO effect_roll_modifier
         (effect_id, scope_id, kind, multiplier_num, multiplier_den)
       VALUES (?, ?, 'level', 1, 2)`, levelBasis, checkScope));

expectFail('a level basis cannot name an ability', () =>
  ins(`INSERT INTO effect_roll_modifier (effect_id, scope_id, kind, basis_id)
       VALUES (?, ?, 'level', ?)`, effectFor('level-basis-guard'), checkScope, strAbility));

expectFail('an unknown predicate is rejected', () =>
  ins(`INSERT INTO effect_roll_modifier (effect_id, scope_id, kind, when_kind)
       VALUES (?, ?, 'flat', 'sometimes')`, effectFor('when-guard'), checkScope));

// The identity widened with the predicate: two flats on one scope differ by
// the condition they fire under, and two rows with the same condition collide.
const predicatePair = effectFor('predicate-pair');
accepts('two flats on one scope can differ only by their predicate', () => {
  ins(`INSERT INTO effect_roll_modifier (effect_id, scope_id, kind, amount, when_kind)
       VALUES (?, ?, 'flat', 1, 'always')`, predicatePair, checkScope);
  ins(`INSERT INTO effect_roll_modifier (effect_id, scope_id, kind, amount, when_kind)
       VALUES (?, ?, 'flat', 2, 'proficient')`, predicatePair, checkScope);
});
expectFail('the same predicate twice on one scope is refused', () =>
  ins(`INSERT INTO effect_roll_modifier (effect_id, scope_id, kind, amount, when_kind)
       VALUES (?, ?, 'flat', 3, 'always')`, predicatePair, checkScope));

// The ability filter moved onto the row, which is how Rage's STR advantage and
// a DEX save advantage coexist; the old scope column could hold only one.
const savePair = effectFor('save-pair');
accepts('two save modifiers can name different abilities', () => {
  ins(`INSERT INTO effect_roll_modifier (effect_id, scope_id, kind, ability_id)
       VALUES (?, ?, 'advantage', ?)`, savePair, saveScope, strAbility);
  ins(`INSERT INTO effect_roll_modifier (effect_id, scope_id, kind, ability_id)
       VALUES (?, ?, 'advantage', ?)`, savePair, saveScope, dexAbility);
});

expectFail('an ability threshold needs its ability and score', () =>
  ins(`INSERT INTO effect_roll_modifier
         (effect_id, scope_id, kind, when_kind, when_ability_id)
       VALUES (?, ?, 'flat', 'ability_at_least', ?)`,
    effectFor('when-min-guard'), checkScope, dexAbility));

// The filter that used to live on `roll_scope` is copied onto every row, so a
// database written before 032 keeps Danger Sense meaning DEX saves.
const before032 = sources.findIndex((entry) => entry.name.startsWith('032_'));
const legacy = new DatabaseSync(':memory:');
legacy.exec('PRAGMA foreign_keys = ON');
for (const migration of sources.slice(0, before032)) legacy.exec(migration.sql);
legacy.prepare(`INSERT INTO source (slug, name, version) VALUES ('legacy', 'Legacy', '1')`).run();
const legacySource = legacy.prepare(`SELECT id FROM source WHERE slug = 'legacy'`).get().id;
legacy.prepare(`INSERT INTO effect (source_id, slug, name) VALUES (?, 'danger-sense', 'Danger Sense')`).run(legacySource);
const legacyEffect = legacy.prepare(`SELECT id FROM effect WHERE slug = 'danger-sense'`).get().id;
const legacyDex = legacy.prepare(`SELECT id FROM ability WHERE code = 'DEX'`).get().id;
legacy.prepare(`UPDATE roll_scope SET ability_id = ? WHERE code = 'save'`).run(legacyDex);
legacy.prepare(`INSERT INTO effect_roll_modifier (effect_id, scope_id, kind)
                VALUES (?, (SELECT id FROM roll_scope WHERE code = 'save'), 'advantage')`).run(legacyEffect);
legacy.exec(sources[before032].sql);
const backfilled = legacy.prepare(`SELECT a.code AS ability FROM effect_roll_modifier m
                                     JOIN ability a ON a.id = m.ability_id
                                    WHERE m.effect_id = ?`).get(legacyEffect);
expect('032 copies the scope ability filter onto the row',
  backfilled === undefined ? null : backfilled.ability, 'DEX');
legacy.close();

// ---- 033: an open window names the effect it runs ----
// The activation's effect is stored twice: on the step, so a pack round-trips,
// and on the live row, so the sheet can find the rows while the window is open.
const stepEffect = effectFor('step-effect');
accepts('a step stores the effect its activation starts', () =>
  ins(`INSERT INTO ability_action_step (action_id, step_no, kind, effect_id)
       VALUES (?, 3, 'apply_effect', ?)`, boltAction, stepEffect));
expect('the step reads its effect back',
  q(`SELECT effect_id FROM ability_action_step WHERE action_id = ? AND step_no = 3`,
    boltAction).effect_id,
  stepEffect);

const rageEffect = effectFor('rage-effect');
accepts('an active row stores the effect its activation started', () =>
  ins(`INSERT INTO character_active_effect
         (character_id, effect_id, name, duration_kind, duration_amount, remaining)
       VALUES (?, ?, 'Rage', 'minutes', 1, 10)`, pc, rageEffect));
const live = q(`SELECT effect_id, duration_kind, duration_amount, remaining
                  FROM character_active_effect
                 WHERE character_id = ? ORDER BY id DESC LIMIT 1`, pc);
expect('the active row reads its effect back and keeps its duration',
  [live.effect_id, live.duration_kind, live.duration_amount, live.remaining],
  [rageEffect, 'minutes', 1, 10]);

expectFail('a live row cannot name an effect that does not exist', () =>
  ins(`INSERT INTO character_active_effect (character_id, effect_id, name)
       VALUES (?, 999999, 'Ghost')`, pc));

accepts('deleting the effect leaves the live row working as a note', () => {
  ins(`DELETE FROM effect WHERE id = ?`, rageEffect);
  expect('the active row survives with no effect',
    q(`SELECT effect_id FROM character_active_effect
        WHERE character_id = ? ORDER BY id DESC LIMIT 1`, pc).effect_id,
    null);
});

// ---- 034: an AC formula or a flat AC bonus ----
// Unarmored Defense replaces the unarmored base with 10 + DEX + another
// ability; Shield adds a flat 5. The gates are the printed conditions, not the
// importer's guess.
const monkAc = effectFor('monk-unarmored-defense');
accepts('an AC formula names its base and abilities', () => {
  ins(`INSERT INTO effect_armour_class
         (effect_id, kind, base_ac, requires_no_armour, requires_no_shield)
       VALUES (?, 'formula', 10, 1, 1)`, monkAc);
  ins(`INSERT INTO effect_armour_class_ability (effect_id, ability_id) VALUES (?, ?)`,
    monkAc, dexAbility);
  ins(`INSERT INTO effect_armour_class_ability (effect_id, ability_id) VALUES (?, ?)`,
    monkAc, wisAbility);
});
expect('the formula reads back with both abilities',
  db.prepare(`SELECT a.code AS ability
                FROM effect_armour_class_ability m JOIN ability a ON a.id = m.ability_id
               WHERE m.effect_id = ? ORDER BY a.code`).all(monkAc).map((row) => row.ability),
  ['DEX', 'WIS']);

const shieldAc = effectFor('shield-ac');
accepts('a flat AC bonus needs no ability', () =>
  ins(`INSERT INTO effect_armour_class (effect_id, kind, base_ac) VALUES (?, 'bonus', 5)`,
    shieldAc));
expect('the bonus stores its amount and the default gates',
  q(`SELECT kind, base_ac, requires_no_armour, requires_no_shield
       FROM effect_armour_class WHERE effect_id = ?`, shieldAc),
  { kind: 'bonus', base_ac: 5, requires_no_armour: 0, requires_no_shield: 0 });

const bladesongAc = effectFor('bladesong-ac');
accepts('an AC bonus may carry no flat part', () => {
  ins(`INSERT INTO effect_armour_class (effect_id, kind, base_ac) VALUES (?, 'bonus', 0)`,
    bladesongAc);
  expect('the zero bonus stores its amount',
    q(`SELECT kind, base_ac FROM effect_armour_class WHERE effect_id = ?`, bladesongAc),
    { kind: 'bonus', base_ac: 0 });
  ins(`DELETE FROM effect WHERE id = ?`, bladesongAc);
});

expectFail('an AC base of zero is refused', () =>
  ins(`INSERT INTO effect_armour_class (effect_id, kind, base_ac)
       VALUES (?, 'formula', 0)`, effectFor('ac-zero')));
expectFail('an unknown AC kind is refused', () =>
  ins(`INSERT INTO effect_armour_class (effect_id, kind, base_ac)
       VALUES (?, 'ward', 1)`, effectFor('ac-kind')));
expectFail('an AC formula cannot name one ability twice', () =>
  ins(`INSERT INTO effect_armour_class_ability (effect_id, ability_id) VALUES (?, ?)`,
    monkAc, dexAbility));

accepts('deleting the effect cascades its AC rows', () => {
  ins(`DELETE FROM effect WHERE id = ?`, monkAc);
  expect('no formula row remains', count('effect_armour_class', 'effect_id = ?', monkAc), 0);
  expect('no ability row remains',
    count('effect_armour_class_ability', 'effect_id = ?', monkAc), 0);
});

// ---- 035: a rest can recover a term and run a feature ----
accepts('a recovery can be a term sum (Sorcerous Restoration is half a level)', () =>
  ins(`INSERT INTO resource_recovery_term
         (resource_id, event, term_no, kind, class_id)
       VALUES (?, 'short_rest', 1, 'half_level', ?)`, ki, fighter));
expect('the recovery term reads back with its class',
  q(`SELECT kind, class_id FROM resource_recovery_term
      WHERE resource_id = ? AND event = 'short_rest'`, ki),
  { kind: 'half_level', class_id: fighter });
expectFail('a recovery term cannot be manual', () =>
  ins(`INSERT INTO resource_recovery_term (resource_id, event, term_no, kind)
       VALUES (?, 'long_rest', 1, 'manual')`, ki));

accepts('a feature action can run at a rest boundary', () =>
  ins(`UPDATE ability_action SET trigger = 'short_rest', once_per = 'long_rest' WHERE id = ?`,
    boltAction));
expect('the rest trigger reads back',
  q(`SELECT trigger, once_per FROM ability_action WHERE id = ?`, boltAction),
  { trigger: 'short_rest', once_per: 'long_rest' });
expectFail('an unknown rest trigger is rejected', () =>
  ins(`UPDATE ability_action SET trigger = 'dawn' WHERE id = ?`, boltAction));

accepts('a step amount can be a term', () =>
  ins(`INSERT INTO ability_action_step
         (action_id, step_no, kind, amount_kind, amount_class_id)
       VALUES (?, 4, 'regain', 'half_level', ?)`, boltAction, fighter));
expect('the step keeps its term',
  q(`SELECT amount_kind, amount_class_id FROM ability_action_step
      WHERE action_id = ? AND step_no = 4`, boltAction),
  { amount_kind: 'half_level', amount_class_id: fighter });

accepts('a once-per-rest action stores its rest generation', () =>
  ins(`INSERT INTO character_action_use
         (character_id, action_id, short_rest_generation, long_rest_generation)
       VALUES (?, ?, 1, 0)`, pc, boltAction));
expect('the action use reads back',
  q(`SELECT short_rest_generation, long_rest_generation FROM character_action_use
      WHERE character_id = ? AND action_id = ?`, pc, boltAction),
  { short_rest_generation: 1, long_rest_generation: 0 });
expectFail('an action use cannot name a missing action', () =>
  ins(`INSERT INTO character_action_use (character_id, action_id) VALUES (?, 999999)`, pc));

// ---- 036: an action restores spell slots ----
accepts('an action can restore half the Wizard level in slots', () =>
  ins(`INSERT INTO ability_action_slot_restore
         (action_id, pool, budget_kind, budget_class_id, budget_rounding, max_slot_level)
       VALUES (?, 'spellcasting', 'half_level', ?, 'up', 5)`, boltAction, fighter));
expect('the restore row reads back',
  q(`SELECT pool, budget_kind, budget_rounding, max_slot_level
       FROM ability_action_slot_restore WHERE action_id = ?`, boltAction),
  { pool: 'spellcasting', budget_kind: 'half_level', budget_rounding: 'up', max_slot_level: 5 });

ins(`INSERT INTO ability_action (source_id, slug, name, feature_id, activation)
     VALUES (?, 'restore-guard', 'Restore Guard', ?, 'manual')`,
  src, idOf('feature', 'proficiency-feature'));
const guardAction = idOf('ability_action', 'restore-guard');
expectFail('a half-level budget needs its class', () =>
  ins(`INSERT INTO ability_action_slot_restore (action_id, pool, budget_kind)
       VALUES (?, 'pact', 'half_level')`, guardAction));
expectFail('an unknown budget is rejected', () =>
  ins(`INSERT INTO ability_action_slot_restore
         (action_id, pool, budget_kind, budget_class_id)
       VALUES (?, 'pact', 'eighth', ?)`, guardAction, fighter));
expectFail('a slot cap outside 1..9 is rejected', () =>
  ins(`INSERT INTO ability_action_slot_restore
         (action_id, pool, budget_kind, max_slot_level)
       VALUES (?, 'pact', 'all', 10)`, guardAction));

accepts('deleting the action cascades its restore row', () => {
  ins(`DELETE FROM ability_action WHERE id = ?`, boltAction);
  expect('no restore row remains',
    count('ability_action_slot_restore', 'action_id = ?', boltAction), 0);
});

// ---- 037: a value grows with its owner ----
const alertModifier = q(`SELECT id FROM effect_roll_modifier WHERE effect_id = ?`, alertFx).id;
accepts('a roll modifier can carry breakpoints', () => {
  ins(`INSERT INTO effect_roll_modifier_by_level (modifier_id, owner_level, amount)
       VALUES (?, 1, 2), (?, 9, 3), (?, 16, 4)`,
    alertModifier, alertModifier, alertModifier);
});
expect('the breakpoints read back in level order',
  db.prepare(`SELECT owner_level, amount FROM effect_roll_modifier_by_level
               WHERE modifier_id = ? ORDER BY owner_level`).all(alertModifier),
  [{ owner_level: 1, amount: 2 }, { owner_level: 9, amount: 3 }, { owner_level: 16, amount: 4 }]);
expectFail('a breakpoint needs an amount or dice', () =>
  ins(`INSERT INTO effect_roll_modifier_by_level (modifier_id, owner_level)
       VALUES (?, 5)`, alertModifier));
expectFail('a breakpoint level is 1..20', () =>
  ins(`INSERT INTO effect_roll_modifier_by_level (modifier_id, owner_level, amount)
       VALUES (?, 21, 1)`, alertModifier));

const speedEffect = effectFor('speed-scaling');
accepts('a speed effect can carry breakpoints', () => {
  ins(`INSERT INTO effect_speed (effect_id, kind, speed_delta) VALUES (?, 'walk', 0)`, speedEffect);
  ins(`INSERT INTO effect_speed_by_level (effect_id, owner_level, speed_delta)
       VALUES (?, 2, 10), (?, 6, 15)`, speedEffect, speedEffect);
});
expect('the speed breakpoints read back',
  db.prepare(`SELECT owner_level, speed_delta FROM effect_speed_by_level
               WHERE effect_id = ? ORDER BY owner_level`).all(speedEffect),
  [{ owner_level: 2, speed_delta: 10 }, { owner_level: 6, speed_delta: 15 }]);

accepts('deleting the effect cascades its modifier breakpoints', () => {
  ins(`DELETE FROM effect WHERE id = ?`, alertFx);
  expect('no modifier rows remain',
    count('effect_roll_modifier', 'effect_id = ?', alertFx), 0);
  expect('no modifier breakpoint rows remain',
    db.prepare('SELECT COUNT(*) AS n FROM effect_roll_modifier_by_level WHERE modifier_id = ?')
      .get(alertModifier).n,
    0);
});
accepts('deleting the effect cascades its speed breakpoints', () => {
  ins(`DELETE FROM effect WHERE id = ?`, speedEffect);
  expect('no speed breakpoint rows remain',
    count('effect_speed_by_level', 'effect_id = ?', speedEffect), 0);
});

// ---- 038: a rider fires once per turn or rest ----
const limitedModifier = q(`SELECT id FROM effect_roll_modifier WHERE effect_id = ?`,
  flatSaveEffect).id;
accepts('a roll modifier can be once per turn', () =>
  ins(`UPDATE effect_roll_modifier SET limit_kind = 'turn' WHERE id = ?`, limitedModifier));
expect('the limit reads back',
  q(`SELECT limit_kind FROM effect_roll_modifier WHERE id = ?`, limitedModifier).limit_kind,
  'turn');
expectFail('an unknown rider limit is rejected', () =>
  ins(`UPDATE effect_roll_modifier SET limit_kind = 'hit' WHERE id = ?`, limitedModifier));

// ---- 039: a class can replace the unarmed die ----
ins(`INSERT INTO class (source_id, slug, name, hit_die, casting_progression)
     VALUES (?, 'martial-guard', 'Martial Guard', 10, 'none')`, src);
const guardClass = idOf('class', 'martial-guard');
accepts('a class can declare its unarmed die by level', () =>
  ins(`INSERT INTO class_martial_die (class_id, class_level, die_sides)
       VALUES (?, 1, 6), (?, 5, 8)`, guardClass, guardClass));
expect('the die table reads back in level order',
  db.prepare(`SELECT class_level, die_sides FROM class_martial_die
               WHERE class_id = ? ORDER BY class_level`).all(guardClass),
  [{ class_level: 1, die_sides: 6 }, { class_level: 5, die_sides: 8 }]);
expectFail('a die outside the allowed faces is rejected', () =>
  ins(`INSERT INTO class_martial_die (class_id, class_level, die_sides)
       VALUES (?, 2, 7)`, guardClass));

accepts('deleting the class cascades its die rows', () => {
  ins(`DELETE FROM class WHERE id = ?`, guardClass);
  expect('no die row remains', count('class_martial_die', 'class_id = ?', guardClass), 0);
});

// ---- 040: a heal step can add a value beside its dice ----
ins(`INSERT INTO ability_action (source_id, slug, name, feature_id, activation)
     VALUES (?, 'second-wind-guard', 'Second Wind Guard', ?, 'bonus_action')`,
  src, idOf('feature', 'proficiency-feature'));
const healAction = idOf('ability_action', 'second-wind-guard');
ins(`INSERT INTO ability_action_step (action_id, step_no, kind, text)
     VALUES (?, 1, 'heal', '1d10')`, healAction);
ins(`INSERT INTO ability_action_step (action_id, step_no, kind)
     VALUES (?, 2, 'heal')`, healAction);
const healStep = q(`SELECT id FROM ability_action_step
                     WHERE action_id = ? AND step_no = 1`, healAction).id;
const guardStep = q(`SELECT id FROM ability_action_step
                      WHERE action_id = ? AND step_no = 2`, healAction).id;
accepts('a heal step can add a class level', () =>
  ins(`INSERT INTO ability_action_step_bonus (step_id, kind, class_id)
       VALUES (?, 'class_level', ?)`, healStep, fighter));
expect('the step bonus reads back',
  q(`SELECT kind, class_id FROM ability_action_step_bonus WHERE step_id = ?`, healStep),
  { kind: 'class_level', class_id: fighter });
expectFail('a class-level bonus needs its class', () =>
  ins(`INSERT INTO ability_action_step_bonus (step_id, kind)
       VALUES (?, 'class_level')`, guardStep));
expectFail('a constant bonus needs its amount', () =>
  ins(`INSERT INTO ability_action_step_bonus (step_id, kind)
       VALUES (?, 'constant')`, guardStep));

accepts('deleting the action cascades its step bonus', () => {
  ins(`DELETE FROM ability_action WHERE id = ?`, healAction);
  expect('no step bonus remains',
    count('ability_action_step_bonus', 'step_id = ?', healStep), 0);
});

// ---- 041: a timed resistance and a granted save ----
const defense = effectFor('rage-defense');
const bludgeoningType = q(`SELECT id FROM damage_type WHERE slug = 'bludgeoning'`).id;
const piercingType = q(`SELECT id FROM damage_type WHERE slug = 'piercing'`).id;
accepts('an effect can resist damage types', () => {
  ins(`INSERT INTO effect_damage_modifier (effect_id, damage_type_id, relation)
       VALUES (?, ?, 'resistant'), (?, ?, 'resistant')`,
    defense, bludgeoningType, defense, piercingType);
});
expect('the resistances read back',
  db.prepare(`SELECT dt.slug AS damage_type, m.relation
                FROM effect_damage_modifier m
                JOIN damage_type dt ON dt.id = m.damage_type_id
               WHERE m.effect_id = ? ORDER BY dt.slug`).all(defense),
  [{ damage_type: 'bludgeoning', relation: 'resistant' },
    { damage_type: 'piercing', relation: 'resistant' }]);
expectFail('an unknown damage relation is rejected', () =>
  ins(`INSERT INTO effect_damage_modifier (effect_id, damage_type_id, relation)
       VALUES (?, ?, 'weak')`, defense, bludgeoningType));
expectFail('the same resistance twice is rejected', () =>
  ins(`INSERT INTO effect_damage_modifier (effect_id, damage_type_id, relation)
       VALUES (?, ?, 'resistant')`, defense, bludgeoningType));

accepts('an effect can grant saving throw proficiency', () =>
  ins(`INSERT INTO effect_save_proficiency (effect_id, ability_id) VALUES (?, ?)`,
    defense, wisAbility));
expect('the save proficiency reads back',
  q(`SELECT a.code AS ability FROM effect_save_proficiency m
       JOIN ability a ON a.id = m.ability_id WHERE m.effect_id = ?`, defense).ability,
  'WIS');
expectFail('the same save proficiency twice is rejected', () =>
  ins(`INSERT INTO effect_save_proficiency (effect_id, ability_id) VALUES (?, ?)`,
    defense, wisAbility));

accepts('deleting the effect cascades its defenses', () => {
  ins(`DELETE FROM effect WHERE id = ?`, defense);
  expect('no damage modifier remains',
    count('effect_damage_modifier', 'effect_id = ?', defense), 0);
  expect('no save proficiency remains',
    count('effect_save_proficiency', 'effect_id = ?', defense), 0);
});

// ---- 042: a reaction mitigates or rerolls ----
// A mitigation is one row per action, so the button and its rule stay one
// content row. A reroll names the base of its bonus, which is what lets the
// sheet read the Fighter level without a branch on the feature.
const reactionFeature = idOf('feature', 'proficiency-feature');
const reactionAction = (() => {
  ins(`INSERT INTO ability_action (source_id, slug, name, feature_id, activation)
       VALUES (?, 'uncanny-guard', 'Uncanny Guard', ?, 'reaction')`,
    src, reactionFeature);
  return idOf('ability_action', 'uncanny-guard');
})();
accepts('a reaction can halve the damage of a hit (Uncanny Dodge)', () =>
  ins(`INSERT INTO ability_action_mitigation (action_id, trigger, operation)
       VALUES (?, 'hit', 'half')`, reactionAction));
expect('the halving row reads back with its defaults',
  q(`SELECT trigger, operation, dice, ability_id, class_id, multiplier
       FROM ability_action_mitigation WHERE action_id = ?`, reactionAction),
  { trigger: 'hit', operation: 'half', dice: null, ability_id: null, class_id: null, multiplier: 1 });
expectFail('an action cannot carry two mitigation rows', () =>
  ins(`INSERT INTO ability_action_mitigation (action_id, trigger, operation)
       VALUES (?, 'damage', 'half')`, reactionAction));
expectFail('an unknown mitigation trigger is rejected', () =>
  ins(`UPDATE ability_action_mitigation SET trigger = 'miss' WHERE action_id = ?`,
    reactionAction));
expectFail('an unknown mitigation operation is rejected', () =>
  ins(`UPDATE ability_action_mitigation SET operation = 'double' WHERE action_id = ?`,
    reactionAction));

const fallAction = (() => {
  ins(`INSERT INTO ability_action (source_id, slug, name, feature_id, activation)
       VALUES (?, 'slow-fall-guard', 'Slow Fall Guard', ?, 'reaction')`,
    src, reactionFeature);
  return idOf('ability_action', 'slow-fall-guard');
})();
accepts('a reduction can scale its class level (Slow Fall)', () =>
  ins(`INSERT INTO ability_action_mitigation
         (action_id, trigger, operation, class_id, multiplier)
       VALUES (?, 'fall', 'reduce', ?, 5)`, fallAction, fighter));
expect('the fall reduction reads back five times the class level',
  q(`SELECT trigger, operation, class_id, multiplier
       FROM ability_action_mitigation WHERE action_id = ?`, fallAction),
  { trigger: 'fall', operation: 'reduce', class_id: fighter, multiplier: 5 });
expectFail('a mitigation multiplier of zero is rejected', () =>
  ins(`UPDATE ability_action_mitigation SET multiplier = 0 WHERE action_id = ?`, fallAction));

const rerollAction = (() => {
  ins(`INSERT INTO ability_action (source_id, slug, name, feature_id, activation)
       VALUES (?, 'indomitable-guard', 'Indomitable Guard', ?, 'reaction')`,
    src, reactionFeature);
  return idOf('ability_action', 'indomitable-guard');
})();
accepts('a reroll carries the Fighter level (Indomitable)', () =>
  ins(`INSERT INTO ability_action_reroll (action_id, trigger, bonus_kind, class_id)
       VALUES (?, 'save_failed', 'class_level', ?)`, rerollAction, fighter));
expect('the reroll reads back with its class',
  q(`SELECT trigger, bonus_kind, amount, class_id
       FROM ability_action_reroll WHERE action_id = ?`, rerollAction),
  { trigger: 'save_failed', bonus_kind: 'class_level', amount: null, class_id: fighter });
expectFail('a constant reroll needs its amount', () =>
  ins(`UPDATE ability_action_reroll SET bonus_kind = 'constant' WHERE action_id = ?`,
    rerollAction));
expectFail('an ability reroll needs its ability', () =>
  ins(`UPDATE ability_action_reroll SET bonus_kind = 'ability_modifier' WHERE action_id = ?`,
    rerollAction));
expectFail('a class-level reroll needs its class', () =>
  ins(`UPDATE ability_action_reroll
         SET bonus_kind = 'class_level', class_id = NULL WHERE action_id = ?`,
    rerollAction));
expectFail('an unknown reroll trigger is rejected', () =>
  ins(`UPDATE ability_action_reroll SET trigger = 'hit' WHERE action_id = ?`,
    rerollAction));
expectFail('an action cannot carry two reroll rows', () =>
  ins(`INSERT INTO ability_action_reroll (action_id, trigger, bonus_kind, class_id)
       VALUES (?, 'save_failed', 'class_level', ?)`, rerollAction, fighter));

accepts('deleting the action cascades its reaction rows', () => {
  ins(`DELETE FROM ability_action WHERE id IN (?, ?, ?)`,
    reactionAction, fallAction, rerollAction);
  expect('the mitigation rows went with their action',
    count('ability_action_mitigation', 'action_id IN (?, ?, ?)',
      reactionAction, fallAction, rerollAction),
    0);
  expect('the reroll row went with its action',
    count('ability_action_reroll', 'action_id IN (?, ?, ?)',
      reactionAction, fallAction, rerollAction),
    0);
});

// ---- 043: an effect moves an action or adds one ----
// Cunning Action turns Dash into a Bonus Action; Action Surge adds one action
// for the turn. The action name is a closed list, so a typo cannot ride a
// typo'd string onto the sheet.
const economy = effectFor('action-economy');
accepts('an effect can move Dash to a Bonus Action (Cunning Action)', () =>
  ins(`INSERT INTO effect_action_override (effect_id, action, activation)
       VALUES (?, 'dash', 'bonus_action')`, economy));
expect('the override reads back',
  q(`SELECT action, activation FROM effect_action_override WHERE effect_id = ?`, economy),
  { action: 'dash', activation: 'bonus_action' });
expectFail('an effect cannot move the same action twice', () =>
  ins(`INSERT INTO effect_action_override (effect_id, action, activation)
       VALUES (?, 'dash', 'action')`, economy));
expectFail('an override must name a standard action', () =>
  ins(`INSERT INTO effect_action_override (effect_id, action, activation)
       VALUES (?, 'cast-a-spell', 'bonus_action')`, economy));
expectFail('an unknown override activation is rejected', () =>
  ins(`INSERT INTO effect_action_override (effect_id, action, activation)
       VALUES (?, 'disengage', 'manual')`, economy));

accepts('an effect can grant one extra action (Action Surge)', () =>
  ins(`INSERT INTO effect_extra_action (effect_id, amount) VALUES (?, 1)`, economy));
expect('the extra action reads back',
  q('SELECT amount FROM effect_extra_action WHERE effect_id = ?', economy).amount, 1);
expectFail('an extra action must be at least one', () =>
  ins(`INSERT INTO effect_extra_action (effect_id, amount) VALUES (?, 0)`,
    effectFor('extra-action-guard')));
expectFail('an effect grants one extra-action row, not two', () =>
  ins(`INSERT INTO effect_extra_action (effect_id, amount) VALUES (?, 2)`, economy));

accepts('deleting the effect cascades its action economy rows', () => {
  ins(`DELETE FROM effect WHERE id = ?`, economy);
  expect('no override remains',
    count('effect_action_override', 'effect_id = ?', economy), 0);
  expect('no extra action remains',
    count('effect_extra_action', 'effect_id = ?', economy), 0);
});

// ---- 044: speed kinds and one sense table ----
// A movement mode names the Speed it adds to, so Roving's Climb and Swim can
// live on one effect. Every sense, darkvision included, is a range in feet.
const moves = effectFor('movement-modes');
accepts('an effect can carry a walk and a fly speed', () => {
  ins(`INSERT INTO effect_speed (effect_id, kind, speed_delta)
       VALUES (?, 'walk', 0), (?, 'fly', 0)`, moves, moves);
});
expect('both movement modes read back',
  db.prepare(`SELECT kind, speed_delta FROM effect_speed
               WHERE effect_id = ? ORDER BY kind`).all(moves),
  [{ kind: 'fly', speed_delta: 0 }, { kind: 'walk', speed_delta: 0 }]);
expectFail('an unknown movement mode is rejected', () =>
  ins(`INSERT INTO effect_speed (effect_id, kind, speed_delta)
       VALUES (?, 'burrow', 10)`, moves));

accepts('an effect can carry a sense with its range', () =>
  ins(`INSERT INTO effect_sense (effect_id, kind, range_feet)
       VALUES (?, 'blindsight', 30)`, moves));
expect('the sense reads back',
  q('SELECT kind, range_feet FROM effect_sense WHERE effect_id = ?', moves),
  { kind: 'blindsight', range_feet: 30 });
expectFail('an unknown sense is rejected', () =>
  ins(`INSERT INTO effect_sense (effect_id, kind, range_feet)
       VALUES (?, 'telepathy', 30)`, moves));
expectFail('a sense range must be positive', () =>
  ins(`INSERT INTO effect_sense (effect_id, kind, range_feet)
       VALUES (?, 'truesight', 0)`, moves));

accepts('deleting the effect cascades its speeds and senses', () => {
  ins(`DELETE FROM effect WHERE id = ?`, moves);
  expect('no speed rows remain', count('effect_speed', 'effect_id = ?', moves), 0);
  expect('no sense rows remain', count('effect_sense', 'effect_id = ?', moves), 0);
});

// The backfill: a database written before 044 has one walk speed per effect and
// a darkvision row. Running 044 must keep both, under the new names.
const before044 = sources.findIndex((entry) => entry.name.startsWith('044_'));
const oldMoves = new DatabaseSync(':memory:');
oldMoves.exec('PRAGMA foreign_keys = ON');
for (const migration of sources.slice(0, before044)) oldMoves.exec(migration.sql);
oldMoves.prepare(`INSERT INTO source (slug, name, version)
                  VALUES ('old-moves', 'Old Moves', '1')`).run();
const oldSource = oldMoves.prepare(`SELECT id FROM source WHERE slug = 'old-moves'`).get().id;
oldMoves.prepare(`INSERT INTO effect (source_id, slug, name)
                  VALUES (?, 'old-speed', 'Old Speed')`).run(oldSource);
const oldEffect = oldMoves.prepare(`SELECT id FROM effect WHERE slug = 'old-speed'`).get().id;
oldMoves.prepare(`INSERT INTO effect_speed (effect_id, speed_delta) VALUES (?, 10)`).run(oldEffect);
oldMoves.prepare(`INSERT INTO effect_darkvision (effect_id, range_feet) VALUES (?, 60)`).run(oldEffect);
oldMoves.exec(sources[before044].sql);
expect('044 backfills every old speed row as walk',
  oldMoves.prepare(`SELECT kind, speed_delta FROM effect_speed WHERE effect_id = ?`).get(oldEffect),
  { kind: 'walk', speed_delta: 10 });
expect('044 moves old darkvision into effect_sense',
  oldMoves.prepare(`SELECT kind, range_feet FROM effect_sense WHERE effect_id = ?`).get(oldEffect),
  { kind: 'darkvision', range_feet: 60 });
oldMoves.close();

// ---- 045: a choice names its spell pool and level band ----
ins(`INSERT INTO feature (source_id, slug, name, description, level, class_id)
     VALUES (?, 'pool-feature', 'Pool Feature', 'x', 1, ?)`, src, fighter);
const poolFeature = idOf('feature', 'pool-feature');
accepts('a choice can name its spell pool and level band', () =>
  ins(`INSERT INTO feature_choice
         (feature_id, choice_key, kind, choose, pool_kind, min_spell_level, max_spell_level)
       VALUES (?, 'mastery-1', 'spell', 1, 'spellbook', 1, 1)`, poolFeature));
expect('the choice pool reads back',
  q(`SELECT pool_kind, min_spell_level, max_spell_level FROM feature_choice
      WHERE feature_id = ?`, poolFeature),
  { pool_kind: 'spellbook', min_spell_level: 1, max_spell_level: 1 });
expectFail('an unknown choice pool is rejected', () =>
  ins(`INSERT INTO feature_choice (feature_id, choice_key, kind, pool_kind)
       VALUES (?, 'pool-bad', 'spell', 'any_class')`, poolFeature));
expectFail('a spell level outside 0..9 is rejected', () =>
  ins(`INSERT INTO feature_choice (feature_id, choice_key, kind, min_spell_level)
       VALUES (?, 'level-bad', 'spell', 10)`, poolFeature));

accepts('deleting the feature cascades its choices', () => {
  ins(`DELETE FROM feature WHERE id = ?`, poolFeature);
  expect('no choice remains', count('feature_choice', 'feature_id = ?', poolFeature), 0);
});

// ---- 046/047: a choice crosses classes; a feature's picks cost no slot ----
ins(`INSERT INTO feature (source_id, slug, name, description, level, class_id)
     VALUES (?, 'cross-feature', 'Cross Feature', 'x', 10, ?)`, src, fighter);
const crossFeature = idOf('feature', 'cross-feature');
accepts('a choice can cross class lists', () =>
  ins(`INSERT INTO feature_choice
         (feature_id, choice_key, kind, choose, pool_kind, pool_any_class)
       VALUES (?, 'secrets', 'spell', 2, 'class_spell', 1)`, crossFeature));
expect('the cross-class flag reads back',
  q(`SELECT pool_kind, pool_any_class FROM feature_choice WHERE feature_id = ?`, crossFeature),
  { pool_kind: 'class_spell', pool_any_class: 1 });
expectFail('the cross-class flag is a boolean', () =>
  ins(`INSERT INTO feature_choice (feature_id, choice_key, kind, pool_any_class)
       VALUES (?, 'bad-flag', 'spell', 2)`, crossFeature));

accepts('a feature can make its picked spells free', () =>
  ins(`UPDATE feature SET free_cast = 'at_will' WHERE id = ?`, crossFeature));
expect('the free-cast rule reads back',
  q(`SELECT free_cast FROM feature WHERE id = ?`, crossFeature).free_cast, 'at_will');
expectFail('an unknown free-cast rule is rejected', () =>
  ins(`UPDATE feature SET free_cast = 'always' WHERE id = ?`, crossFeature));

accepts('deleting the feature cascades the cross-class choice', () => {
  ins(`DELETE FROM feature WHERE id = ?`, crossFeature);
  expect('no choice remains', count('feature_choice', 'feature_id = ?', crossFeature), 0);
});

// ---- 048: a class prepares from another class list from a level ----
ins(`INSERT INTO class (source_id, slug, name, hit_die, casting_progression)
     VALUES (?, 'pool-test', 'Pool Test', 8, 'none')`, src);
const poolClass = idOf('class', 'pool-test');
accepts('a class can prepare from another class list', () =>
  ins(`INSERT INTO class_prepared_pool (class_id, class_level, pool_class_id)
       VALUES (?, 10, ?)`, fighter, poolClass));
expect('the prepared pool reads back',
  q(`SELECT class_level, pool_class_id FROM class_prepared_pool WHERE class_id = ?`, fighter),
  { class_level: 10, pool_class_id: poolClass });
expectFail('a class cannot pool its own list', () =>
  ins(`INSERT INTO class_prepared_pool (class_id, class_level, pool_class_id)
       VALUES (?, 10, ?)`, fighter, fighter));
expectFail('a class level outside 1..20 is rejected', () =>
  ins(`INSERT INTO class_prepared_pool (class_id, class_level, pool_class_id)
       VALUES (?, 21, ?)`, fighter, poolClass));
accepts('deleting the pool class cascades the row', () => {
  ins(`DELETE FROM class WHERE id = ?`, poolClass);
  expect('no pool row remains', count('class_prepared_pool', 'pool_class_id = ?', poolClass), 0);
});

// ---- 049/050: a metamagic option and a fixed free cast ----
ins(`INSERT INTO metamagic (source_id, slug, name, description, cost)
     VALUES (?, 'quickened', 'Quickened', 'x', 2)`, src);
const quickened = idOf('metamagic', 'quickened');
expect('a metamagic option keeps its point cost',
  q(`SELECT cost FROM metamagic WHERE id = ?`, quickened).cost, 2);
expectFail('a negative metamagic cost is rejected', () =>
  ins(`INSERT INTO metamagic (source_id, slug, name, cost)
       VALUES (?, 'bad-cost', 'Bad', -1)`, src));
accepts('a metamagic effect is JSON', () =>
  ins(`UPDATE metamagic SET effect_json = '{"activation":"bonus_action"}' WHERE id = ?`,
    quickened));
expect('the effect reads back',
  q(`SELECT effect_json FROM metamagic WHERE id = ?`, quickened).effect_json,
  '{"activation":"bonus_action"}');
expectFail('a malformed metamagic effect is rejected', () =>
  ins(`UPDATE metamagic SET effect_json = '{' WHERE id = ?`, quickened));

ins(`INSERT INTO feature (source_id, slug, name, description, level, class_id)
     VALUES (?, 'meta-feature', 'Meta Feature', 'x', 2, ?)`, src, fighter);
const metaFeature = idOf('feature', 'meta-feature');
db.exec("INSERT OR IGNORE INTO feature_choice_kind (code, description) VALUES ('metamagic', 'x')");
ins(`INSERT INTO feature_choice (feature_id, choice_key, kind, choose)
     VALUES (?, 'metamagic', 'metamagic', 2)`, metaFeature);
const metaChoice = q(`SELECT id FROM feature_choice WHERE feature_id = ?`, metaFeature).id;
accepts('a choice option can name a metamagic option', () =>
  ins(`INSERT INTO feature_choice_option (choice_id, option_no, metamagic_id)
       VALUES (?, 1, ?)`, metaChoice, quickened));
expect('the option reads back',
  q(`SELECT metamagic_id FROM feature_choice_option
      WHERE choice_id = ? AND option_no = 1`, metaChoice).metamagic_id,
  quickened);
expectFail('an option cannot name two payloads', () =>
  ins(`INSERT INTO feature_choice_option (choice_id, option_no, metamagic_id, option_text)
       VALUES (?, 2, ?, 'x')`, metaChoice, quickened));
accepts('deleting the metamagic cascades the option', () => {
  ins(`DELETE FROM metamagic WHERE id = ?`, quickened);
  expect('no option remains', count('feature_choice_option', 'choice_id = ?', metaChoice), 0);
});

ins(`INSERT INTO feature (source_id, slug, name, description, level, class_id)
     VALUES (?, 'free-feature', 'Free Feature', 'x', 2, ?)`, src, fighter);
const freeFeature = idOf('feature', 'free-feature');
ins(`INSERT INTO spell
       (source_id, slug, name, spell_level, school, casting_time, spell_range, duration)
     VALUES (?, 'free-smite', 'Free Smite', 1, 'evocation', '1 action', 'Self', 'Instantaneous')`,
  src);
const freeSpell = idOf('spell', 'free-smite');
accepts('a feature can cast a fixed spell without a slot', () =>
  ins(`INSERT INTO spell_free_cast (feature_id, spell_id, interval)
       VALUES (?, ?, 'long_rest')`, freeFeature, freeSpell));
expect('the free cast keeps its rest boundary',
  q(`SELECT interval FROM spell_free_cast WHERE feature_id = ?`, freeFeature).interval,
  'long_rest');
expectFail('an unknown free-cast interval is rejected', () =>
  ins(`INSERT INTO spell_free_cast (feature_id, spell_id, interval)
       VALUES (?, ?, 'turn')`, freeFeature, freeSpell));
accepts('deleting the feature cascades the free cast', () => {
  ins(`DELETE FROM feature WHERE id = ?`, freeFeature);
  expect('no free cast remains', count('spell_free_cast', 'feature_id = ?', freeFeature), 0);
});

// ---- 052: a free cast tracks a one-use pool ----
ins(`INSERT INTO resource (source_id, slug, name) VALUES (?, 'free-pool', 'Free Pool')`, src);
const freePool = idOf('resource', 'free-pool');
ins(`INSERT INTO feature (source_id, slug, name, description, level, class_id)
     VALUES (?, 'free-use-feature', 'Free Use Feature', 'x', 2, ?)`, src, fighter);
const freeUseFeature = idOf('feature', 'free-use-feature');
accepts('a feature can name the pool for its free cast', () =>
  ins(`INSERT INTO feature_free_cast_resource (feature_id, resource_id)
       VALUES (?, ?)`, freeUseFeature, freePool));
expect('the free-cast pool reads back',
  q(`SELECT resource_id FROM feature_free_cast_resource WHERE feature_id = ?`, freeUseFeature)
    .resource_id,
  freePool);
accepts('deleting the pool cascades the free-cast link', () => {
  ins(`DELETE FROM resource WHERE id = ?`, freePool);
  expect('no link remains', count('feature_free_cast_resource', 'feature_id = ?', freeUseFeature), 0);
});

// Channel Divinity: 2 uses, +1 on a short rest, +1 more at Paladin 11.
const cd = idOf('effect', 'channel-divinity');
ins(`INSERT INTO effect_recharge (effect_id, interval, uses_max, short_rest_returns) VALUES (?, 'long_rest', 2, 1)`, cd);
ins(`INSERT INTO effect_recharge_level_bonus (effect_id, class_level, uses_bonus) VALUES (?, 11, 1)`, cd);
ins(`INSERT INTO character_effect_uses (character_id, effect_id, uses_spent, long_rest_generation) VALUES (?, ?, 1, 0)`, pc, cd);

// effective_max = uses_max + bonuses at or below the character's level
const capAt = (lvl) =>
  db
    .prepare(
      `SELECT (SELECT uses_max FROM effect_recharge WHERE effect_id = ?)
            + COALESCE((SELECT SUM(uses_bonus) FROM effect_recharge_level_bonus
                        WHERE effect_id = ? AND class_level <= ?), 0) AS max_uses`,
    )
    .get(cd, cd, lvl).max_uses;
expect('recharge cap is level-dependent: 2 at Paladin 10, 3 at 11', `${capAt(10)} then ${capAt(11)}`, '2 then 3');

ins(`INSERT INTO effect (source_id, slug, name, base_value) VALUES (?, 'darkvision', 'Darkvision', 0)`, src);
ins(`INSERT INTO language (slug, name) VALUES ('giant', 'Giant')`);
ins(`INSERT INTO class (source_id, slug, name, hit_die, casting_progression) VALUES (?, 'warlock', 'Warlock', 8, 'pact')`, src);

// Spending, then a long rest. The row is never updated; the generation moves.
const spentBefore = q('SELECT uses_spent FROM character_effect_uses WHERE character_id = ? AND effect_id = ?', pc, cd).uses_spent;
ins('UPDATE player_character SET long_rest_count = long_rest_count + 1 WHERE id = ?', pc);
expect('long rest refreshed uses by moving the counter, updating no spend row',
  `spent=${spentBefore} gen=${q('SELECT long_rest_count FROM player_character WHERE id = ?', pc).long_rest_count} stored=${q('SELECT long_rest_generation FROM character_effect_uses WHERE character_id = ? AND effect_id = ?', pc, cd).long_rest_generation}`,
  'spent=1 gen=1 stored=0');

// Short-rest recharge reads the SHORT generation, not the long one.
ins(`UPDATE player_character SET short_rest_count = 1 WHERE id = ?`, pc);
expect('short-rest generation tracked separately from long-rest',
  q('SELECT short_rest_generation FROM character_effect_uses WHERE character_id = ? AND effect_id = ?', pc, cd).short_rest_generation,
  0);

const dv = idOf('effect', 'darkvision');
accepts('darkvision range recorded', () =>
  ins(`INSERT INTO effect_sense (effect_id, kind, range_feet) VALUES (?, 'darkvision', 120)`, dv));
expect('the darkvision range is 120', q(`SELECT range_feet FROM effect_sense WHERE effect_id = ?`, dv).range_feet, 120);

const giant = idOf('language', 'giant');
accepts('language grant recorded', () =>
  ins(`INSERT INTO effect_language (effect_id, language_id) VALUES (?, ?)`, dv, giant));

const finesse = q(`SELECT id FROM weapon_property WHERE code = 'finesse'`).id;
accepts('weapon property grant recorded', () =>
  ins(`INSERT INTO effect_weapon_property (effect_id, property_id) VALUES (?, ?)`, dv, finesse));

const poisoned = idOf('condition', 'poisoned');
accepts('condition immunity recorded', () =>
  ins(`INSERT INTO effect_condition_modifier (effect_id, condition_id, relation) VALUES (?, ?, 'immune')`, dv, poisoned));

accepts('crit threshold recorded', () =>
  ins(`INSERT INTO effect_crit (effect_id, threshold) VALUES (?, 19)`, dv));
expect('the crit threshold is 19', q('SELECT threshold FROM effect_crit WHERE effect_id = ?', dv).threshold, 19);

accepts('size change recorded', () =>
  ins(`INSERT INTO effect_size (effect_id, size) VALUES (?, 'large')`, dv));
expect('the size is large', q('SELECT size FROM effect_size WHERE effect_id = ?', dv).size, 'large');

expectFail('invalid crit threshold rejected', () =>
  ins(`INSERT INTO effect_crit (effect_id, threshold) VALUES (?, 25)`, dv));

// ---- Spell slot spends ----
const warlock = idOf('class', 'warlock');
accepts('Warlock Pact Magic recovers on a short rest', () =>
  ins(`INSERT INTO class_slot_recovery (class_id, interval) VALUES (?, 'short_rest')`, warlock));

// Both generation columns exist so the read can pick the right one.
ins(`INSERT INTO character_class (character_id, class_id, level) VALUES (?, ?, 2)`, pc, warlock);
ins(`INSERT INTO character_spell_slot_spends (character_id, pool, slot_level, spent, short_rest_generation) VALUES (?, 'pact', 1, 1, 0)`, pc);
const wlkRow = q('SELECT * FROM character_spell_slot_spends WHERE character_id = ? AND pool = ?', pc, 'pact');
expect('spell slot spends carry both rest generations',
  `short=${wlkRow.short_rest_generation} long=${wlkRow.long_rest_generation}`,
  'short=0 long=0');

ins('UPDATE player_character SET short_rest_count = short_rest_count + 1 WHERE id = ?', pc);
expect('a short rest refreshes Warlock slots by moving the counter only',
  q('SELECT short_rest_generation FROM character_spell_slot_spends WHERE character_id = ? AND pool = ?', pc, 'pact').short_rest_generation,
  0);

expectFail('negative slot spend rejected', () =>
  ins(`INSERT INTO character_spell_slot_spends (character_id, pool, slot_level, spent) VALUES (?, 'pact', 2, -1)`, pc));

// ---- Delete policy ----
// The whole character subtree, not just its root row. Counting player_character
// alone is the blind spot that let both content -> character CASCADEs survive
// review: a cascaded spend or condition row does not change that count, so the
// character "survived" while its state had been eaten. cols already holds every
// table's columns, so a new character table is counted without editing this.
const subtree = (characterId) => {
  let n = 0;
  for (const [t, c] of cols) {
    if (c.has('character_id')) {
      n += db.prepare(`SELECT COUNT(*) AS n FROM "${t}" WHERE character_id = ?`).get(characterId).n;
    }
  }
  return n;
};

// character_effect_uses was the pre-existing violation: effect was always
// pack-owned, so removing a pack discarded a character's uses_spent and both
// rest-generation counters. The character survived; their spends reset to full.
const spendBefore = count('character_effect_uses', 'effect_id = ?', cd);
expectFail('deleting an in-use effect is refused', () =>
  ins(`DELETE FROM effect WHERE id = ?`, cd));
expect('deleting an in-use effect is refused; its spend rows survive',
  count('character_effect_uses', 'effect_id = ?', cd), spendBefore);

// character_condition was only reachable once a pack could own a condition.
// It had been CASCADE all along, unreachable, which is why nobody noticed.
ins(`INSERT INTO condition (source_id, slug, name) VALUES (?, 'marked', 'Marked')`, src);
const marked = idOf('condition', 'marked');
ins(`INSERT INTO character_condition (character_id, condition_id) VALUES (?, ?)`, pc, marked);
const condBefore = count('character_condition', 'character_id = ?', pc);
expectFail('deleting an in-use pack condition is refused', () =>
  ins(`DELETE FROM condition WHERE id = ?`, marked));
expect('deleting an in-use condition is refused; the character keeps it',
  count('character_condition', 'character_id = ?', pc), condBefore);

const rowsBefore = subtree(pc);
expectFail('deleting an in-use pack is refused', () =>
  ins(`DELETE FROM source WHERE id = ?`, src));
expect(`deleting an in-use pack is refused; character and all ${rowsBefore} of its rows survive`,
  `${count('player_character')} character, ${subtree(pc)} rows`, `1 character, ${rowsBefore} rows`);

// ---- 025: one undo step per level-up ----
expect('character_level_step has the level-up columns',
  [...cols.get('character_level_step')].sort(),
  ['character_id', 'class_ref', 'created_at', 'from_level', 'id', 'snapshot', 'to_level'].sort());
const levelSnapshot = JSON.stringify({ name: 'Thia', classes: [{ class: 'fighter', level: 1 }] });
accepts('a level step round-trips', () =>
  ins(`INSERT INTO character_level_step
         (character_id, class_ref, from_level, to_level, snapshot, created_at)
       VALUES (?, 'my-homebrew/fighter', 1, 2, ?, '2026-01-01T00:00:00Z')`,
    pc, levelSnapshot));
expect('the level step stores its class and snapshot',
  q('SELECT class_ref, from_level, to_level, snapshot FROM character_level_step WHERE character_id = ?', pc),
  { class_ref: 'my-homebrew/fighter', from_level: 1, to_level: 2, snapshot: levelSnapshot });

// ---- 026: a magic item is declared, not guessed ----
// The inventory puts magic items first. The flag is content, so a pack that
// omits it stays mundane and an attunement requirement is not the definition.
expect('item carries an explicit magic flag', columnsOf('item').includes('is_magical_item'), true);
ins(`INSERT INTO item (source_id, slug, name) VALUES (?, 'mundane-rope', 'Rope')`, src);
expect('an item without the flag is mundane',
  q(`SELECT is_magical_item FROM item WHERE slug = 'mundane-rope'`).is_magical_item, 0);
ins(`INSERT INTO item (source_id, slug, name, is_magical_item) VALUES (?, 'magic-rope', 'Rope of Climbing', 1)`, src);
expect('a declared magic item reads back as magic',
  q(`SELECT is_magical_item FROM item WHERE slug = 'magic-rope'`).is_magical_item, 1);
expectFail('the magic flag is a boolean, not a number', () =>
  ins(`INSERT INTO item (source_id, slug, name, is_magical_item) VALUES (?, 'cursed-rope', 'Cursed Rope', 2)`, src));

// ---- 027: the log stores what it means, not only its wording ----
// A row is written once, so a language switch afterwards must still change it:
// the key and its placeholders travel with the fallback label. A row from
// before 027 has neither and keeps its label. values_json is checked by SQLite
// so no reader has to sniff it.
expect('character_roll_log carries the message columns',
  columnsOf('character_roll_log').filter((c) => c === 'message_key' || c === 'values_json').sort(),
  ['message_key', 'values_json']);
ins(`INSERT INTO character_roll_log (character_id, label, kind) VALUES (?, 'Attack', 'attack')`, pc);
const legacyLog = q(`SELECT label, message_key, values_json FROM character_roll_log
                      WHERE character_id = ? ORDER BY id DESC LIMIT 1`, pc);
expect('a legacy row keeps its label and no message',
  `${legacyLog.label} / ${legacyLog.message_key} / ${legacyLog.values_json}`,
  'Attack / null / null');
ins(`INSERT INTO character_roll_log (character_id, label, kind, message_key, values_json)
     VALUES (?, 'Damage: 3', 'other', 'sheet.log.damage', '{"amount":3}')`, pc);
const keyedLog = q(`SELECT message_key, values_json FROM character_roll_log
                     WHERE character_id = ? ORDER BY id DESC LIMIT 1`, pc);
expect('a keyed row reads back its placeholders as data, not a string',
  [keyedLog.message_key, JSON.parse(keyedLog.values_json)],
  ['sheet.log.damage', { amount: 3 }]);
expectFail('values_json rejects anything that is not JSON', () =>
  ins(`INSERT INTO character_roll_log (character_id, label, kind, values_json)
       VALUES (?, 'x', 'other', 'not json')`, pc));
expect('a rejected values_json leaves the log alone',
  count('character_roll_log', 'character_id = ?', pc), 2);

// ---- 028: the log detail follows the language too ----
// The label has carried a key since 027. The detail line now does the same for
// a single-sentence outcome; compound detail (dice, DC, rider notes) stays
// words in `detail`, and a pre-028 row keeps that text. A detail is words or
// a key, never both, so there is no placeholder column to keep in step.
expect('character_roll_log carries the detail key',
  columnsOf('character_roll_log').includes('detail_key'), true);
ins(`INSERT INTO character_roll_log (character_id, label, kind, detail)
     VALUES (?, 'Concentration save', 'save', 'CON save failed')`, pc);
const legacyDetail = q(`SELECT detail, detail_key FROM character_roll_log
                          WHERE character_id = ? ORDER BY id DESC LIMIT 1`, pc);
expect('a legacy detail row keeps its text and no key',
  `${legacyDetail.detail} / ${legacyDetail.detail_key}`,
  'CON save failed / null');
ins(`INSERT INTO character_roll_log (character_id, label, kind, detail_key)
     VALUES (?, 'Attack', 'attack', 'sheet.log.critical')`, pc);
const keyedDetail = q(`SELECT detail, detail_key FROM character_roll_log
                         WHERE character_id = ? ORDER BY id DESC LIMIT 1`, pc);
expect('a keyed detail stores no words of its own',
  `${keyedDetail.detail} / ${keyedDetail.detail_key}`,
  'null / sheet.log.critical');

// ---- 029: the UI language is a setting, the edition is on the pack ----
// A player may want Spanish chrome while only English content exists, so the
// UI language lives in `app_setting` and the installed edition is
// `source.locale`. Every pack installed before this migration was English,
// which is what the column default backfills.
expect('source rows default to the English edition',
  columnsOf('source').includes('locale'), true);
ins(`INSERT INTO source (slug, name, version) VALUES ('pre-locale', 'Pre-locale', '1.0')`);
expect('a row written without a locale is the English edition',
  q(`SELECT locale FROM source WHERE slug = 'pre-locale'`).locale, 'en');
ins(`DELETE FROM source WHERE slug = 'pre-locale'`);

expect('the settings table starts on the UI language alone',
  db.prepare('SELECT setting_key FROM app_setting ORDER BY setting_key').all().map((row) => row.setting_key),
  ['ui_locale']);

expectFail('a setting cannot be written without a value', () =>
  ins(`INSERT INTO app_setting (setting_key, value) VALUES ('broken', NULL)`));

ins(`UPDATE app_setting SET value = 'es' WHERE setting_key = 'ui_locale'`);
expect('a setting round-trips as text',
  q(`SELECT value FROM app_setting WHERE setting_key = 'ui_locale'`).value, 'es');

// ---- 059: one pack holds the items a player writes ----
// A custom item is an ordinary content row, so `item.source_id` stays NOT NULL
// and every weapon, armour, effect and character row keeps pointing at a real
// source. The pack is seeded by the migration so the first item has a home,
// claims no credit, and exports and removes like any other pack. One query, so
// a missing seed reports as a failed value rather than throwing halfway
// through the section.
const custom = q(
  `SELECT COUNT(*) AS n, MAX(id) AS id, MAX(license) AS license, MAX(attribution) AS attribution
     FROM source WHERE slug = 'ember-custom'`,
);
expect('the custom-items pack is seeded once', custom.n, 1);
expect('the authored pack claims no licence or attribution',
  [custom.license, custom.attribution], [null, null]);
expectFail('a second source cannot take the pack’s slug', () =>
  ins(`INSERT INTO source (slug, name, version) VALUES ('ember-custom', 'Impostor', '1')`));

accepts('a player-written item hangs off the authored pack', () => {
  ins(
    `INSERT INTO item (source_id, slug, name, description)
     VALUES (?, 'rusty-key', 'Rusty Key', 'Opens the cellar')`,
    custom.id,
  );
  expect('the pack owns it, by the same (source_id, slug) key as any other',
    q(`SELECT s.slug AS owner FROM item i JOIN source s ON s.id = i.source_id
        WHERE i.slug = 'rusty-key'`).owner,
    'ember-custom');
  expect('name and description are the whole item',
    q(`SELECT weight, cost_cp, requires_attunement, is_magical_item
         FROM item WHERE slug = 'rusty-key'`),
    { weight: 0, cost_cp: 0, requires_attunement: 0, is_magical_item: 0 });
  ins(`DELETE FROM item WHERE slug = 'rusty-key'`);
});

// ---- 060: a spell's duration is a count the tracker can tick ----
// The prose stays for display; the number is what an effect starts from, so a
// pack in a language the parser does not read still gets a countdown. NULL is
// the open-ended case: until dispelled, until rest, permanent.
accepts('a spell stores its duration as rounds, or null when it never ticks', () => {
  ins(
    `INSERT INTO spell (source_id, slug, name, spell_level, school, casting_time,
       spell_range, duration, duration_rounds)
     VALUES (?, 'bless', 'Bless', 1, 'enchantment', '1 action', '30 feet',
       'Concentration, up to 1 minute', 10)`,
    src,
  );
  expect('the stored count is the number End turn ticks',
    q(`SELECT duration_rounds FROM spell WHERE slug = 'bless'`).duration_rounds, 10);

  ins(
    `INSERT INTO spell (source_id, slug, name, spell_level, school, casting_time,
       spell_range, duration)
     VALUES (?, 'private-sanctum', 'Private Sanctum', 4, 'abjuration',
       '10 minutes', '120 feet', 'Until dispelled')`,
    src,
  );
  expect('an open-ended duration stores no count',
    q(`SELECT duration_rounds FROM spell WHERE slug = 'private-sanctum'`).duration_rounds,
    null);
});
expectFail('a duration cannot be zero rounds', () =>
  ins(`UPDATE spell SET duration_rounds = 0 WHERE slug = 'private-sanctum'`));

// ---- 061: a skill check is its own scope ----
// Jack of All Trades adds to a skill check the character lacks; initiative is
// treated as a skill check too, while a raw ability check keeps ability_check.
expect('the skill-check scope is seeded once',
  q(`SELECT COUNT(*) AS n FROM roll_scope WHERE code = 'skill_check'`).n, 1);
accepts('a skill-check modifier is accepted', () =>
  ins(`INSERT INTO effect_roll_modifier
         (effect_id, scope_id, kind, multiplier_num, multiplier_den, when_kind)
       VALUES (?, (SELECT id FROM roll_scope WHERE code = 'skill_check'),
               'proficiency', 1, 2, 'not_proficient')`, jack));

ins(`INSERT INTO class_grant_slot (class_id, class_level, grant_kind, opens) VALUES (?, 8, 'asi_or_feat', 1)`, fighter);
// ---- 067: coins ----
expectFail('a coin count cannot be negative', () =>
  ins(`UPDATE player_character SET coin_sp = -1`));
accepts('all five coins are stored', () =>
  ins(`UPDATE player_character SET coin_pp = 1, coin_gp = 2, coin_ep = 3, coin_sp = 4, coin_cp = 5`));

// 082 lets an invocation open picks of its own.
const openingInvocation = ins(
  `INSERT INTO invocation (source_id, slug, name, description) VALUES (?, 'opens-picks', 'Opens Picks', 'Test.')`,
  src,
).lastInsertRowid;
const openedChoice = ins(
  `INSERT INTO feature_choice (feature_id, choice_key, kind, choose) VALUES (?, 'opened', 'known_cantrip', 1)`,
  changingFeature,
).lastInsertRowid;
const openPick = `INSERT INTO feature_choice_invocation (choice_id, invocation_id, cantrip_needs)
                  VALUES (?, ?, ?)`;
expectFail('an unknown cantrip need is refused', () =>
  ins(openPick, openedChoice, openingInvocation, 'healing'));
accepts('an invocation opens a choice of a known cantrip', () =>
  ins(openPick, openedChoice, openingInvocation, 'ranged_damage'));
expectFail('one invocation opens a choice', () =>
  ins(openPick, openedChoice, openingInvocation, null));
ins(`DELETE FROM invocation WHERE id = ?`, openingInvocation);
expect('the link goes with the invocation', count('feature_choice_invocation'), 0);

// 083 names the rules the sheet applies and the buttons that pay.
const luckEffect = ins(
  `INSERT INTO effect (source_id, slug, name, base_value) VALUES (?, 'test-traits', 'Test Traits', 0)`,
  src,
).lastInsertRowid;
const addTrait = `INSERT INTO effect_trait (effect_id, kind, amount, ability_id) VALUES (?, ?, ?, ?)`;
accepts('a trait needs no amount when its rule has none', () =>
  ins(addTrait, luckEffect, 'reroll_ones', null, null));
expectFail('an unknown trait is refused', () =>
  ins(addTrait, luckEffect, 'always_twenty', null, null));
expectFail('a score floor names its ability', () =>
  ins(addTrait, luckEffect, 'score_floor', null, null));
expectFail('a die minimum names its number', () =>
  ins(addTrait, luckEffect, 'proficient_check_minimum', null, null));
accepts('an effect can see in magical darkness', () =>
  ins(`INSERT INTO effect_sense (effect_id, kind, range_feet) VALUES (?, 'magical_darkness', 120)`,
    luckEffect));
expectFail('an unknown sense is still refused', () =>
  ins(`INSERT INTO effect_sense (effect_id, kind, range_feet) VALUES (?, 'smell', 30)`, luckEffect));

const ruleInvocation = ins(
  `INSERT INTO invocation (source_id, slug, name, description) VALUES (?, 'casts-free', 'Casts Free', 'Test.')`,
  src,
).lastInsertRowid;
const ruleAction = ins(
  `INSERT INTO ability_action
     (source_id, slug, name, activation, feature_id, invocation_id, max_level)
   VALUES (?, 'rule-action', 'Rule Action', 'free', ?, ?, 9)`,
  src,
  changingFeature,
  ruleInvocation,
).lastInsertRowid;
expectFail('a last level over 20 is refused', () =>
  ins(`UPDATE ability_action SET max_level = 21 WHERE id = ?`, ruleAction));
expectFail('a save the character makes has a DC', () =>
  ins(`INSERT INTO ability_action_own_save (action_id, ability_id, dc) VALUES (?, ?, 0)`,
    ruleAction, strAbility));
accepts('a pact slot can be a cost', () =>
  ins(`INSERT INTO ability_action_cost (action_id, cost_no, kind, slot_level, amount, pool)
       VALUES (?, 1, 'spell_slot', 1, 1, 'pact')`, ruleAction));
const ruleStep = ins(
  `INSERT INTO ability_action_step (action_id, step_no, kind, text) VALUES (?, 1, 'damage', '1d6')`,
  ruleAction,
).lastInsertRowid;
const stepDice = `INSERT INTO ability_action_step_dice (step_id, owner_level, dice) VALUES (?, ?, ?)`;
accepts('dice grow at an owner level', () => ins(stepDice, ruleStep, 3, '2d6'));
expectFail('one row of dice per level', () => ins(stepDice, ruleStep, 3, '3d6'));
const typeChoice = `INSERT INTO ability_action_step_damage_choice (step_id, choice_no, damage_type_id)
                    VALUES (?, ?, (SELECT id FROM damage_type WHERE slug = ?))`;
accepts('a damage step offers a type', () => ins(typeChoice, ruleStep, 1, 'necrotic'));
expectFail('a type is offered once', () => ins(typeChoice, ruleStep, 2, 'necrotic'));
expectFail('a heal reaches self or other', () =>
  ins(`UPDATE ability_action_step SET target = 'everyone' WHERE id = ?`, ruleStep));
ins(`DELETE FROM invocation WHERE id = ?`, ruleInvocation);
expect('the type choices go with the step', count('ability_action_step_damage_choice'), 0);
expect('the action and its dice go with the invocation', count('ability_action_step_dice'), 0);

// 084 marks the packs the player writes in the app.
expect('the custom-items pack is the player’s own',
  q(`SELECT is_own AS own FROM source WHERE slug = 'ember-custom'`).own, 1);
expect('a pack is not the player’s until it is marked',
  q(`SELECT is_own AS own FROM source WHERE id = ?`, src).own, 0);
expectFail('a pack is either the player’s or not', () =>
  ins(`UPDATE source SET is_own = 2 WHERE id = ?`, src));

// 085 completes the condition texts.
const conditionText = (slug) =>
  q(`SELECT description AS text FROM condition WHERE slug = ? AND source_id IS NULL`, slug).text;
expect('an incapacitated character is told concentration is lost',
  conditionText('incapacitated').includes('You lose concentration.'), true);
expect('a petrified character is not told they are unaware',
  conditionText('petrified').includes('unaware'), false);
expect('every standard condition has a text',
  count('condition', "source_id IS NULL AND COALESCE(description, '') = ''"), 0);

// 086 says which ability a tool uses.
expectFail('a tool cannot use an unknown ability', () =>
  ins(`INSERT INTO tool (slug, name, ability_id) VALUES ('bad-tool', 'Bad', 999)`));
accepts('a tool may state no ability, as older packs do', () =>
  ins(`INSERT INTO tool (slug, name) VALUES ('plain-tool', 'Plain')`));
accepts('a tool may state one', () =>
  ins(`INSERT INTO tool (slug, name, ability_id)
       VALUES ('int-tool', 'Kit', (SELECT id FROM ability WHERE code = 'INT'))`));
// 087 keeps the two sections of a sheet's bar.
const shortcut = `UPDATE character_rule_preference SET shortcut_first = ?, shortcut_second = ?
                  WHERE character_id = ?`;
accepts('a character keeps two shortcuts', () => ins(shortcut, 'spells', 'character', pc));
expectFail('a shortcut names a sheet section', () => ins(shortcut, 'notes', 'character', pc));
accepts('the shortcuts can be left to the app', () => ins(shortcut, null, null, pc));

ins(`DELETE FROM player_character WHERE id = ?`, pc);
expect('deleting a character cascades to its rows (no orphans)',
  count('character_grant_pick'), 0);
expect('deleting a character cascades its level steps away',
  count('character_level_step'), 0);

accepts('unused pack deletes cleanly', () => {
  ins(`DELETE FROM source WHERE id = ?`, src);
  expect('every species row went with the pack', count('species'), 0);
  expect('every premade went with the pack', count('premade'), 0);
});

db.exec('PRAGMA foreign_key_check');
expect('foreign_key_check clean', db.prepare('PRAGMA foreign_key_check').all().length, 0);

if (failures === 0) {
  console.log('\nAll checks passed.');
} else {
  console.log(`\n${failures} check(s) FAILED.`);
  process.exit(1);
}