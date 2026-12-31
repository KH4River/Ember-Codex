import { NgTemplateOutlet } from '@angular/common';
import { Component, ElementRef, computed, inject, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';

import { abilityLabel, schoolLabel } from '@/i18n/vocabulary';
import { LocaleService } from '@/locale/locale.service';
import { mechanicLines, proposalLines } from '@/packs/mechanicLines';
import type { PackFeature, PackSubclass, SpellSchool } from '@/models/ContentPack';
import { fieldsFor, valueAt, type Control, type Field } from '@/packs/reviewFields';
import type { DraftNote } from '@/pdf-import/types';
import { slug } from '@/pdf-import/prose';

import { ReviewService } from './review.service';
import { STATUS_ICONS } from './status-icons';

/** Fields whose values the app already names. */
const VALUE_NAMES: Record<string, string | undefined> = {
  size: 'size', armourTypes: 'armour', 'armour.armourType': 'armour',
};

interface Noted { note: DraftNote; index: number }

/** The selected entry's fields, each with what the reader doubts about it. */
@Component({
  selector: 'app-review-form',
  imports: [NgTemplateOutlet, MatButtonModule, MatCheckboxModule, MatFormFieldModule, MatInputModule, MatSelectModule],
  templateUrl: './review-form.html',
  styleUrl: './review-form.scss',
})
export class ReviewForm {
  protected readonly locale = inject(LocaleService);
  protected readonly review = inject(ReviewService);
  protected readonly icons = STATUS_ICONS;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly showPage = output<number>();
  readonly showRule = output<DraftNote>();
  /** The JSON field last typed wrong. */
  protected readonly badJson = signal<string | null>(null);

  protected readonly entry = this.review.selected;
  /** What the entry will do on the sheet, to hold against its text. */
  protected readonly reads = computed(() => {
    const one = this.entry();
    if (!one) {
      return [];
    }
    return mechanicLines(one, (message) => this.locale.t(message));
  });

  protected readonly fields = computed(() => {
    const one = this.entry();
    if (!one || one.status === 'missing') {
      return [];
    }
    return fieldsFor(one.kind, one.entry);
  });

  private readonly noted = computed((): Noted[] =>
    (this.entry()?.notes ?? []).map((note, index) => ({ note, index })));
  /** Notes that belong to no field on the form. */
  protected readonly loose = computed(() => {
    const shown = new Set(this.fields().map((field) => field.path.split('.')[0]));
    return this.noted().filter(({ note }) => !shown.has(note.field));
  });

  protected notesFor({ path }: Field): Noted[] {
    const [head] = path.split('.');
    // A weapon's or armour's notes sit under its first field.
    const first = this.fields().find((field) => field.path.split('.')[0] === head);
    if (first?.path !== path) {
      return [];
    }
    return this.noted().filter(({ note }) => note.field === head);
  }

  protected sentence({ note }: Noted): string {
    return this.locale.t({
      key: `review.note.${note.kind}`,
      values: { field: this.review.label(note.field), value: shown(note.detail) },
    });
  }

  protected readonly proposals = computed(() => this.entry()?.notes.filter((note) => note.proposal).length ?? 0);

  protected proposal({ note }: Noted): string {
    const lines = proposalLines(this.entry()!, note, (message) => this.locale.t(message));
    return this.locale.t({ key: 'review.proposes', values: { what: lines.join(', ') } });
  }

  /** Clearing a doubt about a sentence says it changes nothing. */
  protected dismissal({ note }: Noted): string {
    if (note.sentence) {
      return this.locale.t({ key: 'review.noEffect' });
    }
    return this.locale.t({ key: 'review.looksRight' });
  }

  protected other(note: DraftNote): string {
    return shown(note.detail);
  }

  protected value(path: string): unknown {
    return valueAt(this.entry()!.entry, path);
  }

  protected list<T>(path: string): T[] {
    return (this.value(path) as T[] | undefined) ?? [];
  }

  protected readonly subclasses = computed(() => this.list<PackSubclass>('subclasses'));

  protected asFeatures(list: unknown): PackFeature[] {
    return list as PackFeature[];
  }

  protected writer(path: string): (next: PackFeature[]) => void {
    return (next) => this.write(path, next);
  }

  protected subclassWriter(index: number): (features: PackFeature[]) => void {
    return (features) => this.write('subclasses', this.subclassChanged(index, { features }));
  }

  protected renameSubclass(index: number, name: string): void {
    this.write('subclasses', this.subclassChanged(index, { name }));
  }

  private subclassChanged(index: number, change: Partial<PackSubclass>): PackSubclass[] {
    return replaced(this.subclasses(), index, { ...this.subclasses()[index]!, ...change });
  }

  protected option(path: string, value: string | number): string {
    const t = (message: Parameters<LocaleService['t']>[0]) => this.locale.t(message);
    if (path === 'spellcastingAbility' || path === 'savingThrows' || path === 'abilities') {
      return abilityLabel(String(value), String(value), t);
    }
    if (path === 'school') {
      return schoolLabel(value as SpellSchool, t);
    }
    const name = String(value).replace(/^.*\//, '');
    return this.locale.tStored(`${VALUE_NAMES[path] ?? 'review.value'}.${name}`, null) ?? name.replace(/_/g, ' ');
  }

  protected write(path: string, value: unknown): void {
    this.review.store.setValue(path, value);
  }

  protected writeText(path: string, text: string): void {
    let value: string | undefined = text;
    if (!text && path !== 'name') {
      value = undefined;
    }
    this.write(path, value);
  }

  protected writeNumber(path: string, text: string): void {
    let value: number | undefined;
    if (text.trim() !== '' && Number.isFinite(Number(text))) {
      value = Number(text);
    }
    this.write(path, value);
  }

  protected json(path: string): string {
    return JSON.stringify(this.value(path), null, 1) ?? '';
  }

  protected writeJson(path: string, text: string): void {
    this.badJson.set(null);
    if (!text.trim()) {
      this.write(path, undefined);
      return;
    }
    try {
      this.write(path, JSON.parse(text));
    } catch {
      this.badJson.set(path);
    }
  }

  /** Makes this field the one a box is read into. */
  protected aim(path: string, control: Control): void {
    this.review.target.set({
      label: this.review.label(path),
      long: control === 'long',
      write: (text, append) => {
        if (control === 'number') {
          this.writeBoxedNumber(path, text);
          return;
        }
        const held = String(this.value(path) ?? '');
        if (append && held) {
          this.writeText(path, `${held}\n\n${text}`);
        } else {
          this.writeText(path, text);
        }
      },
    });
  }

  /** The first number in the box; a box without one changes nothing. */
  private writeBoxedNumber(path: string, text: string): void {
    const found = /\d+(?:\.\d+)?/.exec(text);
    if (found) {
      this.write(path, Number(found[0]));
    }
  }

  protected aimFeature(features: PackFeature[], index: number, change: (next: PackFeature[]) => void): void {
    const feature = features[index]!;
    this.review.target.set({
      label: feature.name,
      long: true,
      write: (text, append) => {
        let description = text;
        if (append && feature.description) {
          description = `${feature.description}\n\n${text}`;
        }
        change(replaced(features, index, { ...feature, description }));
      },
    });
  }

  protected changed(features: PackFeature[], index: number, change: Partial<PackFeature>): PackFeature[] {
    return replaced(features, index, { ...features[index]!, ...change });
  }

  protected removed<T>(list: T[], index: number): T[] {
    return list.filter((_, i) => i !== index);
  }

  protected added(features: PackFeature[], name: string): PackFeature[] {
    const key = `${slug(name)}-feature-${features.length + 1}`;
    return [...features, { key, name: '', description: '', level: null }];
  }

  protected level(text: string): number | null {
    return Number(text) || null;
  }

  /** Box it: aims at the field, then on to the page. */
  protected boxIt({ path, control }: Field): void {
    this.aim(path, control);
    this.showPage.emit(this.entry()!.page);
  }

  /** A field is built anew for another entry, so nothing typed carries over. */
  protected trackOf({ path }: Field): string {
    return `${this.entry()!.id}:${path}`;
  }

  focusFirst(): void {
    const element = this.host.nativeElement;
    const control = element.querySelector<HTMLElement>('.doubted input, .doubted textarea, .doubted mat-select')
      ?? element.querySelector<HTMLElement>('input, textarea, mat-select');
    control?.focus();
  }
}

function replaced<T>(list: T[], index: number, next: T): T[] {
  return list.map((item, i) => {
    if (i === index) {
      return next;
    }
    return item;
  });
}

/** A note's detail as the player reads it: the other reading is kept as JSON. */
function shown(detail: string | undefined): string {
  if (detail === undefined) {
    return '';
  }
  try {
    const value: unknown = JSON.parse(detail);
    if (typeof value === 'string') {
      return value;
    }
    return JSON.stringify(value);
  } catch {
    return detail;
  }
}
