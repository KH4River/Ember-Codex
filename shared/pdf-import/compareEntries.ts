/** How drafts of one kind do against entries already known to be right. */
export interface EntryComparison {
  matched: number;
  missed: string[];
  added: string[];
  fields: Record<string, { right: number; compared: number; wrong: string[] }>;
}

type Named = { key: string; name: string };

export function compareEntries<T extends Named>(
  drafted: (Partial<T> & Named)[], known: T[], fields: (keyof T & string)[],
): EntryComparison {
  const report: EntryComparison = { matched: 0, missed: [], added: [], fields: {} };
  const byName = new Map(drafted.map((entry) => [letters(entry.name), entry]));
  for (const expected of known) {
    const found = byName.get(letters(expected.name));
    if (!found) {
      report.missed.push(expected.key);
      continue;
    }
    byName.delete(letters(expected.name));
    report.matched++;
    for (const field of fields) {
      const wanted = expected[field];
      if (wanted === undefined || wanted === null) {
        continue;
      }
      const score = report.fields[field] ??= { right: 0, compared: 0, wrong: [] };
      score.compared++;
      if (canonical(found[field]) === canonical(wanted)) {
        score.right++;
      } else {
        score.wrong.push(expected.key);
      }
    }
  }
  report.added = [...byName.values()].map((entry) => entry.key);
  return report;
}

/** One text for a value, whatever its order, spacing and punctuation. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonical).sort().join()}]`;
  }
  if (value && typeof value === 'object') {
    return canonical(Object.entries(value).map(([key, item]) => `${key}:${canonical(item)}`));
  }
  return String(value).replace(/srd-5\.2\.1\//g, '').toLowerCase().replace(/[^\p{L}\p{N}:\[\],]/gu, '');
}

function letters(name: string): string {
  return name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}
