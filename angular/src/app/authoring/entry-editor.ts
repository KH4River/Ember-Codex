import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';

import { contextMaker } from '@/authoring/context';
import {
  entryBody,
  tableOptions,
  type EntryForm,
  type EntryFormState,
  type EntryStart,
} from '@/authoring/entryForm';
import {
  openedRows,
  stepInto,
  type Edit,
  type FormAdd,
  type FormBody,
  type RowStep,
} from '@/authoring/form';
import type { MessageRef } from '@/i18n/messages';
import type { ContentKind } from '@/models/Authoring';
import type { Ref } from '@/models/ContentPack';

import { LocaleService } from '@/locale/locale.service';
import { AuthoringService } from './authoring.service';

const NOTHING: FormBody = { fields: [], parts: [], adds: [] };

/** One form and the record open in it. The form provides it, so its fields and
 *  parts at any depth share it. */
@Injectable()
export class EntryEditor {
  private readonly authoring = inject(AuthoringService);
  private readonly locale = inject(LocaleService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly t = (message: MessageRef) => this.locale.t(message);
  private form!: EntryForm;

  private readonly current = signal<EntryFormState | null>(null);
  readonly state = this.current.asReadonly();
  /** Where the open record is, outermost first. */
  readonly path = signal<readonly RowStep[]>([]);

  private readonly options = computed(() => this.current()?.options ?? null);
  private readonly makeContext = computed(() => {
    const options = this.options();
    if (options === null) return null;
    return contextMaker(options, this.t);
  });

  readonly body = computed<FormBody>(() => {
    const state = this.current();
    const makeContext = this.makeContext();
    if (state === null || makeContext === null) return NOTHING;
    return entryBody(state.kind, state.draft, makeContext(state.kind, state.draft));
  });
  readonly opened = computed(() => openedRows(this.body(), this.path()));
  readonly tables = computed(() => {
    const state = this.current();
    if (state === null) return [];
    return tableOptions(state);
  });

  start(kind: ContentKind, start: EntryStart): EntryForm {
    this.form = this.authoring.form(kind, start);
    this.current.set(this.form.state());
    const leave = this.form.subscribe(() => this.current.set(this.form.state()));
    this.destroyRef.onDestroy(leave);
    void this.form.open();
    return this.form;
  }

  edit(edit: Edit): void {
    this.form.edit(edit);
  }

  /** Adds a part to the record at `at` and opens what it makes. */
  add({ edit, opens }: FormAdd, at: readonly RowStep[]): void {
    this.form.edit(edit);
    if (opens !== null) this.path.set([...at, opens]);
  }

  openIn(at: readonly RowStep[]): RowStep | null {
    return stepInto(this.path(), at);
  }

  sameTableAs(ref: Ref): void {
    void this.form.sameTableAs(ref);
  }
}
