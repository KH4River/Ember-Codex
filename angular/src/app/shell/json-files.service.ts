import { Injectable, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';

import type { JsonFilesApi, OpenedJson } from '@/api/JsonFilesApi';
import { LocaleService } from '@/locale/locale.service';

/**
 * The renderer's file seam: pick the platform driver once and forward. The
 * choice and the Capacitor plugins are deferred to the first call, so desktop
 * never loads them.
 */
@Injectable({ providedIn: 'root' })
export class JsonFilesService implements JsonFilesApi {
  private readonly locale = inject(LocaleService);
  private api?: Promise<JsonFilesApi>;

  async openJson(): Promise<OpenedJson | null> {
    return (await this.files()).openJson(this.locale.locale());
  }

  async saveJson(contents: string, suggestedName: string): Promise<boolean> {
    return (await this.files()).saveJson(contents, suggestedName, this.locale.locale());
  }

  private files(): Promise<JsonFilesApi> {
    this.api ??= this.create();
    return this.api;
  }

  private async create(): Promise<JsonFilesApi> {
    const desktop = window.electronAPI?.jsonFiles;
    if (desktop !== undefined) {
      return desktop;
    }
    if (Capacitor.isNativePlatform()) {
      const { CapacitorJsonFilesDriver } = await import('./capacitor-json-files.driver');
      return new CapacitorJsonFilesDriver((message) => this.locale.t(message));
    }
    throw new Error(this.locale.t({ key: 'error.filesUnavailable' }));
  }
}
