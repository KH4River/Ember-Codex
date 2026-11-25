import { readFileSync, statSync, writeFileSync } from 'node:fs';

/** The guard is a wrong-file guard, not a rule: any real pack or character
 *  file is far below it. */
export const MAX_JSON_BYTES = 16 * 1024 * 1024;

export function assertJsonSize(bytes: number): void {
  if (bytes > MAX_JSON_BYTES) {
    throw new RangeError(`a JSON file must be at most ${MAX_JSON_BYTES} bytes, got ${bytes}`);
  }
}

export function readJsonFile(path: string): string {
  assertJsonSize(statSync(path).size);
  const contents = readFileSync(path, 'utf8');
  assertJsonSize(Buffer.byteLength(contents, 'utf8'));
  return contents;
}

export function writeJsonFile(path: string, contents: string): void {
  assertJsonSize(Buffer.byteLength(contents, 'utf8'));
  writeFileSync(path, contents, 'utf8');
}
