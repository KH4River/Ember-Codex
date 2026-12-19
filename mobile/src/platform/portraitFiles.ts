import { keepLocalCopy, pick, types } from '@react-native-documents/picker';

import { cancelled } from './jsonFiles';

/** The system's image picker. The picture is copied into the app's own folder,
 *  so it stays after the original moves; null when the player backs out. */
export async function pickPortrait(): Promise<string | null> {
  try {
    const [file] = await pick({ type: [types.images] });
    const [copy] = await keepLocalCopy({
      files: [{ uri: file.uri, fileName: `portrait-${Date.now()}.jpg` }],
      destination: 'documentDirectory',
    });
    if (copy.status !== 'success') throw new Error(copy.copyError);
    return copy.localUri;
  } catch (error) {
    if (cancelled(error)) return null;
    throw error;
  }
}
