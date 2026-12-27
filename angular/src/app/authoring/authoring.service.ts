import { Injectable, inject } from '@angular/core';

import { createContentStore, type ContentStore } from '@/authoring/contentStore';
import { createEntryForm, type EntryForm, type EntryStart } from '@/authoring/entryForm';
import type { MessageRef } from '@/i18n/messages';
import type { ContentKind } from '@/models/Authoring';

import { LocaleService } from '@/locale/locale.service';
import { DatabaseService } from '@/shell/database.service';

/** Gives the content screens their stores, wired to this device's database. */
@Injectable({ providedIn: 'root' })
export class AuthoringService {
  private readonly database = inject(DatabaseService);
  private readonly locale = inject(LocaleService);

  content(): ContentStore {
    return createContentStore(this.database, () => this.locale.locale());
  }

  form(kind: ContentKind, start: EntryStart): EntryForm {
    return createEntryForm(
      this.database,
      kind,
      start,
      () => this.locale.locale(),
      (message: MessageRef) => this.locale.t(message),
    );
  }
}
