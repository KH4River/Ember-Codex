import { NativeModules } from 'react-native';
import {
  errorCodes,
  isErrorWithCode,
  keepLocalCopy,
  pick,
  types,
} from '@react-native-documents/picker';
import { CachesDirectoryPath, readFile, writeFile } from '@dr.pogodin/react-native-fs';

import type { JsonFilesApi, OpenedJson } from '../../../shared/api/JsonFilesApi';

/** The system's file picker for reading and share sheet for writing, each
 *  through a copy in the cache. */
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

  /** A cache file handed to the system share sheet. */
  async saveJson(contents: string, suggestedName: string): Promise<boolean> {
    const path = `${CachesDirectoryPath}/${suggestedName}`;
    await writeFile(path, contents, 'utf8');
    return NativeModules.ShareFile.share(path, suggestedName);
  },
};

export function cancelled(error: unknown): boolean {
  return isErrorWithCode(error) && error.code === errorCodes.OPERATION_CANCELED;
}
