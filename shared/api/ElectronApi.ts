import type { DatabaseApi } from './DatabaseApi';
import type { JsonFilesApi } from './JsonFilesApi';
import type { PortraitFilesApi } from './PortraitFilesApi';
import type { RulebookApi } from './RulebookApi';

/** The preload surface. `electron/preload.ts` and the renderer's `window`
 *  declaration both use it, so a drift on either side is a type error. */
export interface ElectronApi {
  rendererReady(): void;
  database: DatabaseApi;
  jsonFiles: JsonFilesApi;
  portraitFiles: PortraitFilesApi;
  rulebook: RulebookApi;
}
