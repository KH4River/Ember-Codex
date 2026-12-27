import type { AbilityCode, PackClass, PackFeature, PackGrant } from '../models/ContentPack';
import { findClasses, type ClassBlock, type FeatureBlock } from './classEntries';
import { readTableFields, readTraits, type TableValues } from './classFields';
import { textMechanics } from './classMechanics';
import { packFeature, packSubclass, partNotes, type ClassVocabulary } from './classParts';
import { readClassTable, type ClassTable } from './classTable';
import { readMulticlass, readTraining } from './classTraining';
import { mend } from './bookLines';
import { readEquipment, type ItemName } from './equipment';
import { grade } from './grade';
import { assembleLines } from './lines';
import { withSettled, type Named, type Settled } from './names';
import { NO_READINGS, type Readings } from './readings';
import { team } from './team';
import { teamClass } from './teamClass';
import type { TeamRules } from './teamEntries';
import { joinLines, slug, squeeze } from './prose';
import { withTracking } from './tracking';
import type { ClassDraft, DraftClass, DraftNote, Line, PdfBook, PdfPage } from './types';

/** The model's lines of the class pages, to check the script's by. */
export interface SecondReading { lines: Line[]; rules: TeamRules }

/** Table rows that name no feature of their own. */
const NO_FEATURE = /^(—|-|subclassfeature|abilityscoreimprovement|.*subclass)?$/;

interface Tabled { page: number; table: ClassTable }

export function draftClasses(
  book: PdfBook, vocabulary: ClassVocabulary, readings: Readings = NO_READINGS, settled: Settled[] = [],
  second?: SecondReading,
): ClassDraft {
  const read = book.pages.map(readPage);
  const lines = withSettled(mend(read.flatMap((page) => page.lines)), settled);
  const tables = read.flatMap(({ tabled }) => tabled ?? []);
  const spells = (vocabulary.spells ?? []).map((spell) => spell.name);
  const blocks = findClasses(lines, book.outline, spells);
  const seen = findClasses(second?.lines ?? [], book.outline, spells);
  return {
    classes: blocks.map((block, i) => {
      const next = blocks[i + 1]?.page ?? Infinity;
      const table = tables.find((one) => one.page >= block.page && (one.page < next || one.page === block.page));
      const draft = draftClass(block, table, vocabulary, readings);
      const seenColumns = readings.tables.get(draft.tablePage ?? draft.traitsPage + 1)?.columns;
      if (!second?.rules.scanned) {
        return withTracking(draft, vocabulary.skills, seenColumns, false);
      }
      const teamed = teamClass(draft, seen.find((one) => one.name === block.name), vocabulary, second.rules.knownWords);
      return withTracking(teamed, vocabulary.skills, seenColumns, true);
    }),
  };
}

/** The level table is read from positions, and its runs kept out of the text. */
function readPage(page: PdfPage): { lines: Line[]; tabled: Tabled | null } {
  const table = readClassTable(page);
  if (!table) {
    return { lines: assembleLines(page), tabled: null };
  }
  const runs = page.runs.filter((run) => !table.used.has(run));
  return { lines: assembleLines({ ...page, runs }), tabled: { page: page.number, table } };
}

function draftClass(
  block: ClassBlock, tabled: Tabled | undefined, vocabulary: ClassVocabulary, readings: Readings,
): DraftClass {
  const key = slug(block.name);
  const traitsPage = block.traits[0]?.page ?? block.page;
  // A level table not found by position stands on the page after the traits.
  const tablePage = tabled?.page ?? traitsPage + 1;
  const seenTable = readings.tables.get(tablePage);
  const table = tabled?.table ?? seenTable;
  const traits = classTraits(key, block, vocabulary, readings.traits.get(traitsPage));
  const levels = classLevels(tabled?.table, seenTable);
  const notes: DraftNote[] = [...traits.notes, ...tableNotes(block, seenTable ?? table), ...levels.notes];
  if (block.features.length === 0) {
    notes.push({ kind: 'not-found', field: 'features' });
  }
  const caption = `${squeeze(block.name)}features`;
  const packed = (owner: string, feature: FeatureBlock): PackFeature =>
    packFeature(owner, { ...feature, body: feature.body.filter((line) => squeeze(line.text) !== caption) }, vocabulary);
  const features = block.features.map((feature) => packed(key, feature));
  notes.push(...slotNotes(levels.values.spellSlots));
  const ability = spellcastingAbility(features);
  notes.push(...abilityNotes(ability, levels.values.castingProgression));
  const subclasses = block.subclasses.map((subclass) => packSubclass(subclass, packed));
  notes.push(...partNotes(block));
  const multiclass = readMulticlass(block.multiclass, traits.values.skillChoice, vocabulary.tools ?? []);
  if (!multiclass) {
    notes.push({ kind: 'unread-text', field: 'multiclass' });
  }
  return {
    class: {
      key,
      name: block.name,
      ...traits.values,
      ...levels.values,
      ...textMechanics(features, levels.values.castingProgression),
      spellcastingAbility: ability,
      ...grants(levels.values.grants ?? [], features),
      ...(multiclass && { multiclass }),
      features,
      subclasses,
    },
    columns: table?.columns ?? [],
    traitsText: block.traits.map((line) => line.text).join('\n'),
    page: block.page,
    traitsPage,
    ...(tabled && { tablePage: tabled.page }),
    named: namesInside(block),
    status: grade(notes),
    notes,
  };
}

function namesInside({ features, subclasses }: ClassBlock): Named[] {
  const named = (feature: FeatureBlock, field: string): Named => ({ name: feature.name, field, page: feature.page });
  return [
    ...features.map((feature) => named(feature, 'features')),
    ...subclasses.flatMap(({ name, page, features: own }) =>
      [{ name, field: 'subclasses', page }, ...own.map((feature) => named(feature, 'subclasses'))]),
  ];
}

/** The core traits and starting equipment, by the script and by the model. */
function classTraits(
  key: string, block: ClassBlock, vocabulary: ClassVocabulary, seen: Line[] | undefined,
): { values: Partial<PackClass>; notes: DraftNote[] } {
  const read = (lines: Line[]) => {
    const traits = readTraits(lines, vocabulary.skills);
    const equipment = classEquipment(key, lines, vocabulary.items ?? []);
    const training = readTraining(lines, vocabulary.tools ?? []);
    const values: Partial<PackClass> = { ...traits.values, ...training.values };
    if (equipment.packages.length > 0) {
      values.startingEquipment = equipment.packages;
    }
    return { values, notes: [...traits.notes, ...training.notes, ...equipment.notes] };
  };
  const script = read(block.traits);
  if (!seen) {
    return script;
  }
  const model = read(seen);
  const teamed = team(script.values, model.values, () => true);
  const open = script.notes.filter((note) => !teamed.settled.includes(note.field));
  return { values: teamed.values, notes: [...open, ...teamed.notes] };
}

/** What the level table states, by the script and by the model. */
function classLevels(
  table: ClassTable | undefined, seen: ClassTable | undefined,
): { values: Partial<TableValues>; notes: DraftNote[] } {
  const script: Partial<TableValues> = table ? readTableFields(table) : {};
  if (!seen) {
    return { values: script, notes: [] };
  }
  const model = readTableFields(seen);
  // Slots that skip a level are a misreading, and so is a caster turned none.
  const possible = (field: string) => {
    if (field === 'spellSlots') {
      return slotNotes(model.spellSlots).length === 0;
    }
    if (model.castingProgression === 'none' && (script.spellSlots?.length ?? 0) > 0) {
      return field !== 'castingProgression' && field !== 'slotRecovery';
    }
    return true;
  };
  return team(script, model, possible);
}

/** The table names each level's features, so one the text lacks was missed. */
function tableNotes(block: ClassBlock, table: ClassTable | undefined): DraftNote[] {
  if (!table) {
    return [{ kind: 'not-found', field: 'table' }];
  }
  const read = new Set(block.features.map((feature) => squeeze(feature.name)));
  const named = table.features.flatMap((text) => text.split(',')).map((name) => name.replace(/\(.*\)/, '').trim());
  const missing = named.filter((name) => !NO_FEATURE.test(squeeze(name)) && !read.has(squeeze(name)));
  return [...new Set(missing)].map((detail) => ({ kind: 'table-feature-missing', field: 'features', detail }));
}

/** The traits table's last row. */
function classEquipment(key: string, traits: Line[], items: ItemName[]): ReturnType<typeof readEquipment> {
  const written = joinLines(traits).split(/Starting\s*Equipment\s*:?/i)[1];
  if (written === undefined) {
    return { packages: [], notes: [{ kind: 'unread-text', field: 'startingEquipment' }] };
  }
  return readEquipment(key, written, items);
}

function abilityNotes(ability: AbilityCode | null, progression: PackClass['castingProgression'] | undefined): DraftNote[] {
  if (ability !== null || !progression || progression === 'none') {
    return [];
  }
  return [{ kind: 'not-found', field: 'spellcastingAbility' }];
}

/** A caster has slots from its first level or its second; a table that starts
 *  them elsewhere, or skips a level, was misread. */
function slotNotes(slots: NonNullable<PackClass['spellSlots']> | undefined): DraftNote[] {
  if (!slots || slots.length === 0) {
    return [];
  }
  const levels = new Set(slots.map((slot) => slot.level));
  const first = Math.min(...levels);
  if (first <= 2 && levels.size === 21 - first) {
    return [];
  }
  return [{ kind: 'unexpected-value', field: 'spellSlots' }];
}

const COUNTS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4 };

/** The table's picks, and those only a feature's text states. */
function grants(tabled: PackGrant[], features: PackFeature[]): { grants?: PackGrant[] } {
  const found: PackGrant[] = [...tabled];
  const mastery = features.find((feature) => feature.name === 'Weapon Mastery');
  if (mastery && !found.some((grant) => grant.kind === 'weapon_mastery')) {
    const word = /mastery properties of (one|two|three|four) kinds/i.exec(mastery.description)?.[1];
    if (word) {
      found.push({ level: mastery.level!, kind: 'weapon_mastery', opens: COUNTS[word.toLowerCase()]! });
    }
  }
  const style = features.find((feature) => feature.name === 'Fighting Style');
  if (style) {
    found.push({ level: style.level!, kind: 'fighting_style', opens: 1 });
  }
  if (found.length === 0) {
    return {};
  }
  return { grants: found.sort((a, b) => a.level - b.level) };
}

function spellcastingAbility(features: PackFeature[]): AbilityCode | null {
  const codes: Record<string, AbilityCode> = { intelligence: 'INT', wisdom: 'WIS', charisma: 'CHA' };
  for (const { description } of features) {
    const found = /(intelligence|wisdom|charisma)is(your|the)spellcastingability/.exec(squeeze(description));
    if (found) {
      return codes[found[1]!]!;
    }
  }
  return null;
}
