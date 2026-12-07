import type { DatabaseApi } from '@/api/DatabaseApi';
import type { Locale } from '@/i18n/messages';
import type { ImportProgress } from '@/packs/importPack';

/** The worker owns shared/db; the main thread owns the Capacitor connection.
 *  These are the only two messages that cross each channel. */
export type PortMethod = 'open' | 'exec' | 'run' | 'runMany' | 'all' | 'get' | 'close';

export interface ConnectMessage {
  kind: 'connect';
  port: MessagePort;
  /** The language the renderer will show, so the seed installs that edition
   *  instead of the database's default and the app never sees it swap. */
  uiLocale: Locale;
}

export interface ReadyMessage {
  kind: 'ready';
}

/** The worker seeds the database before it answers the first API call. These
 *  keep the renderer informed without exposing a port or a statement. */
export interface BootProgressMessage {
  kind: 'boot-progress';
  /** The content step in the UI language, e.g. "Writing classes". */
  phase: string;
  /** Whole-seed progress, 0 to 100. */
  percent: number;
  rowsWritten: number;
}

export interface BootReadyMessage {
  kind: 'boot-ready';
}

export interface BootFailedMessage {
  kind: 'boot-failed';
  error: string;
}

export interface ApiRequest {
  kind: 'api';
  id: number;
  method: keyof DatabaseApi;
  args: unknown[];
}

/** The import runs in the worker, so its progress travels as data keyed by the
 *  request that asked for it. */
export interface ImportProgressMessage {
  kind: 'import-progress';
  id: number;
  progress: ImportProgress;
}

export type ApiResponse =
  | { kind: 'api-result'; id: number; ok: true; value: unknown }
  | { kind: 'api-result'; id: number; ok: false; error: string };

export interface PortRequest {
  kind: 'port';
  id: number;
  method: PortMethod;
  args: unknown[];
}

export type PortResponse =
  | { kind: 'port-result'; id: number; ok: true; value: unknown }
  | { kind: 'port-result'; id: number; ok: false; error: string };

export type MainToWorker = ConnectMessage | ApiRequest | PortResponse;
export type WorkerToMain =
  | ReadyMessage
  | BootProgressMessage
  | BootReadyMessage
  | BootFailedMessage
  | ImportProgressMessage
  | ApiResponse
  | PortRequest;
