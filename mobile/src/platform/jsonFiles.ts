import {
  errorCodes,
  isErrorWithCode,
  keepLocalCopy,
  pick,
  saveDocuments,
  types,
} from '@react-native-documents/picker';
import { CachesDirectoryPath, readFile, writeFile } from '@dr.pogodin/react-native-fs';

import type { JsonFilesApi, OpenedJson } from '../../../shared/api/JsonFilesApi';

/** The system's file pickers. A file is read from, or written to, a copy in the
 *  cache, since the chosen place is only a content address. */
export const jsonFiles: JsonFilesApi = {
  async openJson(): Promise<OpenedJson | null> {
    try {
      // JSON files reach Android under several types, so none is asked for.
      const [file] = await pick({ type: [types.allFiles] });
      const name = file.name ?? 'import.json';
      const [copy] = await keepLocalCopy({
        files: [{ uri: file.uri, fileName: name }],
        destination: 'cachesDirectory',
      });
      if (copy.status !== 'success') throw new Error(copy.copyError);
      const path = decodeURIComponent(copy.localUri.replace('file://', ''));
      return { name, contents: await readFile(path, 'utf8') };
    } catch (error) {
      if (cancelled(error)) return null;
      throw error;
    }
  },

  async saveJson(contents: string, suggestedName: string): Promise<boolean> {
    const path = `${CachesDirectoryPath}/${suggestedName}`;
    await writeFile(path, contents, 'utf8');
    try {
      const [saved] = await saveDocuments({
        sourceUris: [`file://${encodeURI(path)}`],
        fileName: suggestedName,
        mimeType: 'application/json',
      });
      if (saved.error !== null) throw new Error(saved.error);
      return true;
    } catch (error) {
      if (cancelled(error)) return false;
      throw error;
    }
  },
};

function cancelled(error: unknown): boolean {
  return isErrorWithCode(error) && error.code === errorCodes.OPERATION_CANCELED;
}
