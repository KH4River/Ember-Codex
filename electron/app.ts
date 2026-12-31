import { app, BrowserWindow, dialog, nativeTheme } from 'electron';
import { fork } from 'node:child_process';
import { join } from 'node:path';

import type { PackFile } from '../shared/models/ContentPack';
import { suggested } from '../shared/pdf-import/suggest';
import { SRD_PACK_JSON } from '../shared/srd/srdPack';
import { enableWriteAheadLog, openDatabase, openReader } from '../shared/db/openDatabase';
import { ensureSrdContent } from '../shared/srd/ensureSrdContent';

import { GameDatabase } from './database';
import { MainDatabaseApi } from './database-api';
import { ElectronDatabasePort } from './database-port';
import { registerDatabaseIpc, registerFileIpc, registerRulebookIpc } from './ipc';
import { mainTranslate } from './messages';
import { createReadingJob, type ReadingJob, type Suggester, type WorkerMessage, type WorkerRequest } from './reading-job';
import { askSuggestionModel, startReadingModel, startSuggestionModel } from './reading-model';
import { draftFile, type DraftFile } from './draft-file';
import { reviewPages } from './review-pages';

/** Where the Angular dev server runs. Must match the "serve" target. */
const DEV_SERVER_URL = 'http://localhost:4200/';

/** `ng serve` binds late on a cold build, and a cold build on a slow machine
 *  takes longer than a minute, so the wait is generous. */
const DEV_SERVER_TIMEOUT_MS = 120_000;

/** A refused connection answers in a millisecond, so this is cheap enough to
 *  look like a spinner rather than a poll. */
const DEV_SERVER_POLL_MS = 250;

/** Painted while the renderer is not ready. It is inline so the window never
 *  shows Chromium's connection-error page: waiting on a navigating `loadURL`
 *  meant the error page committed and `did-finish-load` fired for it. */
const splashHtml = (hint: string, loading: string): string => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Ember Codex</title>
    <style>
      :root { color-scheme: light dark; }
      html, body { height: 100%; margin: 0; }
      body {
        display: grid;
        place-items: center;
        background: light-dark(#f7f9fc, #111418);
        color: light-dark(#1a1c1e, #e2e2e6);
        font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
      }
      .splash { display: flex; flex-direction: column; align-items: center; gap: 1rem; }
      .name { font-size: 1.35rem; font-weight: 600; letter-spacing: 0.02em; }
      .hint { font-size: 0.85rem; opacity: 0.65; }
      .spinner {
        width: 28px;
        height: 28px;
        border: 3px solid light-dark(#c6d7e3, #2c3a45);
        border-top-color: light-dark(#9c3624, #ffb4a1);
        border-radius: 50%;
        animation: spin 0.9s linear infinite;
      }
      @keyframes spin { to { transform: rotate(360deg); } }
      @media (prefers-reduced-motion: reduce) { .spinner { animation: none; } }
    </style>
  </head>
  <body>
    <div class="splash">
      <div class="spinner" role="status" aria-label="${loading}"></div>
      <div class="name">Ember Codex</div>
      <div class="hint">${hint}</div>
    </div>
  </body>
</html>`;

/** Matches the splash painted by `splashHtml`, so the window never flashes the
 *  wrong surface colour before the page paints. */
const splashBackground = (): string => {
  if (nativeTheme.shouldUseDarkColors) {
    return '#111418';
  }
  return '#f7f9fc';
};

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const isDevServerUp = async (url: string): Promise<boolean> => {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(1000) });
    await response.body?.cancel();
    return response.ok;
  } catch {
    return false;
  }
};

const waitForDevServer = async (url: string, timeoutMs: number): Promise<boolean> => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isDevServerUp(url)) {
      return true;
    }
    await sleep(DEV_SERVER_POLL_MS);
  }
  return false;
};

const showSplash = (win: BrowserWindow, hint?: string): Promise<void> => {
  const t = mainTranslate();
  const url = `data:text/html;charset=utf-8,${encodeURIComponent(
    splashHtml(hint ?? t({ key: 'splash.starting' }), t({ key: 'splash.loading' })),
  )}`;
  return win.loadURL(url);
};

/**
 * Waits for `ng serve` to answer before navigating, so the splash stays on
 * screen instead of a failed navigation. Chromium keeps the splash painted
 * until the dev server document commits. The splash finishes loading first: a
 * second navigation that starts while it is still in flight can be rejected as
 * aborted, which a server that is already up makes likely.
 */
const loadDevServer = async (win: BrowserWindow): Promise<void> => {
  await showSplash(win);
  const up = await waitForDevServer(DEV_SERVER_URL, DEV_SERVER_TIMEOUT_MS);
  if (win.isDestroyed()) {
    return;
  }
  if (!up) {
    console.error(`gave up waiting for ${DEV_SERVER_URL} -- is "npm run serve" running?`);
    void showSplash(win, mainTranslate()({ key: 'splash.devServerFailed' }));
    return;
  }
  try {
    await win.loadURL(DEV_SERVER_URL);
  } catch (error) {
    console.error(`could not load ${DEV_SERVER_URL}`, error);
    if (!win.isDestroyed()) {
      void showSplash(win, mainTranslate()({ key: 'splash.loadFailed' }));
    }
  }
};

/** The reading model stands beside the player's data, or where a developer
 *  says. */
const modelDirectory = (): string =>
  process.env['EMBER_READER_DIR'] ?? join(app.getPath('userData'), 'reader');

const startWorker = (request: WorkerRequest, send: (message: WorkerMessage) => void) => {
  // A plain Node process: in an Electron one pdf.js takes itself for a browser.
  const worker = fork(join(__dirname, 'reading-worker.js'));
  worker.on('message', (message) => send(message as WorkerMessage));
  worker.on('error', (error) => send({ type: 'error', message: error.message }));
  // A worker that dies without an answer must not leave the reading running.
  worker.on('exit', (code) => send({ type: 'error', message: `the reader stopped (${code})` }));
  worker.send(request);
  return { kill: () => void worker.kill() };
};

/** Null where the suggestion model is not installed, so nothing is asked. */
const startSuggester = (): Promise<Suggester> | null =>
  startSuggestionModel(modelDirectory())?.then(({ url, stop }) => ({
    stop,
    suggest: (draft, tick) => suggested(draft, (sentence) => askSuggestionModel(url, sentence), srdSpellNames(), tick),
  })) ?? null;

function srdSpellNames(): { name: string; ref: string }[] {
  const { spells = [] } = JSON.parse(SRD_PACK_JSON) as PackFile;
  return spells.map(({ key, name }) => ({ name, ref: `srd-5.2.1/${key}` }));
}

const createReading = (drafts: DraftFile): ReadingJob => createReadingJob({
  drafts,
  startModel: () => startReadingModel(modelDirectory()),
  startSuggester,
  startWorker,
  onChange: (state) => {
    for (const win of BrowserWindow.getAllWindows()) {
      win.webContents.send('rulebook:state', state);
    }
  },
});

const createWindow = () => {
  const win = new BrowserWindow({
    show: false,
    // Matches the splash so the window never flashes white before it paints.
    backgroundColor: splashBackground(),
    // The Reload and Toggle Developer Tools accelerators live in the menu, so
    // removing the menu removes them too. Hide the bar instead and let Alt
    // reveal it.
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(app.getAppPath(), 'electron', 'build', 'electron', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // start window maximized
  win.maximize();

  // show once there is something to show. The splash is local, so this fires
  // in milliseconds rather than after the dev server's cold build.
  win.once('ready-to-show', () => win.show());

  // open Angular app with hot module reloading in development mode
  // and in production build when in prod mode
  if (app.isPackaged) {
    const index = join(
      app.getAppPath(),
      'angular',
      'dist',
      'ember-codex',
      'browser',
      'index.html',
    );
    void win.loadFile(index).catch((error) => {
      console.error('could not load the packaged app', error);
      if (!win.isDestroyed()) {
        void showSplash(win, mainTranslate()({ key: 'splash.loadFailed' }));
      }
    });
    return;
  }
  console.log(`waiting for the dev server at ${DEV_SERVER_URL}`);
  void loadDevServer(win);
};

app.whenReady().then(async () => {
  // Main owns the database and the schema. The renderer gets typed operations
  // over IPC; it never sees a port, a statement or a migration.
  const path = join(app.getPath('userData'), 'dnd.db');
  const connect = (readOnly: boolean) =>
    new ElectronDatabasePort(new GameDatabase(path, { readOnly }));
  let writer: ElectronDatabasePort;
  let reader: ElectronDatabasePort;
  let bulk: ElectronDatabasePort;
  try {
    writer = connect(false);
    await enableWriteAheadLog(writer);
    await openDatabase(writer);
    await ensureSrdContent(writer);
    // The readers open last, so they never see a half-migrated schema.
    reader = connect(true);
    bulk = connect(true);
    await openReader(reader);
    await openReader(bulk);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    dialog.showErrorBox(
      'Ember Codex',
      mainTranslate()({ key: 'error.databaseOpen', values: { detail: message } }),
    );
    app.quit();
    return;
  }

  registerDatabaseIpc(new MainDatabaseApi(writer, reader, bulk));
  // The writer closes last, which folds the write-ahead log back into the file.
  app.on('will-quit', () => {
    void reader.close();
    void bulk.close();
    void writer.close();
  });
  registerFileIpc();
  const drafts = draftFile(join(app.getPath('userData'), 'rulebook-draft.json'));
  const reading = createReading(drafts);
  const pages = reviewPages(drafts, modelDirectory());
  registerRulebookIpc(reading, drafts, pages);
  app.on('will-quit', () => {
    reading.stop();
    pages.close();
  });

  createWindow();

  // macOS apps generally continue running even without any windows open, so this
  // opens a new window if none is available and the app is activated
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

// quitting the app when there are no windows open on non-macOS platforms
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
