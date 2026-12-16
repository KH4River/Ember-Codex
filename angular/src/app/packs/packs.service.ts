import { Injectable, inject } from '@angular/core';

import { createPacksStore, type PacksStore } from '@/packs/packsStore';

import { LocaleService } from '@/locale/locale.service';
import { DatabaseService } from '@/shell/database.service';
import { JsonFilesService } from '@/shell/json-files.service';

/** Gives the pack page a store wired to this device's database and file
 *  pickers. */
@Injectable({ providedIn: 'root' })
export class PacksService {
  private readonly database = inject(DatabaseService);
  private readonly files = inject(JsonFilesService);
  private readonly locale = inject(LocaleService);

  create(): PacksStore {
    return createPacksStore(this.database, this.files, () => this.locale.locale());
  }
}
