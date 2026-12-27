import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatMenuModule } from '@angular/material/menu';

import {
  menuGroups,
  menuText,
  rowGroups,
  type Edit,
  type FormAdd,
  type FormBody,
  type FormRow,
  type RowStep,
} from '@/authoring/form';
import { EntryEditor } from '@/authoring/entry-editor';
import { EntryField } from '@/components/entry-field/entry-field';
import { EntryLevelTable } from '@/components/entry-level-table/entry-level-table';
import { LocaleService } from '@/locale/locale.service';

/** One record of a content form: its fields, the parts it has, and the menu of
 *  the ones it can still get. A record inside it is drawn the same way. */
@Component({
  selector: 'app-entry-body',
  imports: [EntryField, EntryLevelTable, MatButtonModule, MatMenuModule],
  templateUrl: './entry-body.html',
  styleUrl: './entry-body.scss',
})
export class EntryBody {
  protected readonly locale = inject(LocaleService);
  protected readonly editor = inject(EntryEditor);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  readonly source = input.required<{ body: () => FormBody }>();
  /** Where this record is in the entry. */
  readonly at = input<readonly RowStep[]>([]);
  /** How many titled records are around it. */
  readonly depth = input(0);

  protected readonly body = computed(() => this.source().body());
  protected readonly menu = computed(() => menuGroups(this.body().adds));
  protected readonly menuLabel = computed(() =>
    menuText(this.body(), (message) => this.locale.t(message)),
  );
  protected readonly rowGroups = rowGroups;
  /** The row that waits for a yes before it is removed. */
  protected readonly asking = signal<string | null>(null);

  protected isOpen(part: string, { key }: FormRow): boolean {
    const open = this.editor.openIn(this.at());
    return open?.part === part && open.row === key;
  }

  protected arrow(part: string, row: FormRow): string {
    if (this.isOpen(part, row)) return 'expand_less';
    return 'expand_more';
  }

  protected inside(part: string, { key }: FormRow): RowStep[] {
    return [...this.at(), { part, row: key }];
  }

  protected toggle(part: string, row: FormRow): void {
    this.asking.set(null);
    if (this.isOpen(part, row)) this.editor.path.set(this.at());
    else this.editor.path.set(this.inside(part, row));
  }

  /** Esc closes the innermost record, unless a list in it is open. */
  protected closeOnEscape(event: Event, part: string, row: FormRow): void {
    const target = event.target as Element;
    if (target.closest('[role="combobox"][aria-expanded="true"]')) return;
    event.stopPropagation();
    this.toggle(part, row);
    this.host.nativeElement.querySelector<HTMLElement>(`[data-row="${row.key}"]`)?.focus();
  }

  protected add(added: FormAdd, part: string): void {
    this.editor.add(added, this.at());
    this.focusAdded(added.opens?.row ?? part);
  }

  protected remove(row: FormRow): void {
    if (row.asks) this.asking.set(row.key);
    else this.take(row.remove);
  }

  protected take(edit: Edit): void {
    this.asking.set(null);
    this.editor.path.set(this.at());
    this.editor.edit(edit);
  }

  /** Puts the focus in the first box of the last thing added under `name`. */
  private focusAdded(name: string): void {
    const focus = () => {
      const added = this.host.nativeElement.querySelectorAll(`[data-added="${name}"]`);
      const last = added[added.length - 1];
      last?.scrollIntoView({ block: 'nearest' });
      last?.querySelector<HTMLElement>('input, textarea, mat-select, button')?.focus();
    };
    afterNextRender(focus, { injector: this.injector });
  }
}
