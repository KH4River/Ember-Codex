/// <reference lib="webworker" />

import { createDatabaseApi } from '@/api/createDatabaseApi';
import type { DatabasePort } from '@/db/DatabasePort';
import { openDatabase } from '@/db/openDatabase';
import { ensureSrdContent } from '@/srd/ensureSrdContent';
import type { Character } from '@/models/Character';
import type { SheetCombatSave } from '@/models/Sheet';
import type { CharacterImportTextOptions } from '@/characters/importCharacterText';
import type { ImportTextOptions } from '@/packs/importPackText';

import type { ApiRequest, ApiResponse, ConnectMessage } from './database.protocol';
import { RpcDatabasePort } from './database.port.rpc';

const worker = self as unknown as DedicatedWorkerGlobalScope;

let resolveRpc: ((port: MessagePort) => void) | undefined;
const rpcReady = new Promise<MessagePort>((resolve) => {
  resolveRpc = resolve;
});

let connection: Promise<DatabasePort> | undefined;
function port(): Promise<DatabasePort> {
  connection ??= rpcReady.then(async (rpc) => {
    const database = await openDatabase(new RpcDatabasePort(rpc));
    await ensureSrdContent(database);
    return database;
  });
  return connection;
}

const api = createDatabaseApi(port);
let queue: Promise<void> = Promise.resolve();

worker.addEventListener('message', (event: MessageEvent) => {
  const message = event.data as ConnectMessage | ApiRequest;
  if (message.kind === 'connect') {
    resolveRpc?.(message.port);
    worker.postMessage({ kind: 'ready' });
    return;
  }
  queue = queue.then(
    () => handle(message),
    () => handle(message),
  );
});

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
    case 'importPack': {
      const [contents, options] = request.args as [string, ImportTextOptions | undefined];
      return api.importPack(contents, options);
    }
    case 'exportPack':
      return api.exportPack(request.args[0] as string);
    case 'removePack':
      return api.removePack(request.args[0] as string);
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
      return api.saveCharacter(request.args[0] as Character);
    case 'deleteCharacter':
      return api.deleteCharacter(request.args[0] as string);
    case 'exportCharacter':
      return api.exportCharacter(request.args[0] as string);
    case 'importCharacter': {
      const [contents, options] = request.args as [
        string,
        CharacterImportTextOptions | undefined,
      ];
      return api.importCharacter(contents, options);
    }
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
