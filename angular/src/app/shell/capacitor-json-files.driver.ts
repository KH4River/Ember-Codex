import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { FilePicker } from '@capawesome/capacitor-file-picker';

import type { JsonFilesApi, OpenedJson } from '@/api/JsonFilesApi';
import type { MessageRef } from '@/i18n/messages';

type Translate = (message: MessageRef) => string;

/** Mobile adapter: the system picker for reading, and a cache file handed to
 *  the system share sheet for writing. The app cannot see what the user does
 *  inside that sheet. */
export class CapacitorJsonFilesDriver implements JsonFilesApi {
  constructor(private readonly t: Translate) {}

  async openJson(): Promise<OpenedJson | null> {
    // Android 9 and older call .json octet-stream, and some document providers
    // do the same on any version.
    const picked = await FilePicker.pickFiles({
      types: ['application/json', 'application/octet-stream'],
      limit: 1,
    });
    const file = picked.files[0];
    if (file === undefined) {
      return null;
    }
    if (file.webPath === undefined) {
      throw new Error(
        this.t({ key: 'error.fileUnreadable', values: { file: file.name } }),
      );
    }

    // fetch reads the file as text without loading it as base64 into memory.
    const response = await fetch(file.webPath);
    return { name: file.name, contents: await response.text() };
  }

  async saveJson(contents: string, suggestedName: string): Promise<boolean> {
    const { value: canShare } = await Share.canShare();
    if (!canShare) {
      return false;
    }

    // The cache directory is app-owned and is where Android shares from.
    await Filesystem.writeFile({
      path: suggestedName,
      data: contents,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });
    const { uri } = await Filesystem.getUri({ path: suggestedName, directory: Directory.Cache });
    try {
      await Share.share({ title: suggestedName, url: uri });
    } catch (error) {
      // Dismissing the sheet is a cancellation, not a failed export.
      if (error instanceof Error && error.message === 'Share canceled') {
        return false;
      }
      throw error;
    }
    return true;
  }
}
