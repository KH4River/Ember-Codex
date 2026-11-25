import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';

import type { JsonFilesApi, OpenedJson } from '@/api/JsonFilesApi';

/**
 * The renderer's file seam: pick the platform driver once and forward. The
 * choice and the Capacitor plugins are deferred to the first call, so desktop
 * never loads them.
 */
@Injectable({ providedIn: 'root' })
export class JsonFilesService implements JsonFilesApi {
  private api?: Promise<JsonFilesApi>;

  async openJson(): Promise<OpenedJson | null> {
    return (await this.files()).openJson();
  }

  async saveJson(contents: string, suggestedName: string): Promise<boolean> {
    return (await this.files()).saveJson(contents, suggestedName);
  }

  private files(): Promise<JsonFilesApi> {
    this.api ??= JsonFilesService.create();
    return this.api;
  }

  private static async create(): Promise<JsonFilesApi> {
    const desktop = window.electronAPI?.jsonFiles;
    if (desktop !== undefined) {
      return desktop;
    }
    if (Capacitor.isNativePlatform()) {
      const { CapacitorJsonFilesDriver } = await import('./capacitor-json-files.driver');
      return new CapacitorJsonFilesDriver();
    }
    throw new Error('opening and saving JSON files needs the desktop or mobile app');
  }
}
