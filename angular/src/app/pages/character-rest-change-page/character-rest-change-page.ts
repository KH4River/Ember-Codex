import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { Router, RouterLink } from '@angular/router';

import { CharactersService } from '@/characters/characters.service';
import { createRestChangeStore, type RestChangeState } from '@/characters/restChangeStore';
import { REST_LABELS, restMomentOf } from '@/characters/choiceChange';
import { failureText } from '@/characters/sheetStore';
import { AppMenu } from '@/components/app-menu/app-menu';
import { CharacterCreatorFeatureChoices } from '@/components/character-creator-feature-choices/character-creator-feature-choices';
import { CharacterCreatorGrants } from '@/components/character-creator-grants/character-creator-grants';
import { CharacterCreatorSpells } from '@/components/character-creator-spells/character-creator-spells';
import { ListSearch } from '@/components/list-search/list-search';
import type { MessageRef } from '@/i18n/messages';
import { LocaleService } from '@/locale/locale.service';

/** What the character may change when a rest ends. The changes and the write
 *  belong to the shared store. */
@Component({
  selector: 'app-character-rest-change-page',
  imports: [
    AppMenu,
    CharacterCreatorFeatureChoices,
    CharacterCreatorGrants,
    CharacterCreatorSpells,
    ListSearch,
    MatButtonModule,
    MatFormFieldModule,
    MatSelectModule,
    RouterLink,
  ],
  templateUrl: './character-rest-change-page.html',
  styleUrl: './character-rest-change-page.scss',
})
export class CharacterRestChangePage implements OnInit {
  protected readonly locale = inject(LocaleService);
  private readonly characters = inject(CharactersService);
  private readonly router = inject(Router);
  private readonly t = (message: MessageRef): string => this.locale.t(message);

  readonly restLabels = REST_LABELS;
  readonly uuid = input.required<string>();
  /** The rest just finished, from the address. */
  readonly rest = input<string>();
  /** The store's state, copied into a signal for the template. */
  readonly state = signal<RestChangeState | null>(null);
  readonly store = computed(() => {
    const moment = restMomentOf(this.rest());
    const store = createRestChangeStore(this.characters, this.uuid(), this.t, moment);
    store.subscribe(() => this.state.set(store.state()));
    return store;
  });

  readonly view = computed(() => {
    if (this.state() === null) return null;
    return this.store().view();
  });

  /** The sheet view that shows what changes here, to go back to. */
  readonly sheetView = computed(() => {
    if ((this.view()?.casters.length ?? 0) > 0) return 'spells';
    return 'features';
  });

  readonly problem = computed(() => {
    const failure = this.state()?.failure ?? null;
    if (failure === null) return null;
    return failureText(failure, this.uuid(), this.t);
  });

  ngOnInit(): void {
    void this.store().load();
  }

  async save(): Promise<void> {
    const uuid = await this.store().save();
    if (uuid === null) return;
    await this.router.navigate(['/characters', uuid, 'sheet'], {
      queryParams: { view: this.sheetView() },
    });
  }
}
