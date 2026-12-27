import { Component, computed, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';

import type { FormPart } from '@/authoring/form';
import type { Ref } from '@/models/ContentPack';
import { EntryEditor } from '@/authoring/entry-editor';
import { LocaleService } from '@/locale/locale.service';

/** The columns before the nine spell levels. */
const PLAIN_COLUMNS = 2;

/** What a caster has at each level, a cell for each number. */
@Component({
  selector: 'app-entry-level-table',
  imports: [MatButtonModule, MatFormFieldModule, MatSelectModule],
  templateUrl: './entry-level-table.html',
  styleUrl: './entry-level-table.scss',
})
export class EntryLevelTable {
  protected readonly locale = inject(LocaleService);
  protected readonly editor = inject(EntryEditor);

  readonly part = input.required<Extract<FormPart, { kind: 'levels' }>>();
  protected readonly plain = computed(() => this.part().columns.slice(0, PLAIN_COLUMNS));
  protected readonly slots = computed(() => this.part().columns.slice(PLAIN_COLUMNS));
  /** The class whose table waits for a yes before it replaces this one. */
  protected readonly replacing = signal<Ref | null>(null);

  protected sameAs(ref: Ref): void {
    if (this.part().isEmpty) this.editor.sameTableAs(ref);
    else this.replacing.set(ref);
  }

  protected replace(ref: Ref): void {
    this.replacing.set(null);
    this.editor.sameTableAs(ref);
  }

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  /** Enter and the arrows move between levels; Tab moves along one. */
  protected move(event: Event, level: number, column: number): void {
    event.preventDefault();
    const table = (event.target as Element).closest('table');
    table?.querySelector<HTMLInputElement>(`[data-cell="${level}/${column}"]`)?.select();
  }
}
