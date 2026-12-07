import { Injectable, signal } from '@angular/core';

import { EN, type Catalog } from '@/i18n/en';
import {
  hasMessage,
  isLocale,
  translate,
  type Locale,
  type MessageRef,
} from '@/i18n/messages';

const UI_LOCALE_KEY = 'ember-codex.ui-locale';

/** The renderer's catalogue. English ships in the bundle so the first paint
 *  never waits on a fetch; Spanish is a separate chunk loaded when selected.
 *  The selected locale is renderer state and survives a restart through local
 *  storage. */
@Injectable({ providedIn: 'root' })
export class LocaleService {
  private readonly selected = signal<Locale>(initialLocale());
  private readonly catalogs = signal<Partial<Record<Locale, Catalog>>>({});

  readonly locale = this.selected.asReadonly();

  constructor() {
    this.applyDocumentLang(this.selected());
  }

  /** Bootstrap awaits this before the first route paints, so a reader whose
   *  language is not English never sees English chrome first. English resolves
   *  immediately because it ships in the bundle. */
  async ready(): Promise<void> {
    try {
      await this.ensureCatalog(this.selected());
    } catch (error) {
      // A failed chunk leaves the English fallback and a working app; the
      // stored choice is kept so the next launch retries.
      console.warn('locale: the catalogue could not be loaded', error);
    }
  }

  /** Throws when the catalogue chunk cannot load; the caller keeps the current
   *  language rather than mirroring a choice it cannot show. */
  async setLocale(next: Locale): Promise<void> {
    await this.ensureCatalog(next);
    if (next === this.selected()) return;
    this.selected.set(next);
    storeLocale(next);
    this.applyDocumentLang(next);
  }

  t(message: MessageRef): string {
    return translate(this.catalog(), message);
  }

  /** A stored key may name a message this build no longer has. Null tells the
   *  caller to keep the row's own fallback text, where the row carries one. */
  tStored(key: string, values: Record<string, string | number> | null): string | null {
    const catalog = this.catalog();
    if (!hasMessage(catalog, key)) return null;
    return translate(catalog, { key, values: values ?? undefined });
  }

  private catalog(): Catalog {
    return this.catalogs()[this.selected()] ?? EN;
  }

  private async ensureCatalog(locale: Locale): Promise<void> {
    if (locale === 'en') return;
    if (this.catalogs()['es'] !== undefined) return;
    const module = await import('@/i18n/es');
    this.catalogs.update((all) => ({ ...all, es: module.ES }));
  }

  private applyDocumentLang(locale: Locale): void {
    document.documentElement.lang = locale;
  }
}

function initialLocale(): Locale {
  const stored = readStoredLocale();
  if (stored !== null) return stored;
  // The first-run inference is stored too, so the database can mirror it and a
  // backup carries the language the player actually sees.
  const detected = preferredLocale();
  storeLocale(detected);
  return detected;
}

function readStoredLocale(): Locale | null {
  try {
    const stored = localStorage.getItem(UI_LOCALE_KEY);
    return isLocale(stored) ? stored : null;
  } catch {
    // Storage refused: the browser's languages are the only choice left.
    return null;
  }
}

/** First run: the browser's ordered language list decides, and a tag this
 *  build does not carry (`fr-FR`) is skipped rather than ending the search.
 *  The static splash in index.html reads the same list, so the pre-bundle
 *  frame and the app agree. */
function preferredLocale(): Locale {
  const tags =
    navigator.languages !== undefined && navigator.languages.length > 0
      ? navigator.languages
      : [navigator.language];
  for (const tag of tags) {
    const base = tag.split('-')[0].toLowerCase();
    if (isLocale(base)) return base;
  }
  return 'en';
}

function storeLocale(locale: Locale): void {
  try {
    localStorage.setItem(UI_LOCALE_KEY, locale);
  } catch {
    // A browser that refuses storage still switches for this session.
  }
}
