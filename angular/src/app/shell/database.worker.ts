/// <reference lib="webworker" />

import { createDatabaseApi } from '@/api/createDatabaseApi';
import type { DatabasePort, DatabaseStatement } from '@/db/DatabasePort';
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

/** Counts the rows the seed writes so the boot screen can say how far it is.
 *  Everything else is a plain pass-through to the real port. */
class ProgressPort implements DatabasePort {
  constructor(
    private readonly port: DatabasePort,
    private readonly wroteRows: (rows: number) => void,
  ) {}

  open(): Promise<void> {
    return this.port.open();
  }

  exec(sql: string): Promise<void> {
    return this.port.exec(sql);
  }

  async run(sql: string, params?: readonly unknown[]): Promise<void> {
    await this.port.run(sql, params);
    this.wroteRows(1);
  }

  async runMany(statements: readonly DatabaseStatement[]): Promise<void> {
    await this.port.runMany(statements);
    this.wroteRows(statements.length);
  }

  all<T>(sql: string, params?: readonly unknown[]): Promise<T[]> {
    return this.port.all<T>(sql, params);
  }

  get<T>(sql: string, params?: readonly unknown[]): Promise<T | undefined> {
    return this.port.get<T>(sql, params);
  }

  close(): Promise<void> {
    return this.port.close();
  }
}

let connection: Promise<DatabasePort> | undefined;
function port(): Promise<DatabasePort> {
  connection ??= rpcReady.then(async (messagePort) => {
    const rpc = new RpcDatabasePort(messagePort);
    let rowsWritten = 0;
    const progress = new ProgressPort(rpc, (rows) => {
      rowsWritten += rows;
      const message: BootProgressMessage = { kind: 'boot-progress', rowsWritten };
      worker.postMessage(message);
    });
    const database = await openDatabase(progress);
    await ensureSrdContent(progress);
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
    void announceBoot();
    return;
  }
  queue = queue.then(
    () => handle(message),
    () => handle(message),
  );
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
