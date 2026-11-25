/** A JSON file the user chose, already read as text. */
export interface OpenedJson {
  name: string;
  contents: string;
}

/** The file seam. Desktop answers it from the main process, mobile from the
 *  Capacitor picker. Neither side names a path, and neither side knows which
 *  format the text holds: packs and characters share it. */
export interface JsonFilesApi {
  openJson(): Promise<OpenedJson | null>;
  saveJson(contents: string, suggestedName: string): Promise<boolean>;
}
