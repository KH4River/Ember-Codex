import { Component, inject, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialogRef } from '@angular/material/dialog';
import { filter, merge } from 'rxjs';

import type { CreatedItem } from '@/models/CustomItem';
import { EntryForm } from '@/components/entry-form/entry-form';

/** A new item written over another screen, which gets it back once saved. */
@Component({
  selector: 'app-entry-dialog',
  imports: [EntryForm],
  template: `
    <app-entry-form
      kind="item"
      [start]="{ mode: 'new' }"
      (saved)="dialog.close($any($event))"
      (closed)="dialog.close()"
    />
  `,
})
export class EntryDialog {
  protected readonly dialog = inject<MatDialogRef<EntryDialog, CreatedItem>>(MatDialogRef);
  private readonly form = viewChild.required(EntryForm);

  constructor() {
    // Esc or a press outside may not throw away what was typed.
    this.dialog.disableClose = true;
    const escape = this.dialog.keydownEvents().pipe(filter(({ key }) => key === 'Escape'));
    merge(escape, this.dialog.backdropClick())
      .pipe(takeUntilDestroyed())
      .subscribe(() => void this.close());
  }

  private async close(): Promise<void> {
    if (await this.form().mayLeave()) this.dialog.close();
  }
}
