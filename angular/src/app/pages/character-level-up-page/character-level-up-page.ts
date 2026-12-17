import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { Router, RouterLink } from '@angular/router';

import { CharactersService } from '@/characters/characters.service';
import { totalLevel } from '@/characters/creationSources';
import { createLevelUpStore, type LevelUpState } from '@/characters/levelUpStore';
import { levelUpView } from '@/characters/levelUpView';
import { CharacterCreatorGrants } from '@/components/character-creator-grants/character-creator-grants';
import { CharacterCreatorSpells } from '@/components/character-creator-spells/character-creator-spells';
import type { MessageRef } from '@/i18n/messages';
import { LocaleService } from '@/locale/locale.service';
import { AppMenu } from '@/components/app-menu/app-menu';
import { SidePanel } from '@/components/side-panel/side-panel';

/** One route, one review: the page shows what the next class level opens. The
 *  choices and the write belong to the shared store. */
@Component({
  selector: 'app-character-level-up-page',
  imports: [AppMenu, SidePanel, MatButtonModule, RouterLink, CharacterCreatorGrants, CharacterCreatorSpells],
  templateUrl: './character-level-up-page.html',
  styleUrl: './character-level-up-page.scss',
})
export class CharacterLevelUpPage implements OnInit {
  protected readonly locale = inject(LocaleService);
  private readonly characters = inject(CharactersService);
  private readonly router = inject(Router);
  private readonly t = (message: MessageRef): string => this.locale.t(message);

  readonly uuid = input.required<string>();
  /** The store's state, copied into a signal for the template. */
  private readonly state = signal<LevelUpState | null>(null);
  readonly store = computed(() => {
    const store = createLevelUpStore(this.characters, this.uuid(), this.t);
    store.subscribe(() => this.state.set(store.state()));
    return store;
  });

  readonly context = computed(() => this.state()?.context ?? null);
  readonly choices = computed(() => this.state()?.choices ?? null);
  readonly reviewing = computed(() => this.state()?.reviewing ?? false);
  readonly busy = computed(() => this.state()?.busy ?? false);

  readonly view = computed(() => {
    const state = this.state();
    if (state === null || state.context === null) return null;
    return levelUpView(state.context, state.choices, this.t);
  });
  readonly plan = computed(() => this.view()?.plan ?? null);
  readonly hpGain = computed(() => this.view()?.hpGain ?? 0);
  readonly canReview = computed(() => this.view()?.ready ?? false);

  readonly totalLevel = computed(() => {
    const context = this.context();
    if (context === null) return 0;
    return totalLevel(context.character);
  });

  readonly problems = computed<string[]>(() => {
    const failure = this.state()?.failure ?? null;
    if (failure === null) return [];
    if (failure.kind === 'missing') {
      return [
        this.locale.t({
          key: 'levelUp.problem.missingCharacter',
          values: { uuid: this.uuid() },
        }),
      ];
    }
    return [failure.message ?? this.locale.t({ key: 'error.characterOperation' })];
  });

  /** The sections this level opens, in the order they are answered. */
  readonly steps = computed(() => {
    const view = this.view();
    if (view === null) return [];
    const all = [
      { id: 'class', label: 'levelUp.classSection', shown: true },
      { id: 'hp', label: 'levelUp.hp', shown: true },
      { id: 'subclass', label: 'levelUp.subclass', shown: !!view.plan.subclass },
      { id: 'features', label: 'levelUp.newFeatures', shown: view.featureNames.length > 0 },
      { id: 'grants', label: 'creation.grants.title', shown: !!view.grantClass },
      { id: 'spells', label: 'sheet.spells', shown: view.showSpells },
    ] as const;
    return all.filter((step) => step.shown);
  });
  private readonly picked = signal('class');
  /** Null while the review is on screen; the class step if the picked one went away. */
  readonly section = computed(() => {
    if (this.reviewing()) return null;
    const found = this.steps().find(({ id }) => id === this.picked());
    return found?.id ?? 'class';
  });
  readonly isLastStep = computed(() => this.steps().at(-1)?.id === this.section());

  open(id: string): void {
    if (this.reviewing()) this.store().back();
    this.picked.set(id);
  }

  next(): void {
    const steps = this.steps();
    const index = steps.findIndex(({ id }) => id === this.section());
    this.open(steps[index + 1].id);
  }

  ngOnInit(): void {
    void this.reload();
  }

  reload(): Promise<void> {
    return this.store().load();
  }

  setHpRoll(value: string): void {
    this.store().setHpRoll(value);
  }

  review(): void {
    this.store().review();
  }

  async confirm(): Promise<void> {
    const uuid = await this.store().confirm();
    // The sheet is where the result is read, so a level-up lands there like
    // every other save.
    if (uuid !== null) await this.router.navigate(['/characters', uuid, 'sheet']);
  }
}
