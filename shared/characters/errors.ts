/** The two refusals the character importer raises. They are separate because
 *  a malformed file and a database that cannot hold it need different answers. */

/** Carries every problem found, so one error can list them all. */
export class CharacterValidationError extends Error {
  constructor(readonly problems: string[]) {
    super(summarise('this character file cannot be imported', problems));
    this.name = 'CharacterValidationError';
  }
}

/** Carries every blocker found: a missing pack, a missing row, or a choice the
 *  database refuses. Nothing has been written when one is thrown. */
export class CharacterImportError extends Error {
  constructor(readonly blockers: string[]) {
    super(summarise('this character cannot be written', blockers));
    this.name = 'CharacterImportError';
  }
}

function summarise(prefix: string, items: string[]): string {
  if (items.length === 1) return `${prefix}: ${items[0]}`;
  const listed = items.map((item) => `  - ${item}`).join('\n');
  return `${prefix}, ${items.length} blockers:\n${listed}`;
}
