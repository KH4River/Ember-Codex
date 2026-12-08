import type { PackSpell } from '../models/ContentPack';
import type { DraftSpell } from './types';

export interface FieldScore { field: string; compared: number; correct: number; wrongKeys: string[] }
export interface Comparison {
  matched: number;
  unmatched: string[];                              // reference keys not found
  fields: FieldScore[];
  good: { compared: number; correct: number };      // fields of `good` entries only
  spells: SpellScore;
}
/** Per spell: a `good` one is wrong when any compared field of it is. */
export interface SpellScore {
  found: number; good: number; goodScored: number; goodWrong: number; goodWrongKeys: string[];
}

/** Left out: the SRD pack holds no material costs and lists a class's spells on
 *  the class, and scaling and healing are not mapped. */
const COMPARED = [
  'spellLevel', 'school', 'castingTime', 'spellRange', 'duration', 'concentration', 'ritual',
  'verbal', 'somatic', 'material', 'description', 'save', 'attack', 'damage', 'damageTypes',
] as const;
type ComparedField = (typeof COMPARED)[number];

export function compareSpells(draft: DraftSpell[], reference: PackSpell[]): Comparison {
  const byName = new Map(draft.map((entry) => [letters(entry.spell.name), entry]));
  const result: Comparison = {
    matched: 0,
    unmatched: [],
    fields: COMPARED.map((field) => ({ field, compared: 0, correct: 0, wrongKeys: [] })),
    good: { compared: 0, correct: 0 },
    spells: {
      found: draft.length,
      good: draft.filter((entry) => entry.status === 'good').length,
      goodScored: 0,
      goodWrong: 0,
      goodWrongKeys: [],
    },
  };
  for (const expected of reference) {
    const entry = byName.get(letters(expected.name));
    if (entry) {
      result.matched++;
      scoreSpell(entry, expected, result);
    } else {
      result.unmatched.push(expected.key);
    }
  }
  return result;
}

function letters(name: string): string {
  return name.toLowerCase().replace(/\P{L}/gu, '');
}

function scoreSpell(entry: DraftSpell, expected: PackSpell, result: Comparison): void {
  let allCorrect = true;
  COMPARED.forEach((field, index) => {
    if (entry.spell[field] === undefined && expected[field] === undefined) {
      return;
    }
    const correct = isSame(field, entry.spell[field], expected[field]);
    count(result.fields[index]!, correct);
    if (!correct) {
      allCorrect = false;
      result.fields[index]!.wrongKeys.push(expected.key);
    }
    if (entry.status === 'good') {
      count(result.good, correct);
    }
  });
  if (entry.status === 'good') {
    countGoodSpell(result.spells, expected.key, allCorrect);
  }
}

function countGoodSpell(score: SpellScore, key: string, allCorrect: boolean): void {
  score.goodScored++;
  if (!allCorrect) {
    score.goodWrong++;
    score.goodWrongKeys.push(key);
  }
}

function count(score: { compared: number; correct: number }, correct: boolean): void {
  score.compared++;
  if (correct) {
    score.correct++;
  }
}

function isSame(field: ComparedField, drafted: unknown, expected: unknown): boolean {
  if (field === 'description') {
    return holdsMostWords(String(drafted ?? ''), String(expected ?? ''));
  }
  if (typeof drafted === 'string' && typeof expected === 'string') {
    return drafted.trim().toLowerCase() === expected.trim().toLowerCase();
  }
  return canonical(drafted) === canonical(expected);
}

/** At least 95% of the reference's words appear in the draft. */
function holdsMostWords(drafted: string, expected: string): boolean {
  const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const present = new Set(words(drafted));
  const wanted = words(expected);
  return wanted.filter((word) => present.has(word)).length >= wanted.length * 0.95;
}

/** JSON with every object's keys in order, so that equal values read equal. */
function canonical(value: unknown): string | undefined {
  return JSON.stringify(value, (_, item: unknown) => {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      return Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)));
    }
    return item;
  });
}
