import { Injectable, signal } from '@angular/core';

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

/** The brightness and accent this device shows, read from renderer storage so
 *  the page paints the stored choice rather than the shipped one.
 *  `ThemePreferenceService` mirrors both into the database; the Electron window
 *  and its splash follow the OS until the renderer paints. */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly selectedScheme = signal<Scheme>(initialScheme());
  private readonly selectedAccent = signal<Accent>(initialAccent());

  readonly scheme = this.selectedScheme.asReadonly();
  readonly accent = this.selectedAccent.asReadonly();

  constructor() {
    this.applyScheme(this.selectedScheme());
    this.applyAccent(this.selectedAccent());
  }

  setScheme(next: Scheme): void {
    if (next === this.selectedScheme()) return;
    this.selectedScheme.set(next);
    store(UI_SCHEME_KEY, next);
    this.applyScheme(next);
  }

  setAccent(next: Accent): void {
    if (next === this.selectedAccent()) return;
    this.selectedAccent.set(next);
    store(UI_ACCENT_KEY, next);
    this.applyAccent(next);
  }

  private applyScheme(scheme: Scheme): void {
    document.documentElement.dataset['scheme'] = scheme;
  }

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
