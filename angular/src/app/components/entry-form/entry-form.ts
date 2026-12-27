import {
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
  type OnInit,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';

import {
  canStartFrom,
  fixedPack,
  formTitle,
  hasUnsaved,
  packOptions,
  type EntryForm as Form,
  type EntryStart,
  type SavedEntry,
} from '@/authoring/entryForm';
import { entryPreview } from '@/authoring/preview';
import type { MessageRef } from '@/i18n/messages';
import type { ContentKind, PackDetails } from '@/models/Authoring';
import type { Ref } from '@/models/ContentPack';
import { EntryEditor } from '@/authoring/entry-editor';
import { EntryBody } from '@/components/entry-body/entry-body';
import { ListSearch } from '@/components/list-search/list-search';
import { PackDetailsFields } from '@/components/pack-details/pack-details';
import { LocaleService } from '@/locale/locale.service';

/** The form of one entry: the pack it goes to, what it says and does, and the
 *  save. A page and a dialog show the same one. */
@Component({
  selector: 'app-entry-form',
  imports: [
    EntryBody,
    ListSearch,
    MatButtonModule,
    MatFormFieldModule,
    MatSelectModule,
    PackDetailsFields,
  ],
  providers: [EntryEditor],
  templateUrl: './entry-form.html',
  styleUrl: './entry-form.scss',
})
export class EntryForm implements OnInit {
  protected readonly locale = inject(LocaleService);
  protected readonly editor = inject(EntryEditor);
  private readonly t = (message: MessageRef) => this.locale.t(message);
  private form!: Form;

  readonly kind = input.required<ContentKind>();
  readonly start = input.required<EntryStart>();
  readonly saved = output<SavedEntry>();
  readonly closed = output<void>();
  /** Something was typed, so a page shows this entry and not another. */
  readonly touched = output<void>();

  protected readonly state = this.editor.state;
  protected readonly title = computed(() => {
    const state = this.state();
    if (state === null) return '';
    return formTitle(state, this.t);
  });
  protected readonly packs = computed(() => {
    const state = this.state();
    if (state === null) return [];
    return packOptions(state, this.t);
  });
  protected readonly fixedPack = computed(() => {
    const state = this.state();
    if (state === null) return null;
    return fixedPack(state, this.t);
  });
  protected readonly startsFrom = computed(() => {
    const state = this.state();
    return state !== null && canStartFrom(state);
  });
  protected readonly saveLabel = computed(() => {
    if (this.state()?.saving) return this.locale.t({ key: 'authoring.saving' });
    return this.locale.t({ key: 'authoring.save' });
  });

  /** The entry as it reads so far, for a page to show beside the form. */
  readonly preview = computed(() => {
    const state = this.state();
    if (state === null || state.options === null) return null;
    return entryPreview(state.draft, this.editor.body());
  });

  /** Answers whoever waits to know if the form may close. */
  protected readonly leaving = signal<((go: boolean) => void) | null>(null);
  private readonly refusal = viewChild<ElementRef<HTMLElement>>('refusal');

  constructor() {
    effect(() => this.refusal()?.nativeElement.focus());
    effect(() => {
      if (this.state()?.changed) this.touched.emit();
    });
  }

  ngOnInit(): void {
    this.form = this.editor.start(this.kind(), this.start());
  }

  protected choosePack(slug: string): void {
    this.form.choosePack(slug);
  }

  protected nameNewPack(change: Partial<PackDetails>): void {
    this.form.nameNewPack(change);
  }

  protected startFrom(ref: Ref | ''): void {
    void this.form.startFrom(ref);
  }

  protected closeInside(steps: number): void {
    this.editor.path.update((path) => path.slice(0, steps));
  }

  protected async save(): Promise<void> {
    const saved = await this.form.save();
    if (saved !== null) this.saved.emit(saved);
  }

  protected async cancel(): Promise<void> {
    if (await this.mayLeave()) this.closed.emit();
  }

  /** Whether the form may close, asking first when that loses something. */
  mayLeave(): Promise<boolean> {
    if (!hasUnsaved(this.form.state())) return Promise.resolve(true);
    this.leaving()?.(false);
    return new Promise((answer) => this.leaving.set(answer));
  }

  writes(ref: Ref): boolean {
    return this.state()?.ref === ref;
  }

  protected answerLeave(go: boolean): void {
    this.leaving()?.(go);
    this.leaving.set(null);
  }
}
