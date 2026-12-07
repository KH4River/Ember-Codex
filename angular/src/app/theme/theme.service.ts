import { DestroyRef, Injectable, inject, signal } from '@angular/core';

import {
  DEFAULT_ACCENT,
  DEFAULT_SCHEME,
  isAccent,
  isScheme,
  type Accent,
  type Scheme,
} from '@/models/Theme';

const UI_SCHEME_KEY = 'ember-codex.ui-scheme';
const UI_ACCENT_KEY = 'ember-codex.ui-accent';
/** The first theme build stored brightness under this key. */
const LEGACY_UI_THEME_KEY = 'ember-codex.ui-theme';

/** The brightness and accent this device shows. Renderer storage decides what
 *  the page paints; `system` follows `prefers-color-scheme` and is reapplied
 *  when the OS changes. `ThemePreferenceService` mirrors the choice into the
 *  database, and the Electron window's own splash follows the OS until the
 *  page paints. */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly destroyRef = inject(DestroyRef);
  private readonly selectedScheme = signal<Scheme>(initialScheme());
  private readonly selectedAccent = signal<Accent>(initialAccent());
  private readonly media: MediaQueryList | null;

  readonly scheme = this.selectedScheme.asReadonly();
  readonly accent = this.selectedAccent.asReadonly();

  constructor() {
    this.media = readDarkMedia();
    this.applyScheme();
    this.applyAccent(this.selectedAccent());
    this.media?.addEventListener('change', this.onSystemChange);
    this.destroyRef.onDestroy(() => {
      this.media?.removeEventListener('change', this.onSystemChange);
    });
  }

  setScheme(next: Scheme): void {
    if (next === this.selectedScheme()) return;
    this.selectedScheme.set(next);
    store(UI_SCHEME_KEY, next);
    this.applyScheme();
  }

  setAccent(next: Accent): void {
    if (next === this.selectedAccent()) return;
    this.selectedAccent.set(next);
    store(UI_ACCENT_KEY, next);
    this.applyAccent(next);
  }

  /** The CSS only understands the resolved brightness; `system` is a choice,
   *  not a colour scheme. */
  private applyScheme(): void {
    document.documentElement.dataset['scheme'] = this.effectiveScheme();
  }

  private effectiveScheme(): 'dark' | 'light' {
    const selected = this.selectedScheme();
    if (selected !== 'system') return selected;
    if (this.media === null) return 'dark';
    return this.media.matches ? 'dark' : 'light';
  }

  private readonly onSystemChange = (): void => {
    if (this.selectedScheme() === 'system') {
      this.applyScheme();
    }
  };

  private applyAccent(accent: Accent): void {
    document.documentElement.dataset['accent'] = accent;
  }
}

function initialScheme(): Scheme {
  const stored = readStored(UI_SCHEME_KEY) ?? readStored(LEGACY_UI_THEME_KEY);
  return isScheme(stored) ? stored : DEFAULT_SCHEME;
}

function initialAccent(): Accent {
  const stored = readStored(UI_ACCENT_KEY);
  return isAccent(stored) ? stored : DEFAULT_ACCENT;
}

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    // Storage refused: the shipped theme is the only choice left.
    return null;
  }
}

function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // A browser that refuses storage still switches for this session.
  }
}

function readDarkMedia(): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return null;
  }
  return window.matchMedia('(prefers-color-scheme: dark)');
}
