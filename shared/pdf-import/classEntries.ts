import { isCapitalsHeading } from './bookLines';
import { bodySize, slugLetters as letters, squeeze, titleCase } from './prose';
import { isSpellTable, spellTables, type SpellTable } from './spellTables';
import type { Line, OutlineEntry } from './types';

export interface FeatureBlock { level: number; name: string; page: number; body: Line[]; tables: SpellTable[] }
export interface SubclassBlock { name: string; page: number; features: FeatureBlock[] }
export interface ClassBlock {
  name: string;
  page: number;
  traits: Line[];
  /** What it brings to a character of another class. */
  multiclass: Line[];
  features: FeatureBlock[];
  subclasses: SubclassBlock[];
}

/** "Core X Traits", allowing for the letters a scan garbles in the last word. */
const CORE_TRAITS = /^core(.+?)tr.{0,6}ts/;
const CLASS_FEATURES = /^\P{L}*i?(\p{L}+?)classfeatures$/u;
/** A scan reads 1 as `l`. */
const FEATURE = /^level([\dl]{1,2}):/;
/** A heading is set at least this much larger than the text. */
const HEADING_STEP = 1;
/** The traits table's first row, past any mark a scan set before it. */
const HIT_DIE_ROW = /^\P{L}*i?hitpointdie/u;
const MULTICLASS = /^asa?multiclasscharacter/;
/** The lines that say what a second class brings, at most. */
const MULTICLASS_REACH = 10;
/** The caption of a class's level table, which may stand in a feature's text. */
const TABLE_CAPTION = /^\p{L}+features$/u;
/** The last levels' rows, "20 +6 …", and how far below the caption they stand. */
const LAST_ROWS = /^\S{0,3} ?\+6\b/;
const TABLE_REACH = 50;
/** How far back a traits table may start from the features heading. */
const TRAITS_REACH = 60;

export function findClasses(lines: Line[], outline: OutlineEntry[], spells: string[] = []): ClassBlock[] {
  const heading = bodySize(lines) + HEADING_STEP;
  const anchors = bookmarkedOnly(classAnchors(lines), outline);
  return anchors.map(({ name, start }, i) =>
    readClass(name, lines.slice(start, anchors[i + 1]?.start), heading, { outline, spells }));
}

/** A book whose bookmarks name its classes has no others: a garbled name the
 *  scan produced is dropped. */
function bookmarkedOnly<T extends { name: string }>(anchors: T[], outline: OutlineEntry[]): T[] {
  const marked = anchors.filter(({ name }) => outline.some((entry) => letters(entry.title).includes(name)));
  if (marked.length === 0) {
    return anchors;
  }
  return marked;
}

/** A features heading stands after the traits table, so where that is the
 *  anchor the class starts back at the table's first row. */
function beforeTraits(lines: Line[], start: number): number {
  if (CORE_TRAITS.test(squeeze(lines[start]!.text))) {
    return start;
  }
  for (let index = start - 1; index >= Math.max(0, start - TRAITS_REACH); index--) {
    if (HIT_DIE_ROW.test(squeeze(lines[index]!.text))) {
      return index;
    }
  }
  return start;
}

/** Where each class begins: its core traits, or its features heading where the
 *  scan lost the first. */
function classAnchors(lines: Line[]): { name: string; start: number }[] {
  const anchors: { name: string; start: number }[] = [];
  lines.forEach((line, start) => {
    const text = squeeze(line.text);
    const name = CORE_TRAITS.exec(text)?.[1] ?? CLASS_FEATURES.exec(text)?.[1];
    if (name && !anchors.some((anchor) => anchor.name === name)) {
      anchors.push({ name, start: beforeTraits(lines, start) });
    }
  });
  return anchors;
}

/** What names the book's own things. */
interface Known { outline: OutlineEntry[]; spells: string[] }

/** `lines` runs from where this class begins to where the next one does. */
function readClass(name: string, lines: Line[], heading: number, known: Known): ClassBlock {
  const [first, ...rest] = lines as [Line, ...Line[]];
  const block: ClassBlock = {
    name: titleCase(name), page: first.page, traits: [], multiclass: [], features: [], subclasses: [],
  };
  block.traits = coreTraits(lines, heading);
  const multiclass = lines.findIndex((line) => MULTICLASS.test(squeeze(line.text)));
  if (multiclass !== -1) {
    block.multiclass = lines.slice(multiclass + 1, multiclass + 1 + MULTICLASS_REACH);
  }
  addFeatures(block, rest, heading, known);
  return block;
}

/** The lines of the core traits table: under its heading, or where the scan
 *  lost that, from its first row. */
function coreTraits(lines: Line[], heading: number): Line[] {
  let start = lines.findIndex((line) => CORE_TRAITS.test(squeeze(line.text))) + 1;
  if (start === 0) {
    start = lines.findIndex((line) => HIT_DIE_ROW.test(squeeze(line.text)));
  }
  if (start === -1) {
    return [];
  }
  const after = lines.slice(start);
  const end = after.findIndex((line) => line.size >= heading || isCapitalsHeading(line));
  if (end === -1) {
    return after;
  }
  return after.slice(0, end);
}

function addFeatures(block: ClassBlock, lines: Line[], heading: number, known: Known): void {
  let list = block.features;
  let titles: Line[] = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!;
    const level = featureLevel(line);
    if (line.size < heading && !level && !isCapitalsHeading(line)) {
      continue;
    }
    if (!level) {
      if (!wraps(titles.at(-1), lines[index - 1], line)) {
        titles = [];
      }
      titles = [...titles, line];
      continue;
    }
    if (level < (list.at(-1)?.level ?? 0) || namesSubclass(titles)) {
      const subclass = { name: subclassName(titles), page: line.page, features: [] };
      block.subclasses.push(subclass);
      list = subclass.features;
    }
    const { feature, end } = readFeature(lines, index, level, heading, known);
    list.push(feature);
    index = end - 1;
    titles = [];
  }
}

/** A heading too long for its line carries on in the next, at the same size. */
function featureLevel(line: Line): number {
  return Number(FEATURE.exec(squeeze(line.text))?.[1]?.replaceAll('l', '1') ?? 0);
}

/** A heading as large as a feature's ends it. One set in capitals ends at the
 *  next in capitals, whatever size a scan took it for. */
function endsFeature(line: Line, feature: Line, heading: number): boolean {
  if (!isCapitalsHeading(feature)) {
    return line.size >= feature.size;
  }
  return isCapitalsHeading(line) || line.size >= heading + 2;
}

function wraps(title: Line | undefined, previous: Line | undefined, line: Line): boolean {
  return title !== undefined && title === previous && title.size === line.size;
}

/** Some books say so in the heading; in the rest only the levels do. */
function namesSubclass(titles: Line[]): boolean {
  return titles.some((line) => /subclass:/.test(squeeze(line.text)));
}

function subclassName(titles: Line[]): string {
  const name = titles.map((line) => line.text).join(' ').replace(/^.*?subclass\s*:\s*/i, '');
  return uncapitalised(name);
}

/** A feature's name may wrap, and its text runs to the next heading as large. */
function readFeature(
  lines: Line[], start: number, level: number, heading: number, { outline, spells }: Known,
): { feature: FeatureBlock; end: number } {
  const first = lines[start]!;
  let next = start + 1;
  let written = first.text.replace(/^[^:]*:\s*/, '');
  while (first.size >= heading && lines[next]?.size === first.size && !featureLevel(lines[next]!)) {
    written += ` ${lines[next]!.text}`;
    next++;
  }
  let end = next;
  while (end < lines.length && (isTableCaption(lines[end]!) || isSpellTable(lines, end) || !endsFeature(lines[end]!, first, heading))) {
    end++;
  }
  const name = featureName(written, first.page, outline);
  const { text, tables } = spellTables(withoutTable(lines.slice(next, end)), spells);
  return { feature: { level, name, page: first.page, body: text, tables }, end };
}

function isTableCaption(line: Line): boolean {
  return isCapitalsHeading(line) && TABLE_CAPTION.test(squeeze(line.text));
}

/** The caption, and the rows under it where they were left as text. */
function withoutTable(body: Line[]): Line[] {
  const caption = body.findIndex(isTableCaption);
  if (caption === -1) {
    return body;
  }
  const rows = body.slice(caption, caption + TABLE_REACH);
  const last = Math.max(0, rows.map((line) => LAST_ROWS.test(line.text)).lastIndexOf(true));
  return [...body.slice(0, caption), ...body.slice(caption + last + 1)];
}

/** A bookmark with the same letters spells the name as the book means it. */
function featureName(written: string, page: number, outline: OutlineEntry[]): string {
  const bare = (title: string) => title.replace(/^level\s*\d+\s*:\s*/i, '');
  const bookmark = outline.find((entry) =>
    Math.abs(entry.page - page) <= 1 && letters(bare(entry.title)) === letters(written));
  if (bookmark) {
    const title = bare(bookmark.title);
    return uncapitalised(title);
  }
  return uncapitalised(written);
}

/** A heading set in capitals is written as a name. */
function uncapitalised(heading: string): string {
  if (heading === heading.toUpperCase()) {
    return titleCase(heading);
  }
  return heading;
}
