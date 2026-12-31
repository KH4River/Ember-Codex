import { readFile, writeFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

import { runMigrations } from '../shared/db/migrate';
import { MIGRATIONS } from '../shared/db/migrations.generated';
import type { PackClass, PackFeature, PackFeat, PackFeatureChoice, PackFile, PackInvocation, PackMetamagic, PackSpecies, PackSpell } from '../shared/models/ContentPack';
import type { ReviewEntry, ReviewKind } from '../shared/packs/review';
import { importPack } from '../shared/packs/importPack';
import { PackValidationError } from '../shared/packs/validatePack';
import { compareClasses } from '../shared/pdf-import/compareClasses';
import { compareEntries } from '../shared/pdf-import/compareEntries';
import { compareSpells } from '../shared/pdf-import/compareSpells';
import { draftPack } from '../shared/pdf-import/draftPack';
import { toReadings, type Answer } from '../shared/pdf-import/readingPlan';
import { NO_READINGS } from '../shared/pdf-import/readings';
import { knownWords } from '../shared/pdf-import/vocabulary';
import { SRD_PACK_JSON } from '../shared/srd/srdPack';
import { NodeSqlitePort } from '../shared/testing/node-sqlite.port';
import { readPdfBook } from './pdf-book';

/** Run by hand on a book of your own, named in PDF_IMPORT_BOOK. It imports
 *  what was read into a scratch database and prints counts, scores against the
 *  SRD and any refusal. PDF_IMPORT_ANSWERS names saved model answers to read the
 *  book with. PDF_IMPORT_PACK names a file to write the pack to. */
const bookPath = process.env['PDF_IMPORT_BOOK'];
const answersPath = process.env['PDF_IMPORT_ANSWERS'];
const packPath = process.env['PDF_IMPORT_PACK'];

/** The fields of each kind the SRD can settle. */
const SCORED = {
  feats: ['category', 'minLevel', 'repeatable', 'featurePrereqs', 'description'],
  species: ['size', 'speed'],
  backgrounds: ['abilities', 'originFeats', 'skills', 'tools', 'startingEquipment'],
  invocations: ['minLevel', 'repeatable', 'description'],
  metamagics: ['cost', 'resource', 'description'],
  items: ['weight', 'costCp', 'weapon', 'armour', 'ammunition', 'description'],
} as const;

type Named = { key: string; name: string };

async function savedReadings() {
  if (!answersPath) {
    return NO_READINGS;
  }
  return toReadings(JSON.parse(await readFile(answersPath, 'utf8')) as Answer[]);
}

function reportStatuses(entries: ReviewEntry[]): void {
  for (const kind of new Set(entries.map((one) => one.kind))) {
    const count = (status: string) => entries.filter((one) => one.kind === kind && one.status === status).length;
    console.log(`${kind}: good ${count('good')}, check ${count('check')}, missing ${count('missing')}`);
  }
}

function reportSpells(entries: ReviewEntry[], srd: PackFile): void {
  const drafts = entries.filter((one) => one.kind === 'spells')
    .map((one) => ({ spell: one.entry as unknown as PackSpell, status: one.status, notes: one.notes, page: one.page }));
  const report = compareSpells(drafts as Parameters<typeof compareSpells>[0], srd.spells ?? []);
  console.log(`spells: ${report.matched} matched`);
  for (const { field, correct, compared, wrongKeys } of report.fields) {
    console.log(`  ${field} ${correct}/${compared} ${wrongKeys.join(' ')}`);
  }
}

function reportClasses(entries: ReviewEntry[], srd: PackFile): void {
  const drafts = entries.filter((one) => one.kind === 'classes')
    .map((one) => ({ class: one.entry as unknown as PackClass }));
  const report = compareClasses(drafts as Parameters<typeof compareClasses>[0], srd.classes ?? []);
  console.log('classes', JSON.stringify(report));
}

function reportEntries(entries: ReviewEntry[], srd: PackFile): void {
  for (const [kind, fields] of Object.entries(SCORED)) {
    const drafts = entries.filter((one) => one.kind === kind as ReviewKind).map((one) => one.entry as Named);
    const known = (srd[kind as keyof typeof SCORED] ?? []) as Named[];
    const report = compareEntries(drafts, known, [...fields] as string[] as (keyof Named)[]);
    console.log(`${kind}: ${report.matched} matched`);
    for (const [field, score] of Object.entries(report.fields)) {
      console.log(`  ${field} ${score.right}/${score.compared} ${score.wrong.join(' ')}`);
    }
  }
}

/** A choice as the sheet offers it: a list that holds a whole pool is the same
 *  offer as no list. */
function offer({ key: _, options, ...choice }: PackFeatureChoice) {
  const whole = choice.kind === 'origin_feat' || (choice.kind === 'skill' && options?.length === 18);
  if (whole || choice.kind === 'feature_option') {
    return choice;
  }
  return { ...choice, options: options?.map((one) => JSON.stringify(one).replace(/srd-5\.2\.1\//, '')) };
}

/** What a trait does on the sheet, without the keys and names it goes by. */
function mechanics({ effects, choices, options, resources, actions, grantedSpells }: PackFeature): string {
  return JSON.stringify({
    effects: effects?.map(({ key: _, name: __, description: ___, ...effect }) => effect),
    choices: choices?.map(offer),
    options: options?.map((one) => one.name),
    resources: resources?.map(({ key: _, name: __, ...resource }) => resource),
    actions: actions?.map(({ key: _, name: __, costs, steps, ...action }) => ({
      ...action,
      costs: costs?.map((cost) => ({ ...cost, resource: 'own' })),
      steps: steps?.map((step) => ('effect' in step ? { ...step, effect: 'own' } : step)),
    })),
    grantedSpells,
  });
}

/** What the pack's own effects give while open. */
function opened({ effects = [] }: PackFile, key: string): string {
  return JSON.stringify(effects.filter((one) => one.key === key).map(({ key: _, name: __, ...effect }) => effect));
}

/** A species marked good must have the SRD's traits and do what they do. */
function speciesDifferences(entries: ReviewEntry[], file: PackFile, srd: PackFile): string[] {
  const good = entries.filter((one) => one.kind === 'species' && one.status === 'good')
    .map((one) => one.entry as unknown as PackSpecies);
  return good.flatMap(({ key, features = [] }) => {
    const known = (srd.species ?? []).find((one) => one.key === key);
    if (!known) {
      console.log(`good species the SRD does not hold: ${key}`);
      return [];
    }
    // The SRD names a sense's range in the trait's name; a book's prose may not.
    const plain = (name: string) => name.replace(/ \(.*\)$/, '');
    const names = (list: PackFeature[]) => list.map((one) => plain(one.name)).filter((name) => name !== 'Size').sort().join();
    const theirs = known.features ?? [];
    const wrong = features.flatMap((feature) => {
      const same = theirs.find((one) => plain(one.name) === plain(feature.name));
      if (!same) {
        return [];
      }
      const got = mechanics(feature) + opened(file, feature.key);
      const wanted = mechanics(same) + opened(srd, same.key);
      return got === wanted ? [] : [`${key} ${feature.name}: ${got} / ${wanted}`];
    });
    if (names(features) !== names(theirs)) {
      wrong.push(`${key} traits: ${names(features)} / ${names(theirs)}`);
    }
    return wrong;
  });
}

function reportTraits(entries: ReviewEntry[]): void {
  for (const one of entries.filter(({ kind }) => kind === 'species')) {
    const { name, features = [] } = one.entry as unknown as PackSpecies;
    const doubted = one.notes.filter((note) => note.kind === 'unmapped-mechanic').map((note) => note.detail!);
    const read = features.filter((feature) => !doubted.some((detail) => detail.startsWith(`${feature.name}: `)));
    console.log(`  ${name} [${one.status}] traits read ${read.length}/${features.length}`);
    console.log(`    ${one.notes.map((note) => `${note.kind}:${note.detail ?? note.field}${note.box ? ' @' + note.page : ''}`).join('\n    ')}`);
  }
}

/** A feat, invocation or metamagic marked good must do what the SRD's does. A
 *  metamagic's note is the SRD's own summary, which no book prints. */
function ruleDifferences(entries: ReviewEntry[], srd: PackFile): string[] {
  const does = (entry: object) => {
    const { effects, choices, resources, freeSpells, effect } = entry as Partial<PackFeat & PackInvocation & PackMetamagic>;
    const { note: _, ...cast } = effect ?? {};
    return JSON.stringify({
      effects: effects?.map(({ key: _key, name: __, ...rest }) => rest),
      choices: choices?.map(offer),
      resources: resources?.map(({ key: _key, name: __, ...rest }) => rest),
      freeSpells: freeSpells?.map(({ resource, ...rest }) => ({
        ...rest, spell: String(rest.spell).replace('srd-5.2.1/', ''), ...(resource && { resource: 'own' }),
      })),
      cast,
    }).replace(/srd-5\.2\.1\//g, '');
  };
  return (['feats', 'invocations', 'metamagics'] as const).flatMap((kind) =>
    entries.filter((one) => one.kind === kind && one.status === 'good').flatMap(({ entry }) => {
      const known = (srd[kind] ?? []).find((one) => one.key === entry.key);
      if (!known) {
        console.log(`good ${kind} the SRD does not hold: ${entry.key}`);
        return [];
      }
      const [got, wanted] = [does(entry), does(known)];
      return got === wanted ? [] : [`${entry.key}: ${got} / ${wanted}`];
    }));
}

/** Every entry against the SRD, then the ones marked good alone: a wrong field
 *  on one of those is what the player would never look at. */
function reportScores(entries: ReviewEntry[], srd: PackFile): void {
  const good = entries.filter((one) => one.status === 'good');
  for (const [title, scored] of [['all entries', entries], ['good entries only', good]] as const) {
    console.log(`\n=== ${title}`);
    reportSpells(scored, srd);
    reportClasses(scored, srd);
    reportEntries(scored, srd);
  }
}

describe('a pack drafted from a real book', () => {
  it.skipIf(!bookPath)('is accepted by the importer', async () => {
    const srd = JSON.parse(SRD_PACK_JSON) as PackFile;
    const vocabulary = {
      skills: (srd.skills ?? []).map((skill) => skill.key),
      items: (srd.items ?? []).map(({ key, name }) => ({ key, name })),
      feats: (srd.feats ?? []).map(({ key, name }) => ({ key, name })),
      spells: (srd.spells ?? []).map(({ key, name }) => ({ key, name })),
      tools: srd.tools ?? [],
      knownWords: knownWords(SRD_PACK_JSON),
    };
    const book = await readPdfBook(await readFile(bookPath!));
    const source = { key: 'my-book', name: 'My Book', version: '1', license: null, attribution: null };
    const { entries, file, left } = draftPack(book, vocabulary, source, await savedReadings());
    reportStatuses(entries);
    reportScores(entries, srd);
    reportTraits(entries);
    for (const [kind, packed] of Object.entries(file)) {
      if (Array.isArray(packed)) {
        console.log(`${kind} ${packed.length}`);
      }
    }
    console.log(`left out ${left.length}: ${left.slice(0, 20).join('; ')}`);
    if (packPath) {
      await writeFile(packPath, JSON.stringify(file, null, 1));
    }
    const port = new NodeSqlitePort();
    await runMigrations(port, MIGRATIONS);
    await importPack(port, srd);
    let imported = false;
    try {
      await importPack(port, file);
      console.log('IMPORTED');
      imported = true;
    } catch (error) {
      let problems = [String(error)];
      if (error instanceof PackValidationError) {
        problems = error.problems;
      }
      console.log(`REFUSED with ${problems.length} problems\n${problems.slice(0, 40).join('\n')}`);
    }
    expect(imported).toBe(true);
    expect(speciesDifferences(entries, file, srd)).toEqual([]);
    expect(ruleDifferences(entries, srd)).toEqual([]);
    expect(Object.keys(file).length).toBeGreaterThan(3);
  }, 600000);
});
