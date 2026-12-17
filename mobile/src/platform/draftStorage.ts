import {
  DocumentDirectoryPath,
  exists,
  readFile,
  unlink,
  writeFile,
} from '@dr.pogodin/react-native-fs';

import type { DraftStorage } from '../../../shared/characters/creationDraft';

const PATH = `${DocumentDirectoryPath}/character-draft.json`;

/** The phone's draft, kept in the app's own files. */
export const draftStorage: DraftStorage = {
  async read() {
    if (!(await exists(PATH))) return null;
    return readFile(PATH, 'utf8');
  },

  write: (text) => writeFile(PATH, text, 'utf8'),

  async remove() {
    if (await exists(PATH)) await unlink(PATH);
  },
};
