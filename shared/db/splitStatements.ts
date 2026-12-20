/**
 * One statement per element, for a driver that runs one at a time: op-sqlite in
 * the React Native shell, and @capacitor-community/sqlite on Android, whose
 * UtilsSQLite.getStatementsArray these four steps model. A migration that would
 * break either shell breaks `npm test` instead of the app on a device.
 */
export function splitStatements(sql: string): string[] {
  const chunks = sql.split(';\n').map((chunk) => chunk.trim());
  // A chunk that is exactly END is the tail of a trigger body, and belongs to
  // the statement before it. Both triggers in 001 need this.
  for (let i = chunks.length - 1; i >= 0; i--) {
    if (chunks[i] === 'END') {
      chunks[i - 1] = `${chunks[i - 1]}; END`;
      chunks.splice(i, 1);
    }
  }
  return chunks
    .map((chunk) =>
      chunk
        .split('\n')
        .map((line) => line.replace(/--.*$/, '').trim())
        .filter(Boolean)
        .join(' ')
    )
    .map((statement) => (statement.endsWith(';') ? statement : `${statement};`));
}
