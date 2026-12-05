import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';

import { LevelUpService, type LevelUpContext } from '@/characters/level-up.service';
import {
  grantKindLabel,
  type GrantSelection,
} from '@/characters/grants';
import type {
  ClassChoice,
  ClassOptions,
  SubclassChoice,
} from '@/models/Character';
import type { AbilityCode, Ref } from '@/models/ContentPack';
import type { MessageKey } from '@/i18n/en';
import { LocaleService } from '@/locale/locale.service';
import type {
  AsiOrFeatChoice,
  LevelUpGrantChoice,
  LevelUpPlan,
  LevelUpSelection,
} from '@/characters/levelUp';
import {
  CharacterCreatorGrants,
} from '@/components/character-creator-grants/character-creator-grants';
import {
  CharacterCreatorSpells,
  type SpellSelection,
} from '@/components/character-creator-spells/character-creator-spells';

interface GrantReviewRow {
  label: string;
  value: string;
}

/** One route, one review: the page shows what the next class level opens and
 *  writes the answer through the controller service. The character is loaded
 *  once; every number below is derived from the shared level-up plan. */
@Component({
  selector: 'app-character-level-up-page',
  imports: [MatButtonModule, RouterLink, CharacterCreatorGrants, CharacterCreatorSpells],
  templateUrl: './character-level-up-page.html',
  styleUrl: './character-level-up-page.scss',
})
export class CharacterLevelUpPage implements OnInit {
  protected readonly locale = inject(LocaleService);
  private readonly levelUp = inject(LevelUpService);

  readonly uuid = input.required<string>();
  readonly context = signal<LevelUpContext | null>(null);
  readonly problems = signal<string[]>([]);
  readonly notice = signal<string | null>(null);
  readonly busy = signal(false);
  readonly reviewing = signal(false);
  readonly classRef = signal<Ref>('');
  readonly subclassRef = signal<Ref | null>(null);
  readonly hpRoll = signal<number | null>(null);
  readonly grantSelection = signal<GrantSelection | null>(null);
  readonly spellSelection = signal<SpellSelection | null>(null);
  /** The character before the last level-up, kept for one undo. */
  readonly snapshot = signal<LevelUpContext['character'] | null>(null);

  readonly totalLevel = computed(() =>
    (this.context()?.character.classes ?? []).reduce((sum, entry) => sum + entry.level, 0),
  );

  readonly classChoice = computed<ClassChoice | null>(() => {
    const context = this.context();
    if (context === null) return null;
    return context.classes.find((entry) => entry.ref === this.classRef()) ?? null;
  });

  readonly plan = computed<LevelUpPlan | null>(() => {
    const context = this.context();
    const ref = this.classRef();
    if (context === null || ref === '') return null;
    return this.levelUp.plan(context, ref, this.subclassRef());
  });

  /** The class as the grants picker should see it: only the slots this level
   *  opens, so an old pick cannot be edited from the level-up route. */
  readonly grantClass = computed<ClassChoice | null>(() => {
    const choice = this.classChoice();
    const plan = this.plan();
    if (choice === null || plan === null) return null;
    return {
      ...choice,
      grantSlots: choice.grantSlots.filter((slot) => slot.level === plan.toLevel),
    };
  });

  readonly grantOptions = computed<ClassOptions>(() => {
    const plan = this.plan();
    if (plan === null) return { feats: [], spells: [], weapons: [], invocations: [] };
    const feats = Object.values(plan.featPools).flat();
    return { ...plan.options, feats };
  });

  readonly chosenSubclass = computed<SubclassChoice | null>(() => {
    const plan = this.plan();
    if (plan === null) return null;
    const ref = this.subclassRef() ?? plan.chosenSubclass?.ref ?? null;
    if (ref === null) return null;
    return plan.classChoice.subclasses.find((entry) => entry.ref === ref) ?? null;
  });

  readonly hpGain = computed(() => {
    const plan = this.plan();
    const character = this.context()?.character;
    if (plan === null || character === undefined) return 0;
    if (character.rules.hpType !== 'rolled') return plan.hitPoints.fixed;
    const roll = this.hpRoll();
    if (roll === null || !Number.isInteger(roll) || roll < 1 || roll > plan.hitDie) return 0;
    return plan.hitPoints.rolled(roll);
  });

  readonly rollValid = computed(() => {
    const plan = this.plan();
    const roll = this.hpRoll();
    if (plan === null || roll === null) return false;
    return Number.isInteger(roll) && roll >= 1 && roll <= plan.hitDie;
  });

  readonly asiChoice = computed<AsiOrFeatChoice | null>(() => {
    const plan = this.plan();
    const selection = this.grantSelection();
    if (plan === null || selection === null) return null;
    const pick = selection.grantPicks.find(
      (entry) => entry.level === plan.toLevel && entry.kind === 'asi_or_feat',
    );
    if (pick === undefined) return null;
    if (pick.feat !== null) return { kind: 'feat', feat: pick.feat };
    const bonuses = selection.asiBonuses.filter((entry) => entry.level === plan.toLevel);
    if (bonuses.length === 0) return null;
    return {
      kind: 'bonuses',
      bonuses: bonuses.map((entry) => ({ ability: entry.ability, bonus: entry.bonus })),
    };
  });

  readonly openSlots = computed(() => {
    const plan = this.plan();
    if (plan === null) return [];
    const selection = this.grantSelection();
    return plan.grantSlots.filter((slot) => {
      if (slot.kind === 'asi_or_feat') return false;
      const filled = selection?.grantPicks.find(
        (entry) =>
          entry.level === slot.level &&
          entry.kind === slot.kind &&
          entry.pickNo === slot.pickNo &&
          (entry.feat !== null || entry.item !== null),
      );
      return filled === undefined && contentAvailable(plan, slot.kind);
    });
  });

  readonly spellGrowthValid = computed(() => {
    const plan = this.plan();
    if (plan === null) return true;
    return (
      this.addedCantrips(plan).length <= plan.cantrips.gained &&
      this.addedPrepared(plan).length <= plan.prepared.gained
    );
  });

  readonly canReview = computed(() => {
    const plan = this.plan();
    const character = this.context()?.character;
    if (plan === null || character === undefined) return false;
    if (plan.problems.length > 0) return false;
    if (plan.subclass?.required === true && this.subclassRef() === null) return false;
    if (character.rules.hpType === 'rolled' && !this.rollValid()) return false;
    if (plan.asi.required && this.asiChoice() === null) return false;
    if (!this.spellGrowthValid()) return false;
    return this.openSlots().length === 0;
  });

  readonly grantReview = computed<GrantReviewRow[]>(() => {
    const plan = this.plan();
    if (plan === null) return [];
    return plan.grantSlots.map((slot) => ({
      label: grantKindLabel(slot.kind, (message) => this.locale.t(message)),
      value: this.grantLabel(plan, slot.kind, slot.pickNo, slot.level),
    }));
  });

  readonly newFeatureNames = computed(() =>
    (this.plan()?.newFeatures ?? []).map((feature) => feature.name),
  );

  ngOnInit(): void {
    void this.reload();
  }

  chooseClass(ref: Ref): void {
    this.classRef.set(ref);
    const entry = this.context()?.character.classes.find((candidate) => candidate.class === ref);
    this.subclassRef.set(entry?.subclass ?? null);
    this.hpRoll.set(null);
    this.grantSelection.set(null);
    this.spellSelection.set(null);
    this.reviewing.set(false);
  }

  chooseSubclass(ref: string): void {
    if (ref === '') {
      this.subclassRef.set(null);
    } else {
      this.subclassRef.set(ref);
    }
    this.grantSelection.set(null);
    this.spellSelection.set(null);
    this.reviewing.set(false);
  }

  setHpRoll(value: string): void {
    if (value.trim() === '') {
      this.hpRoll.set(null);
      return;
    }
    this.hpRoll.set(Number(value));
  }

  review(): void {
    if (!this.canReview()) return;
    this.reviewing.set(true);
  }

  back(): void {
    this.reviewing.set(false);
  }

  async confirm(): Promise<void> {
    const context = this.context();
    const plan = this.plan();
    if (context === null || plan === null || !this.canReview()) return;
    this.busy.set(true);
    this.problems.set([]);
    this.notice.set(null);
    try {
      const before = context.character;
      await this.levelUp.save(context, plan, this.selection(plan));
      this.snapshot.set(before);
      this.notice.set(
        this.locale.t({
          key: 'levelUp.notice.advanced',
          values: { class: plan.className, level: plan.toLevel },
        }),
      );
      this.reviewing.set(false);
      await this.reload();
    } catch (error) {
      this.problems.set([errorMessage(error, this.locale.t({ key: 'error.characterOperation' }))]);
    } finally {
      this.busy.set(false);
    }
  }

  async undo(): Promise<void> {
    const snapshot = this.snapshot();
    if (snapshot === null) return;
    this.busy.set(true);
    this.problems.set([]);
    this.notice.set(null);
    try {
      await this.levelUp.undo(snapshot);
      this.snapshot.set(null);
      this.notice.set(this.locale.t({ key: 'levelUp.notice.undone' }));
      await this.reload();
    } catch (error) {
      this.problems.set([errorMessage(error, this.locale.t({ key: 'error.characterOperation' }))]);
    } finally {
      this.busy.set(false);
    }
  }

  className(ref: Ref): string {
    return this.context()?.classes.find((entry) => entry.ref === ref)?.name ?? ref;
  }

  private selection(plan: LevelUpPlan): LevelUpSelection {
    return {
      hpRoll: this.hpRoll(),
      subclass: this.subclassRef(),
      asi: this.asiChoice(),
      grants: this.selectedGrants(plan),
      preparedSpells: this.addedPrepared(plan),
      cantrips: this.addedCantrips(plan),
    };
  }

  private selectedGrants(plan: LevelUpPlan): LevelUpGrantChoice[] {
    const selection = this.grantSelection();
    if (selection === null) return [];
    return selection.grantPicks
      .filter((pick) => pick.level === plan.toLevel && pick.kind !== 'asi_or_feat')
      .map((pick) => ({
        kind: pick.kind,
        pickNo: pick.pickNo,
        feat: pick.feat,
        item: pick.item,
      }));
  }

  private addedCantrips(plan: LevelUpPlan): Ref[] {
    const character = this.context()?.character;
    const selection = this.spellSelection();
    if (character === undefined || selection === null) return [];
    const owned = new Set(
      character.cantrips
        .filter((entry) => entry.class === plan.classRef)
        .map((entry) => entry.spell),
    );
    return selection.cantrips
      .filter((entry) => entry.class === plan.classRef && !owned.has(entry.spell))
      .map((entry) => entry.spell);
  }

  private addedPrepared(plan: LevelUpPlan): Ref[] {
    const character = this.context()?.character;
    const selection = this.spellSelection();
    if (character === undefined || selection === null) return [];
    const owned = new Set(
      character.spells
        .filter((entry) => entry.class === plan.classRef)
        .map((entry) => entry.spell),
    );
    return selection.spells
      .filter(
        (entry) =>
          entry.class === plan.classRef && entry.prepared && !owned.has(entry.spell),
      )
      .map((entry) => entry.spell);
  }

  private grantLabel(plan: LevelUpPlan, kind: string, pickNo: number, level: number): string {
    if (kind === 'asi_or_feat') {
      const asi = this.asiChoice();
      if (asi === null) return this.openSlot();
      if (asi.kind === 'feat') return this.featName(asi.feat);
      return asi.bonuses
        .map(
          (bonus) =>
            `${this.locale.t({ key: ABILITY_SHORT[bonus.ability] })} +${bonus.bonus}`,
        )
        .join(', ');
    }
    const pick = this.grantSelection()?.grantPicks.find(
      (entry) => entry.level === level && entry.kind === kind && entry.pickNo === pickNo,
    );
    if (pick === undefined) return this.openSlot();
    if (pick.item !== null) return this.weaponName(pick.item);
    if (pick.feat !== null) return this.featName(pick.feat);
    return this.openSlot();
  }

  private openSlot(): string {
    return this.locale.t({ key: 'levelUp.slotOpen' });
  }

  private featName(ref: Ref): string {
    return this.grantOptions().feats.find((feat) => feat.ref === ref)?.name ?? ref;
  }

  private weaponName(ref: Ref): string {
    return this.grantOptions().weapons.find((weapon) => weapon.ref === ref)?.name ?? ref;
  }

  async reload(): Promise<void> {
    this.busy.set(true);
    try {
      const context = await this.levelUp.load(this.uuid());
      this.context.set(context);
      if (context === null) {
        this.problems.set([
          this.locale.t({
            key: 'levelUp.problem.missingCharacter',
            values: { uuid: this.uuid() },
          }),
        ]);
        return;
      }
      const current = context.character.classes.find(
        (entry) => entry.class === this.classRef(),
      );
      if (current === undefined) {
        const first = context.character.classes[0];
        this.classRef.set(first?.class ?? '');
        this.subclassRef.set(first?.subclass ?? null);
      } else {
        this.subclassRef.set(current.subclass);
      }
      this.grantSelection.set(null);
      this.spellSelection.set(null);
      this.hpRoll.set(null);
      this.reviewing.set(false);
    } catch (error) {
      this.problems.set([errorMessage(error, this.locale.t({ key: 'error.characterOperation' }))]);
    } finally {
      this.busy.set(false);
    }
  }
}

function contentAvailable(plan: LevelUpPlan, kind: string): boolean {
  if (kind === 'weapon_mastery') return plan.options.weapons.length > 0;
  return (plan.featPools[kind] ?? []).length > 0;
}

/** An ASI row names the ability, so the same short label the sheet uses. */
const ABILITY_SHORT: Record<AbilityCode, MessageKey> = {
  STR: 'ability.short.STR',
  DEX: 'ability.short.DEX',
  CON: 'ability.short.CON',
  INT: 'ability.short.INT',
  WIS: 'ability.short.WIS',
  CHA: 'ability.short.CHA',
};

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error) return error.message;
  return fallback;
}
