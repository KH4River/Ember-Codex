import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { Router, RouterLink } from '@angular/router';

import { CharactersService } from '@/characters/characters.service';
import {
  createPreparedChangeStore,
  type PreparedChangeState,
} from '@/characters/preparedChangeStore';
import { failureText } from '@/characters/sheetStore';
import { AppMenu } from '@/components/app-menu/app-menu';
import { CharacterCreatorSpells } from '@/components/character-creator-spells/character-creator-spells';
import type { MessageRef } from '@/i18n/messages';
import { LocaleService } from '@/locale/locale.service';

/** The prepared spells a class changes when a Long Rest ends. The picks and the
 *  write belong to the shared store. */
@Component({
  selector: 'app-character-prepared-page',
  imports: [
    AppMenu,
    CharacterCreatorSpells,
    MatButtonModule,
    MatFormFieldModule,
    MatSelectModule,
    RouterLink,
  ],
  templateUrl: './character-prepared-page.html',
  styleUrl: './character-prepared-page.scss',
})
export class CharacterPreparedPage implements OnInit {
  protected readonly locale = inject(LocaleService);
  private readonly characters = inject(CharactersService);
  private readonly router = inject(Router);
  private readonly t = (message: MessageRef): string => this.locale.t(message);

  readonly uuid = input.required<string>();
  /** The store's state, copied into a signal for the template. */
  readonly state = signal<PreparedChangeState | null>(null);
  readonly store = computed(() => {
    const store = createPreparedChangeStore(this.characters, this.uuid(), this.t);
    store.subscribe(() => this.state.set(store.state()));
    return store;
  });

  readonly view = computed(() => {
    if (this.state() === null) return null;
    return this.store().view();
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
    if (uuid !== null) await this.openSpells(uuid);
  }

  private openSpells(uuid: string): Promise<boolean> {
    return this.router.navigate(['/characters', uuid, 'sheet'], {
      queryParams: { view: 'spells' },
    });
  }
}
