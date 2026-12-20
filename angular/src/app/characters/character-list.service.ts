import { Injectable, inject } from '@angular/core';

import { createCharacterList, type CharacterList } from '@/characters/characterList';
import { LanguageService } from '@/locale/language.service';
import { LocaleService } from '@/locale/locale.service';
import { DatabaseService } from '@/shell/database.service';
import { JsonFilesService } from '@/shell/json-files.service';
import { ThemePreferenceService } from '@/theme/theme-preference.service';

/** Gives the list page a list wired to this device's database, file pickers
 *  and preferences. */
@Injectable({ providedIn: 'root' })
export class CharacterListService {
  private readonly database = inject(DatabaseService);
  private readonly files = inject(JsonFilesService);
  private readonly locale = inject(LocaleService);
  private readonly language = inject(LanguageService);
  private readonly theme = inject(ThemePreferenceService);

  create(): CharacterList {
    return createCharacterList(this.database, {
      files: this.files,
      locale: () => this.locale.locale(),
      adopt: async () => {
        await this.language.adopt();
        await this.theme.adopt();
      },
    });
  }
}
