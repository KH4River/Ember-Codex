/// <reference lib="webworker" />

import type { DatabaseApi } from '@/api/DatabaseApi';
import type { AdvantagePreference, RollKind } from '@/models/Advantage';
import { createDatabaseApi } from '@/api/createDatabaseApi';
import { scheduleDatabaseCalls } from '@/api/scheduleDatabaseCalls';
import type { DatabasePort } from '@/db/DatabasePort';
import { openDatabase } from '@/db/openDatabase';
import { ensureSrdContent } from '@/srd/ensureSrdContent';
import type { Character } from '@/models/Character';
import type { SheetCombatSave } from '@/models/Sheet';
import type { Locale } from '@/i18n/messages';
import type { Accent, Scheme } from '@/models/Theme';
import type { CharacterImportTextOptions } from '@/characters/importCharacterText';
import type { ImportTextOptions } from '@/packs/importPackText';

import type {
  ApiRequest,
  ApiResponse,
  BootFailedMessage,
  BootProgressMessage,
  BootReadyMessage,
  ConnectMessage,
  ImportProgressMessage,
} from './database.protocol';
import { RpcDatabasePort } from './database.port.rpc';

const worker = self as unknown as DedicatedWorkerGlobalScope;

let resolveRpc: ((port: MessagePort) => void) | undefined;
const rpcReady = new Promise<MessagePort>((resolve) => {
  resolveRpc = resolve;
});

let connection: Promise<DatabasePort> | undefined;
let uiLocale: Locale | undefined;
function port(): Promise<DatabasePort> {
  connection ??= rpcReady.then(async (messagePort) => {
    const rpc = new RpcDatabasePort(messagePort);
    const database = await openDatabase(rpc);
    await ensureSrdContent(database, uiLocale, (progress) => {
      const message: BootProgressMessage = {
        kind: 'boot-progress',
        phase: progress.phase,
        percent: progress.percent,
        rowsWritten: progress.rowsWritten,
      };
      worker.postMessage(message);
    });
    return database;
  });
  return connection;
}

const api = scheduleDatabaseCalls(createDatabaseApi(port));

worker.addEventListener('message', (event: MessageEvent) => {
  const message = event.data as ConnectMessage | ApiRequest;
  if (message.kind === 'connect') {
    uiLocale = message.uiLocale;
    resolveRpc?.(message.port);
    worker.postMessage({ kind: 'ready' });
    void announceBoot();
    return;
  }
  void handle(message);
});

/** The renderer paints before this resolves; these messages move it from the
 *  boot screen to the app, or to a readable failure with a retry. */
async function announceBoot(): Promise<void> {
  try {
    await port();
    const ready: BootReadyMessage = { kind: 'boot-ready' };
    worker.postMessage(ready);
  } catch (error) {
    const failure: BootFailedMessage = {
      kind: 'boot-failed',
      error: error instanceof Error ? error.message : String(error),
    };
    worker.postMessage(failure);
  }
}

async function handle(request: ApiRequest): Promise<void> {
  try {
    const value = await call(request);
    const response: ApiResponse = { kind: 'api-result', id: request.id, ok: true, value };
    worker.postMessage(response);
  } catch (error) {
    const response: ApiResponse = {
      kind: 'api-result',
      id: request.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
    worker.postMessage(response);
  }
}

function call(request: ApiRequest): Promise<unknown> {
  switch (request.method) {
    case 'listAbilities':
      return api.listAbilities();
    case 'listPacks':
      return api.listPacks();
    case 'getSettings':
      return api.getSettings();
    case 'setUiLocale':
      return api.setUiLocale(request.args[0] as Locale);
    case 'setUiScheme':
      return api.setUiScheme(request.args[0] as Scheme);
    case 'setUiAccent':
      return api.setUiAccent(request.args[0] as Accent);
    case 'setRollPreference':
      return api.setRollPreference(
        request.args[0] as RollKind,
        request.args[1] as AdvantagePreference,
      );
    case 'importPack': {
      const [contents, options] = request.args as [string, ImportTextOptions | undefined];
      return api.importPack(contents, options, (progress) => {
        const message: ImportProgressMessage = {
          kind: 'import-progress',
          id: request.id,
          progress,
        };
        worker.postMessage(message);
      });
    }
    case 'exportPack':
      return api.exportPack(request.args[0] as string, request.args[1] as Locale | undefined);
    case 'importTranslation':
      return api.importTranslation(
        request.args[0] as string,
        request.args[1] as Locale | undefined,
      );
    case 'applyContentLanguage':
      return api.applyContentLanguage(request.args[0] as Locale);
    case 'removePack':
      return api.removePack(request.args[0] as string, request.args[1] as Locale | undefined);
    case 'listPackEntries':
      return api.listPackEntries();
    case 'loadPackEntry':
      return api.loadPackEntry(...(request.args as Parameters<DatabaseApi['loadPackEntry']>));
    case 'listAuthoringOptions':
      return api.listAuthoringOptions();
    case 'createPack':
      return api.createPack(...(request.args as Parameters<DatabaseApi['createPack']>));
    case 'editPack':
      return api.editPack(...(request.args as Parameters<DatabaseApi['editPack']>));
    case 'savePackEntry':
      return api.savePackEntry(...(request.args as Parameters<DatabaseApi['savePackEntry']>));
    case 'deletePackEntry':
      return api.deletePackEntry(...(request.args as Parameters<DatabaseApi['deletePackEntry']>));
    case 'listCharacters':
      return api.listCharacters();
    case 'loadCharacter':
      return api.loadCharacter(request.args[0] as string);
    case 'loadSheet':
      return api.loadSheet(request.args[0] as string);
    case 'saveCombatState':
      return api.saveCombatState(
        request.args[0] as string,
        request.args[1] as SheetCombatSave,
      );
    case 'saveCharacter':
      return api.saveCharacter(
        request.args[0] as Character,
        request.args[1] as Locale | undefined,
      );
    case 'deleteCharacter':
      return api.deleteCharacter(request.args[0] as string);
    case 'exportCharacter':
      return api.exportCharacter(
        request.args[0] as string,
        request.args[1] as Locale | undefined,
      );
    case 'importCharacter': {
      const [contents, options] = request.args as [
        string,
        CharacterImportTextOptions | undefined,
      ];
      return api.importCharacter(contents, options);
    }
    case 'exportBundle':
      return api.exportBundle();
    case 'restoreBundle':
      return api.restoreBundle(
        request.args[0] as string,
        request.args[1] as Locale | undefined,
      );
    case 'listOrigins':
      return api.listOrigins();
    case 'listClasses':
      return api.listClasses();
    case 'listCreationContent':
      return api.listCreationContent();
    case 'listPremades':
      return api.listPremades();
    case 'listClassOptions':
      return api.listClassOptions(request.args[0] as string);
    case 'getSpeciesDetail':
      return api.getSpeciesDetail(request.args[0] as string);
    case 'sqliteVersion':
      return api.sqliteVersion();
    default:
      return Promise.reject(new Error(`unknown database method: ${String(request.method)}`));
  }
}
