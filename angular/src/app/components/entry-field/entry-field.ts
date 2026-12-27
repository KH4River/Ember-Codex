import { Component, ElementRef, computed, inject, input, signal } from '@angular/core';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';

import {
  firstPicks,
  isLongList,
  narrowText,
  pickedOptions,
  pressOption,
  searchOptions,
  type ChoiceField,
  type FormField,
  type FormOption,
  type ManyField,
} from '@/authoring/form';
import { EntryEditor } from '@/authoring/entry-editor';
import { LocaleService } from '@/locale/locale.service';

/** One field of a content form, drawn by its kind. */
@Component({
  selector: 'app-entry-field',
  imports: [
    MatAutocompleteModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatSlideToggleModule,
  ],
  templateUrl: './entry-field.html',
  styleUrl: './entry-field.scss',
  host: { '[class.wide]': 'isWide()' },
})
export class EntryField {
  protected readonly locale = inject(LocaleService);
  protected readonly editor = inject(EntryEditor);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly field = input.required<FormField>();

  protected readonly isLong = computed(() => {
    const field = this.field();
    return (field.kind === 'choice' || field.kind === 'many') && isLongList(field);
  });
  protected readonly isWide = computed(() => {
    const field = this.field();
    if (field.kind === 'many' && this.isLong()) return true;
    return field.wide === true || (field.kind === 'text' && field.multiline === true);
  });

  /** What is typed to narrow a long list. Null shows the choice made. */
  protected readonly query = signal<string | null>(null);
  protected readonly results = computed(() => {
    const field = this.field();
    if (field.kind !== 'choice' && field.kind !== 'many') return { shown: [], found: 0 };
    return searchOptions(field.options, this.query() ?? '');
  });
  /** What the list leaves out, or null when it shows everything. */
  protected readonly narrow = computed(() =>
    narrowText(this.results(), this.query() ?? '', (message) => this.locale.t(message)),
  );
  protected readonly searching = signal(false);
  protected readonly showsAll = signal(false);

  protected readonly labelOf = (value: string | null): string => {
    const field = this.field();
    if (field.kind !== 'choice') return '';
    return field.options.find((option) => option.value === value)?.label ?? '';
  };

  protected choose(field: ChoiceField, value: string): void {
    this.query.set(null);
    this.editor.edit(field.change(value));
  }

  protected press(field: ManyField, value: string): void {
    this.editor.edit(pressOption(field, value));
  }

  protected shownPicks(field: ManyField): FormOption[] {
    const picked = pickedOptions(field);
    if (this.showsAll()) return picked;
    return firstPicks(picked);
  }

  /** The list stays open while the focus moves between its options. */
  protected leftList(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null;
    if (next === null || !this.host.nativeElement.contains(next)) this.closeList();
  }

  protected closeOnEscape(event: Event): void {
    if (!this.searching()) return;
    event.stopPropagation();
    this.closeList();
  }

  private closeList(): void {
    this.searching.set(false);
    this.query.set(null);
  }

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }
}
