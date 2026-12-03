import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';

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
    provideRouter(routes, withComponentInputBinding()),
  ],
};
