import type { RollMode } from '../../../shared/characters/advantage';
import {
  abilityModifier,
  concentrationSaveDc,
  deathSaveState,
} from '../../../shared/characters/combat';
import { deriveSheet, liveEffects } from '../../../shared/characters/derive';
import type { RollDisplay } from '../../../shared/characters/sheetDice';
import { applyDamage } from '../../../shared/characters/sheetHp';
import {
  castAt,
  concentrationSaveRoll,
  damageOutcome,
  deathSaveRoll,
  replacesConcentration,
  type RollEnv,
} from '../../../shared/characters/sheetOutcomes';
import {
  asksOnSelf,
  castElsewhere,
  checkRoll,
  resolveStep,
  useOverride as resolveOverride,
  useReaction as resolveReaction,
  type PlayStep,
} from '../../../shared/characters/sheetPlay';
import { restActionUsed, type Spent } from '../../../shared/characters/sheetRest';
import { appendLogs } from '../../../shared/characters/sheetLog';
import {
  abilityScore,
  checkKind,
  d20Request,
  isModeNote,
  planD20,
  reasonFor,
  rollScopes,
  saveProficient,
  type D20Request,
} from '../../../shared/characters/sheetRolls';
import type { MessageRef } from '../../../shared/i18n/messages';
import type { AdvantagePreference, RollKind } from '../../../shared/models/Advantage';
import type { CharacterRollLogEntry } from '../../../shared/models/Character';
import type { ActionDetail, ActionStep, SheetData } from '../../../shared/models/Sheet';
import type { SheetStore } from '../../../shared/characters/sheetStore';

/** The one thing a roll is waiting for. Nothing is spent or saved until the
 *  dice are thrown. */
export type Prompt =
  | { kind: 'replace'; name: string; held: string; confirm: () => void }
  | { kind: 'onSelf'; name: string; choose: (onSelf: boolean) => void }
  | {
      kind: 'mode';
      label: string;
      rollKind: RollKind;
      suggested: RollMode;
      /** The effects that grant advantage or disadvantage. */
      effects: MessageRef[];
      choose: (mode: RollMode) => void;
    }
  | { kind: 'concentrationSave'; dc: number; roll: () => void }
  | { kind: 'result'; card: RollDisplay }
  /** What a press with no roll to show wrote down. */
  | { kind: 'logged'; entries: CharacterRollLogEntry[] };

interface Rolled {
  card: RollDisplay | null;
  commit: (sheet: SheetData) => SheetData;
  spent: Spent;
}

type Throw = (sheet: SheetData, mode: RollMode, spent: Spent, env: RollEnv) => Rolled | null;

export type RollFlow = ReturnType<typeof rollFlow>;

/** The prompts of one roll, one at a time and in the desktop's order. */
export function rollFlow(store: SheetStore, env: Omit<RollEnv, 'why'>) {
  let current: Prompt | null = null;
  /** The DCs of saves owed for damage, waiting for the open prompt. */
  const saves: number[] = [];
  /** The damage type each spell was last cast with, by action ref. */
  const damageTypes = new Map<string, string>();
  const listeners = new Set<() => void>();

  /** Shows the next owed save when nothing else is open, and tells the views. */
  function settle(): void {
    if (current === null) openOwedSave();
    listeners.forEach((listener) => listener());
  }

  function openOwedSave(): void {
    const dc = saves.shift();
    if (dc !== undefined) current = savePrompt(dc);
  }

  /** A prompt is answered once: a second tap finds another one, or none. */
  function answer(prompt: Prompt, next: () => void): void {
    if (current !== prompt) return;
    current = null;
    next();
    settle();
  }

  function idle(): SheetData | null {
    if (current !== null) return null;
    return store.state().sheet;
  }

  /** Writes a change, then shows its card, or without one the rows it logged:
   *  the phone has no roll log to show them in. */
  function write(
    before: SheetData,
    commit: (sheet: SheetData) => SheetData,
    card: RollDisplay | null
  ): void {
    store.update(commit);
    if (card !== null) {
      current = { kind: 'result', card };
      return;
    }
    const after = store.state().sheet?.rollLog ?? [];
    const entries = after.filter((entry) => !before.rollLog.includes(entry));
    if (entries.length > 0) current = { kind: 'logged', entries };
  }

  function throwDice(run: Throw, mode: RollMode, why: string | null): void {
    const sheet = store.state().sheet;
    if (sheet === null) return;
    const rolled = run(sheet, mode, store.state().spent, { ...env, why });
    if (rolled === null) return;
    store.spend(rolled.spent);
    write(sheet, rolled.commit, rolled.card);
  }

  /** Asks how many d20 first, when the habit and the effects disagree. */
  function withMode(sheet: SheetData, request: D20Request, run: Throw): void {
    const preference: AdvantagePreference =
      sheet.character.rules.rollPreferences?.[request.kind] ??
      store.state().defaults[request.kind] ??
      'never';
    const { plan, preview } = planD20(sheet, request, store.state().spent, preference);
    function thrown(mode: RollMode): void {
      const why = reasonFor(sheet, mode, request.kind, preview, preference, env.t);
      throwDice(run, mode, why);
    }
    if (!plan.ask) {
      thrown(plan.mode);
      return;
    }
    const prompt: Prompt = {
      kind: 'mode',
      label: env.t(request.label),
      rollKind: request.kind,
      suggested: plan.mode,
      effects: preview.notes.filter(isModeNote),
      choose: (mode) => answer(prompt, () => thrown(mode)),
    };
    current = prompt;
  }

  function apply(play: PlayStep): void {
    const sheet = store.state().sheet;
    if (sheet === null) return;
    const run: Throw = (past, mode, spent, rollEnv) => {
      const result = resolveStep(past, play, mode, spent, rollEnv);
      if (result === null) return null;
      return { card: result.display, commit: result.commit, spent: result.spent };
    };
    const request = d20Request(sheet, play.action, play.step, env.render);
    if (request === null) {
      throwDice(run, 'normal', null);
      return;
    }
    withMode(sheet, request, run);
  }

  function askTarget(play: PlayStep): void {
    if (!asksOnSelf(play)) {
      apply(play);
      return;
    }
    const prompt: Prompt = {
      kind: 'onSelf',
      name: env.render(play.action.name),
      choose: (onSelf) =>
        answer(prompt, () => {
          if (onSelf) {
            apply(play);
            return;
          }
          apply(castElsewhere(play));
        }),
    };
    current = prompt;
  }

  function askReplace(sheet: SheetData, play: PlayStep): void {
    const replaces = [play.step, ...play.effects].some((step) =>
      replacesConcentration(step, play.action, sheet, env.render)
    );
    if (!replaces) {
      askTarget(play);
      return;
    }
    const prompt: Prompt = {
      kind: 'replace',
      name: env.render(play.action.name),
      held: sheet.concentration?.name ?? '',
      confirm: () => answer(prompt, () => askTarget(play)),
    };
    current = prompt;
  }

  function savePrompt(dc: number): Prompt {
    const run: Throw = (sheet, mode, spent, rollEnv) =>
      concentrationSaveRoll(sheet, { dc }, mode, spent, rollEnv);
    const prompt: Prompt = {
      kind: 'concentrationSave',
      dc,
      roll: () =>
        answer(prompt, () => {
          const sheet = store.state().sheet;
          if (sheet === null) return;
          const request: D20Request = {
            kind: 'concentration_save',
            label: { key: 'sheet.log.concentrationSave', values: { dc } },
            scopes: ['save'],
            ability: 'CON',
            proficient: saveProficient(sheet.character, 'CON', liveEffects(sheet)),
          };
          withMode(sheet, request, run);
        }),
    };
    return prompt;
  }

  return {
    start(play: PlayStep): void {
      const sheet = idle();
      if (sheet === null) return;
      askReplace(sheet, play);
      settle();
    },
    initiative(): void {
      const sheet = idle();
      if (sheet === null) return;
      const label: MessageRef = { key: 'sheet.log.initiative' };
      const proficient = deriveSheet(sheet).initiativeProficient;
      const check = {
        label,
        modifier: abilityModifier(abilityScore(sheet, 'DEX')),
        kind: 'initiative' as const,
        ability: 'DEX' as const,
        proficient,
        skill: false,
      };
      const request: D20Request = {
        kind: checkKind('initiative', false),
        label,
        scopes: rollScopes('initiative'),
        ability: 'DEX',
        proficient,
      };
      withMode(sheet, request, (past, mode, spent, rollEnv) =>
        checkRoll(past, check, mode, spent, rollEnv)
      );
      settle();
    },
    deathSave(): void {
      const sheet = idle();
      if (sheet === null || sheet.character.hp.current > 0) return;
      const state = deathSaveState({
        successes: sheet.combat.deathSaveSuccesses,
        failures: sheet.combat.deathSaveFailures,
      });
      if (state !== 'rolling') return;
      const request: D20Request = {
        kind: 'death_save',
        label: { key: 'sheet.log.deathSave' },
        scopes: ['death_save'],
        ability: null,
        proficient: false,
      };
      withMode(sheet, request, deathSaveRoll);
      settle();
    },
    /** Every hit taken while concentrating owes its own save. */
    damage(amount: number): void {
      if (amount <= 0) return;
      store.update((sheet) => applyDamage(sheet, amount, env.t, env.now));
      if (store.state().sheet?.concentration == null) return;
      saves.push(concentrationSaveDc(amount));
      settle();
    },
    damageType: (ref: string): string | null => damageTypes.get(ref) ?? null,
    chooseDamageType(ref: string, type: string): void {
      damageTypes.set(ref, type);
    },
    /** Damage on its own: the hit was decided by an earlier roll. */
    damageRoll(action: ActionDetail, step: ActionStep): void {
      if (idle() === null) return;
      const cast = castAt(action, step, null, damageTypes.get(action.ref) ?? null);
      const run: Throw = (sheet, _mode, spent, rollEnv) => {
        const outcome = damageOutcome(sheet, cast.action, cast.step, spent, rollEnv);
        const commit = (past: SheetData): SheetData => ({
          ...past,
          rollLog: appendLogs(past.rollLog, outcome.entries, rollEnv.now),
        });
        return { card: outcome.display, commit, spent: outcome.spent };
      };
      throwDice(run, 'normal', null);
      settle();
    },
    /** Only a reroll throws a d20, so only a reroll can ask how many. */
    reaction(action: ActionDetail): void {
      const sheet = idle();
      if (sheet === null || restActionUsed(sheet, action)) return;
      const run: Throw = (past, mode, spent, rollEnv) => {
        const result = resolveReaction(past, action, mode, spent, rollEnv);
        if (result === null) return null;
        return { card: result.display, commit: result.commit, spent: result.spent };
      };
      if (action.reroll === undefined || action.reroll === null) {
        throwDice(run, 'normal', null);
      } else {
        const request: D20Request = {
          kind: 'save',
          label: { key: 'sheet.reaction.reroll' },
          scopes: [],
          ability: null,
          proficient: false,
        };
        withMode(sheet, request, run);
      }
      settle();
    },
    /** An overridden standard action has nothing to roll; it is only logged. */
    override(action: ActionDetail): void {
      const sheet = idle();
      if (sheet === null) return;
      write(sheet, (past) => resolveOverride(past, action, { ...env, why: null }), null);
      settle();
    },
    cancel(): void {
      current = null;
      settle();
    },
    pending: () => current,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
