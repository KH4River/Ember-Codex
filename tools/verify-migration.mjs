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

// ---- Migrations must survive the Capacitor plugin's statement split ----
// On Android the plugin splits the script on a literal ";\n" and strips line
// comments from each chunk. A comment line ending in ";" can leave an empty
// chunk that execSQL cannot prepare, so the app fails to open its database
// while every other gate passes.
let commentSemicolons = 0;
for (const { name, sql } of sources) {
  sql.split('\n').forEach((line, i) => {
    if (/^\s*--.*;\s*$/.test(line)) {
      commentSemicolons++;
      fail(`${name}:${i + 1} comment line ends with ";" — the Capacitor plugin splits on ";\\n" and builds an empty statement from the comment block`);
    }
  });
}
if (commentSemicolons === 0) {
  expect('no comment line ends with ";" (Capacitor statement split stays intact)', commentSemicolons, 0);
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
  feat: 7, invocation: 7, duration: 7, feature: 8, spell: 9, resource: 9, effect: 10, item: 11,
  starting_equipment_option: 12, ability_action: 12, premade: 13,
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
// are deleted before the fixture is read, because the SELECT at the top of
// the behavioural section takes the first source row with no WHERE clause.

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
const src = q('SELECT id FROM source').id;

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

// ---- Generalised grant model ----
ins(`INSERT INTO class (source_id, slug, name, hit_die, casting_progression) VALUES (?, 'fighter', 'Fighter', 10, 'none')`, src);
const fighter = idOf('class', 'fighter');
ins(`INSERT INTO character_class (character_id, class_id, level) VALUES (?, ?, 5)`, pc, fighter);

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

ins(`INSERT INTO feat (source_id, slug, name, description, category_id) VALUES (?, 'alert', 'Alert', 'x', 2)`, src);
const alert = idOf('feat', 'alert');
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
const saveScope = q(`SELECT id FROM roll_scope WHERE code = 'save'`).id;
const wpnDamage = q(`SELECT id FROM roll_scope WHERE code = 'weapon_damage'`).id;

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
  ins(`INSERT INTO effect_darkvision (effect_id, range_feet) VALUES (?, 120)`, dv));
expect('the darkvision range is 120', q('SELECT range_feet FROM effect_darkvision WHERE effect_id = ?', dv).range_feet, 120);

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

ins(`INSERT INTO class_grant_slot (class_id, class_level, grant_kind, opens) VALUES (?, 8, 'asi_or_feat', 1)`, fighter);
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