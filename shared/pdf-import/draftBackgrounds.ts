import type { AbilityCode, PackBackground } from '../models/ContentPack';
import { bookLines, headingName } from './bookLines';
import { readEquipment, type ItemName } from './equipment';
import { grade } from './grade';
import { joinLines, slug, squeeze } from './prose';
import type { DraftEntry, DraftNote, Line, OutlineEntry, PdfBook } from './types';

export interface BackgroundVocabulary { skills: string[]; items: ItemName[] }

/** A label, however a scan spaced its letters. */
const LABEL = new RegExp(`(${['AbilityScores', 'Feat', 'SkillProficiencies', 'ToolProficiency', 'Equipment']
  .map((label) => [...label].join('\\s*')).join('|')})\\s*:`);
const ABILITIES: Record<string, AbilityCode> = {
  strength: 'STR', dexterity: 'DEX', constitution: 'CON', intelligence: 'INT', wisdom: 'WIS', charisma: 'CHA',
};

/** The lists a feat that grants spells may be taken for. */
const SPELL_LISTS = new Set(['cleric', 'druid', 'wizard']);

export function draftBackgrounds(
  book: PdfBook, vocabulary: BackgroundVocabulary, lines = bookLines(book.pages),
): DraftEntry<PackBackground>[] {
  return backgrounds(lines, book.outline).map((entry) => draftOne(entry, vocabulary));
}

interface Found { written: string; page: number; body: Line[] }

/** How far above its feat a background's ability scores stand. */
const FIELDS_REACH = 3;

/** Each background opens its fields with its ability scores, which splits them
 *  even where the scan lost a name drawn over the art. A feat with no scores
 *  above it opens one too, so a lost line cannot hand it a neighbour's fields. */
function openings(lines: Line[]): number[] {
  const scores = lines.map((line) => /^abilityscores:/.test(squeeze(line.text)));
  return lines.flatMap((line, index) => {
    const lostScores = /^feat:/.test(squeeze(line.text))
      && !scores.slice(Math.max(0, index - FIELDS_REACH), index).some(Boolean);
    if (scores[index] || lostScores) {
      return [index];
    }
    return [];
  });
}

function backgrounds(lines: Line[], outline: OutlineEntry[]): Found[] {
  const starts = openings(lines);
  return starts.map((start, i) => {
    const { page } = lines[start]!;
    const nth = starts.slice(0, i).filter((other) => lines[other]!.page === page).length;
    const written = bookmarked(outline, page)[nth] ?? headingName(lines[start - 1]!, outline);
    const end = starts[i + 1] ?? lines.length;
    return { written, page, body: lines.slice(start, end) };
  });
}

/** The bookmarks of this page that sit inside the background descriptions. */
function bookmarked(outline: OutlineEntry[], page: number): string[] {
  const section = outline.findIndex((entry) => squeeze(entry.title) === 'backgrounddescriptions');
  if (section === -1) {
    return [];
  }
  return outline.slice(section + 1).filter((entry) => entry.page === page).map((entry) => entry.title);
}

function draftOne(
  { written: name, page, body }: Found, vocabulary: BackgroundVocabulary,
): DraftEntry<PackBackground> {
  const key = slug(name);
  const fields = labelled(joinLines(body));
  const notes: DraftNote[] = [];
  const written = (label: string) => {
    const value = fields.get(squeeze(label));
    if (!value) {
      notes.push({ kind: 'not-found', field: label });
    }
    return value ?? '';
  };
  const abilities = written('Ability Scores').split(',')
    .flatMap((word) => ABILITIES[squeeze(word)] ?? []);
  const feat = featKey(written('Feat'));
  const listed = written('Skill Proficiencies').split(/,| and /).map(squeeze);
  const skills = vocabulary.skills.filter((skill) => listed.includes(skill.replace(/-/g, '')));
  const tool = written('Tool Proficiency');
  const chosen = /^choose/i.test(tool);
  if (chosen) {
    notes.push({ kind: 'unexpected-value', field: 'toolChoice', detail: tool });
  }
  const item = vocabulary.items.find((one) => squeeze(one.name).replace(/’/g, "'") === squeeze(tool).replace(/’/g, "'"));
  if (tool && !chosen && !item) {
    notes.push({ kind: 'unknown-words', field: 'tools', detail: tool });
  }
  const equipment = readEquipment(key, written('Equipment'), vocabulary.items);
  notes.push(...equipment.notes);
  return {
    entry: {
      key,
      name,
      abilities,
      originFeats: [`srd-5.2.1/${feat}`],
      skills: skills.map((skill) => ({ skill: `srd-5.2.1/${skill}` })),
      ...(item && { tools: [{ tool: `srd-5.2.1/${item.key}` }] }),
      startingEquipment: equipment.packages,
    },
    page,
    status: grade(notes),
    notes,
  };
}

/** "Magic Initiate (Cleric) (see chapter 5)": the spell list is part of which
 *  feat it is, and the pointer is not. */
function featKey(written: string): string {
  const [name = '', bracket = ''] = written.split('(');
  const list = squeeze(bracket.split(')')[0]!);
  if (SPELL_LISTS.has(list)) {
    return `${slug(name.trim())}-${list}`;
  }
  return slug(name.trim());
}

function labelled(text: string): Map<string, string> {
  const parts = text.split(new RegExp(LABEL, 'g'));
  const fields = new Map<string, string>();
  for (let i = 1; i < parts.length; i += 2) {
    fields.set(squeeze(parts[i]!), parts[i + 1]!.trim());
  }
  return fields;
}
