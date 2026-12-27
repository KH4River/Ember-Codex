import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatMenuModule } from '@angular/material/menu';
import { MatSelectModule } from '@angular/material/select';

import {
  contentGroups,
  emptyText,
  isEditable,
  kindOptions,
  openedPreview,
  shownOptions,
  type ContentRow,
  type OpenedEntry,
} from '@/authoring/contentStore';
import type { EntryStart, SavedEntry } from '@/authoring/entryForm';
import type { MessageRef } from '@/i18n/messages';
import type { ContentKind } from '@/models/Authoring';
import { AuthoringService } from '@/authoring/authoring.service';
import { AppMenu } from '@/components/app-menu/app-menu';
import { EntryForm } from '@/components/entry-form/entry-form';
import { SidePanel } from '@/components/side-panel/side-panel';
import { LocaleService } from '@/locale/locale.service';

interface OpenForm {
  kind: ContentKind;
  start: EntryStart;
}

/** Everything the player can write: what is there on the left, the form of one
 *  entry in the middle, and how it reads on the right. */
@Component({
  selector: 'app-creation-page',
  imports: [
    AppMenu,
    EntryForm,
    MatButtonModule,
    MatFormFieldModule,
    MatMenuModule,
    MatSelectModule,
    SidePanel,
  ],
  templateUrl: './creation-page.html',
  styleUrl: './creation-page.scss',
})
export class CreationPage {
  protected readonly locale = inject(LocaleService);
  private readonly t = (message: MessageRef) => this.locale.t(message);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly content = inject(AuthoringService).content();
  protected readonly state = signal(this.content.state());

  protected readonly kinds = computed(() => kindOptions(this.t));
  protected readonly packs = computed(() => shownOptions(this.state(), this.t));
  protected readonly groups = computed(() => contentGroups(this.state(), this.t));
  protected readonly empty = computed(() => emptyText(this.state(), this.t));
  protected readonly notice = computed(() => {
    const { notice } = this.state();
    if (notice === null) return null;
    return this.t(notice);
  });

  protected readonly writing = signal<OpenForm | null>(null);
  private readonly form = viewChild(EntryForm);
  protected readonly panelOpen = signal(true);

  /** The chosen entry, unless the form was typed in since. */
  protected readonly chosen = computed(() => this.state().opened);
  protected readonly editable = computed(() => {
    const chosen = this.chosen();
    return chosen !== null && isEditable(this.state(), chosen.summary);
  });
  protected readonly preview = computed(() => {
    const chosen = this.chosen();
    if (chosen !== null) return openedPreview(chosen, this.t);
    return this.form()?.preview() ?? null;
  });

  constructor() {
    const leave = this.content.subscribe(() => this.state.set(this.content.state()));
    inject(DestroyRef).onDestroy(leave);
    void this.content.read();
  }

  // ---- the list ----

  protected show(pack: string): void {
    this.content.show(pack);
  }

  protected search(event: Event): void {
    this.content.search((event.target as HTMLInputElement).value);
  }

  protected clearSearch(): void {
    this.content.search('');
  }

  protected toggle(kind: ContentKind): void {
    this.content.toggleKind(kind);
  }

  protected arrow(open: boolean): string {
    if (open) return 'expand_less';
    return 'expand_more';
  }

  protected async choose({ ref, kind }: ContentRow): Promise<void> {
    this.panelOpen.set(true);
    await this.content.open(ref, kind);
    this.reveal('.preview');
  }

  // ---- the form ----

  protected writeNew(kind: ContentKind): Promise<void> {
    return this.write({ kind, start: { mode: 'new' } });
  }

  protected writeChosen(mode: 'edit' | 'copy', { summary }: OpenedEntry): Promise<void> {
    return this.write({ kind: summary.kind, start: { mode, ref: summary.ref } });
  }

  private async write(next: OpenForm): Promise<void> {
    if (!(await this.mayLeave())) return;
    this.content.say(null);
    this.content.close();
    this.writing.set(next);
    this.reveal('.middle');
  }

  /** On a narrow window the parts stack, so what was opened may be off screen. */
  private reveal(part: '.middle' | '.preview'): void {
    const scroll = () => {
      const opened = this.host.nativeElement.querySelector(part)!;
      const { top } = opened.getBoundingClientRect();
      if (top < 0 || top > window.innerHeight / 2) opened.scrollIntoView();
    };
    afterNextRender(scroll, { injector: this.injector });
  }

  /** Typing brings the preview back to what is being written. */
  protected touched(): void {
    if (this.chosen() !== null) this.content.close();
  }

  protected saved({ ref, kind }: SavedEntry): void {
    void this.content.saved(ref, kind);
  }

  /** Asked by the router too, so a link cannot throw away what was typed. */
  mayLeave(): Promise<boolean> {
    return this.form()?.mayLeave() ?? Promise.resolve(true);
  }

  // ---- deleting ----

  protected askDelete(): void {
    this.content.askDelete();
  }

  protected keep(): void {
    this.content.keep();
  }

  protected async remove({ summary }: OpenedEntry): Promise<void> {
    const removed = await this.content.remove();
    if (removed && this.form()?.writes(summary.ref)) this.writing.set(null);
  }
}
