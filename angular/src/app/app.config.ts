import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import {
  provideRouter,
  withComponentInputBinding,
  withHashLocation,
  withInMemoryScrolling,
} from '@angular/router';

import { LocaleService } from './locale/locale.service';

import { routes } from './app.routes';

// Bootstrap never waits on the database. The root component paints a boot
// screen and BootService opens the database and seeds the content behind it, so
// a first launch on a phone shows progress instead of an empty window.
//
// The one thing bootstrap does wait for is the catalogue the stored language
// names: English ships in the bundle, so this is an immediate no-op for it, and
// a reader of another language gets that language's first frame instead of
// English labels that flip a moment later.
export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideAppInitializer(() => inject(LocaleService).ready()),
    // The packaged app loads index.html from disk with a relative base, so a
    // path URL cannot be reloaded; the hash keeps every route inside the shell.
    provideRouter(
      routes,
      withComponentInputBinding(),
      withHashLocation(),
      withInMemoryScrolling({ anchorScrolling: 'enabled' }),
    ),
  ],
};
