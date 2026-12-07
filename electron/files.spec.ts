import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  MAX_JSON_BYTES,
  assertJsonSize,
  readJsonFile,
  writeJsonFile,
} from './files';

/**
 * The Electron main-process file helpers have no Electron imports, so they run
 * under plain Node. The dialogs stay in ipc.ts, which has no harness.
 */
describe('JSON files (Electron main process)', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ember-json-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('writes and reads a file back unchanged', () => {
    const path = join(dir, 'homebrew.json');
    writeJsonFile(path, '{"format":"ember-codex.pack"}');

    expect(readJsonFile(path)).toBe('{"format":"ember-codex.pack"}');
  });

  it('accepts a file at the limit and refuses one byte more', () => {
    expect(() => assertJsonSize(MAX_JSON_BYTES)).not.toThrow();
    expect(() => assertJsonSize(MAX_JSON_BYTES + 1)).toThrow(/at most/);
  });

  it('states the limit in the language it is given', () => {
    expect(() => assertJsonSize(MAX_JSON_BYTES + 1, 'es')).toThrow(/como máximo/);
  });
});
