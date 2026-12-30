import { hasSlotFor } from './sheetActions';
import type { RollMode } from './advantage';
import { abilityModifier, concentrationSaveDc, deathSaveState } from './combat';
import { deriveSheet, effectiveAbilityScore, liveEffects } from './derive';
import { defaultPreference } from './rollDefaults';
import type { RollDisplay } from './sheetDice';
import { applyCost } from './sheetCombat';
import { actionReady, applyDamage, canAct } from './sheetHp';
import {
  affordableSpend,
  biggestHitDie,
  HIT_DIE,
  spendTotal,
  type HitDiceSpend,
} from './sheetHitDice';
import {
  castAt,
  concentrationSaveRoll,
  damageOutcome,
  deathSaveRoll,
  replacesConcentration,
  rollCard,
  type RollEnv,
} from './sheetOutcomes';
import {
  asksOnSelf,
  castElsewhere,
  checkRoll,
  ownSaveDc,
  ownSaveRoll,
  resolveStep,
  useOverride as resolveOverride,
  useReaction as resolveReaction,
  type PlayStep,
} from './sheetPlay';
import {
  healFromHitDice,
  longRest,
  restActionUsed,
  rollHitDicePool,
  shortRest,
  spentAfter,
  type Spent,
} from './sheetRest';
import { appendLogs } from './sheetLog';
import {
  abilityScore,
  checkKind,
  d20Request,
  isModeNote,
  planD20,
  proficiencyBonus,
  reasonFor,
  rollScopes,
  saveModifier,
  saveProficient,
  skillBase,
  skillSlug,
  type D20Request,
} from './sheetRolls';
import type { EffectRollBonus } from './derive';
import { toolCheckSkills } from './toolChecks';
import { ABILITY_NAMES, damageLabel } from './sheetText';
import type { MessageRef } from '../i18n/messages';
import { skillLabel, toolLabel } from '../i18n/vocabulary';
import type { AbilityCode, Ref } from '../models/ContentPack';
import type { AdvantagePreference, RollKind } from '../models/Advantage';
import type { CharacterRollLogEntry } from '../models/Character';
import type {
  ActionDetail,
  ActionStep,
  PackOwnSave,
  SheetData,
  SheetMetamagicContent,
  SkillSummary,
} from '../models/Sheet';
import {
  choicePlay,
  defaultDamageType,
  spendMetamagic,
  type CastChoice,
  type SpellExtra,
} from './sheetSpells';
import type { SheetStore } from './sheetStore';

/** A tool check as it rolls with one skill: that skill's effects apply. */
export interface SkillChoice {
  ref: Ref;
  label: string;
  mode: RollMode;
  effects: MessageRef[];
}

export type ModePrompt = Extract<Prompt, { kind: 'mode' }>;

/** The mode selected once a skill, or no skill, is picked. */
export function modeWithSkill(prompt: ModePrompt, skill: Ref | null): RollMode {
  const picked = prompt.skills.find((entry) => entry.ref === skill);
  if (picked === undefined) return prompt.suggested;
  return picked.mode;
}

/** The effects listed once a skill, or no skill, is picked. */
export function effectsWithSkill(prompt: ModePrompt, skill: Ref | null): MessageRef[] {
  const picked = prompt.skills.find((entry) => entry.ref === skill);
  if (picked === undefined) return prompt.effects;
  return picked.effects;
}

/** Advantage and Disadvantage together are a plain roll. */
function modeAgainst(disadvantage: boolean): RollMode {
  if (disadvantage) return 'normal';
  return 'advantage';
}

interface SkillOption extends SkillChoice {
  preview: EffectRollBonus;
  run: Throw;
}

interface Offer {
  skills: SkillOption[];
  preselected: Ref | null;
}

const NO_SKILLS: Offer = { skills: [], preselected: null };

/** The one thing a roll is waiting for. Nothing is spent or saved until the
 *  dice are thrown. */
export type Prompt =
  | { kind: 'replace'; name: string; held: string; confirm: () => void }
  | {
      kind: 'damageType';
      name: string;
      types: { type: string; label: string }[];
      choose: (type: string) => void;
    }
  | { kind: 'onSelf'; name: string; choose: (onSelf: boolean) => void }
  | {
      kind: 'mode';
      label: string;
      rollKind: RollKind;
      suggested: RollMode;
      /** The effects that grant advantage or disadvantage. */
      effects: MessageRef[];
      /** The proficient skills a tool check can also use; empty for other rolls. */
      skills: SkillChoice[];
      /** The skill the prompt opens with. */
      preselected: Ref | null;
      choose: (mode: RollMode, skill?: Ref | null) => void;
    }
  | { kind: 'concentrationSave'; dc: number; roll: () => void }
  /** Whether the number just rolled turned the failure into a success: only
   *  then is `cost` paid. */
  | { kind: 'worked'; name: string; cost: string; choose: (worked: boolean) => void }
  | { kind: 'result'; card: RollDisplay }
  /** What a press with no roll to show wrote down. */
  | { kind: 'logged'; entries: CharacterRollLogEntry[] };

interface Rolled {
  card: RollDisplay | null;
  commit: (sheet: SheetData) => SheetData;
  spent: Spent;
  /** A death save is written when its holder says so. */
  held?: boolean;
}

type Throw = (sheet: SheetData, mode: RollMode, spent: Spent, env: RollEnv) => Rolled | null;

export type RollFlow = ReturnType<typeof rollFlow>;

/** The prompts of one roll, one at a time and in the desktop's order. */
export function rollFlow(
  store: SheetStore,
  env: Omit<RollEnv, 'why'>,
  /** When a death save is written. The default writes at once. */
  hold: (write: () => void) => void = (write) => write()
) {
  let current: Prompt | null = null;
  /** The DCs of saves owed for damage, waiting for the open prompt. */
  const saves: number[] = [];
  /** The actions rolled whose cost waits for how it went. */
  const owedCosts: ActionDetail[] = [];
  /** The DC of the save whose dice question is open. */
  let askedDc = 0;
  /** The damage type each spell was last cast with, by action ref. */
  const damageTypes = new Map<string, string>();
  const listeners = new Set<() => void>();

  /** Shows the next owed save when nothing else is open, and tells the views. */
  function settle(): void {
    if (current === null) openOwedSave();
    if (current === null) openOwedCost();
    listeners.forEach((listener) => listener());
  }

  function openOwedSave(): void {
    const dc = saves.shift();
    if (dc !== undefined) current = savePrompt(dc);
  }

  function openOwedCost(): void {
    const action = owedCosts.shift();
    if (action !== undefined) current = workedPrompt(action);
  }

  function workedPrompt(action: ActionDetail): Prompt {
    const prompt: Prompt = {
      kind: 'worked',
      name: env.render(action.name),
      cost: action.costs.map((cost) => env.render(cost.label)).join(', '),
      choose: (worked) =>
        answer(prompt, () => {
          if (worked) store.update((past) => action.costs.reduce(applyCost, past));
        }),
    };
    return prompt;
  }

  function asksConcentrationSave(): boolean {
    if (current === null) return false;
    if (current.kind === 'concentrationSave') return true;
    return current.kind === 'mode' && current.rollKind === 'concentration_save';
  }

  /** A save owed after concentration has ended is not rolled. */
  store.subscribe(() => {
    if (store.state().sheet?.concentration != null) return;
    saves.length = 0;
    if (!asksConcentrationSave()) return;
    current = null;
    settle();
  });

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
    if (rolled.held === true && rolled.card !== null) {
      hold(() => store.update(rolled.commit));
      current = { kind: 'result', card: rolled.card };
      return;
    }
    write(sheet, rolled.commit, rolled.card);
  }

  /** Asks how many d20 first, when the habit and the effects disagree. */
  function withMode(
    sheet: SheetData,
    request: D20Request,
    run: Throw,
    after?: () => void,
    offer: Offer = NO_SKILLS
  ): void {
    const preference: AdvantagePreference =
      sheet.character.rules.rollPreferences?.[request.kind] ??
      defaultPreference(store.state().defaults, request.kind);
    const { plan, preview } = planD20(sheet, request, store.state().spent, preference);
    function thrown(mode: RollMode, skill: Ref | null = null): void {
      const used = offer.skills.find((entry) => entry.ref === skill);
      const granting: string[] = [];
      if (used !== undefined && mode === 'advantage') granting.push(used.label);
      const why = reasonFor(
        sheet,
        mode,
        request.kind,
        used?.preview ?? preview,
        preference,
        env.t,
        granting
      );
      throwDice(used?.run ?? run, mode, why);
      after?.();
    }
    if (!plan.ask && offer.skills.length === 0) {
      thrown(plan.mode);
      return;
    }
    const prompt: Prompt = {
      kind: 'mode',
      label: env.t(request.label),
      rollKind: request.kind,
      suggested: plan.mode,
      effects: preview.notes.filter(isModeNote),
      skills: offer.skills.map(({ ref, label, mode, effects }) => ({ ref, label, mode, effects })),
      preselected: offer.preselected,
      choose: (mode, skill) => answer(prompt, () => thrown(mode, skill)),
    };
    current = prompt;
  }

  function apply(play: PlayStep, after?: () => void): void {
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
      after?.();
      return;
    }
    withMode(sheet, request, run, after);
  }

  function askTarget(play: PlayStep, after?: () => void): void {
    if (!asksOnSelf(play)) {
      apply(play, after);
      return;
    }
    const prompt: Prompt = {
      kind: 'onSelf',
      name: env.render(play.action.name),
      choose: (onSelf) =>
        answer(prompt, () => {
          if (onSelf) {
            apply(play, after);
            return;
          }
          apply(castElsewhere(play), after);
        }),
    };
    current = prompt;
  }

  /** A step that deals one of several types asks for it before it is thrown. */
  function withType(action: ActionDetail, step: ActionStep, next: (step: ActionStep) => void): void {
    if (step.damageTypes === undefined) {
      next(step);
      return;
    }
    const prompt: Prompt = {
      kind: 'damageType',
      name: env.render(action.name),
      types: step.damageTypes.map((type) => ({ type, label: damageLabel(type, env.t) })),
      choose: (type) =>
        answer(prompt, () =>
          next({ ...step, damage: step.damage.map((damage) => ({ ...damage, type })) })
        ),
    };
    current = prompt;
  }

  function askReplace(sheet: SheetData, play: PlayStep, after?: () => void): void {
    const replaces = [play.step, ...play.effects].some((step) =>
      replacesConcentration(step, play.action, sheet, env.render)
    );
    if (!replaces) {
      askTarget(play, after);
      return;
    }
    const prompt: Prompt = {
      kind: 'replace',
      name: env.render(play.action.name),
      held: sheet.concentration?.name ?? '',
      confirm: () => answer(prompt, () => askTarget(play, after)),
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
            concentration: true,
            ability: 'CON',
            proficient: saveProficient(sheet.character, 'CON', liveEffects(sheet)),
          };
          askedDc = dc;
          withMode(sheet, request, run);
        }),
    };
    return prompt;
  }

  /** An ability check, a saving throw, a skill or initiative. `modifier` is
   *  the character's own bonus. */
  function check(
    sheet: SheetData,
    label: MessageRef,
    modifier: number,
    kind: 'check' | 'save' | 'initiative',
    ability: AbilityCode,
    proficient = false,
    skill: Ref | null = null
  ): void {
    const roll = { label, modifier, kind, ability, proficient, skill };
    const request: D20Request = {
      kind: checkKind(kind, skill !== null),
      label,
      scopes: rollScopes(kind, skill !== null),
      ability,
      proficient,
      skill: skillSlug(skill),
    };
    withMode(sheet, request, (past, mode, spent, rollEnv) =>
      checkRoll(past, roll, mode, spent, rollEnv)
    );
    settle();
  }

  /** A trained tool, with its ability and the Proficiency Bonus. A skill adds
   *  its own effects, and its Expertise doubles the bonus. */
  function toolCheck(ref: Ref): void {
    const sheet = idle();
    const tool = sheet?.training.tools.find((entry) => entry.ref === ref);
    if (sheet === null || tool === undefined || tool.ability === null) return;
    const ability = tool.ability;
    const name = toolLabel(tool.ref, tool.name, env.t);
    const label: MessageRef = { key: 'sheet.log.check', values: { action: name } };
    const bonus = proficiencyBonus(sheet.character);
    const modifier = abilityModifier(abilityScore(sheet, ability)) + bonus;
    const request: D20Request = {
      kind: checkKind('check', false),
      label,
      scopes: rollScopes('check'),
      ability,
      proficient: true,
    };

    function runWith(skill: Ref | null, total: number): Throw {
      const roll = { label, modifier: total, kind: 'check' as const, ability, proficient: true, skill };
      return (past, mode, spent, rollEnv) => checkRoll(past, roll, mode, spent, rollEnv);
    }

    function option(past: SheetData, skill: SkillSummary): SkillOption {
      const withSkill: D20Request = {
        ...request,
        scopes: rollScopes('check', true),
        skill: skillSlug(skill.ref),
      };
      const { preview } = planD20(past, withSkill, store.state().spent, 'ask');
      let total = modifier;
      if (skill.expertise) total += bonus;
      return {
        ref: skill.ref,
        label: skillLabel(skill.ref, skill.name, env.t),
        mode: modeAgainst(preview.disadvantage),
        effects: preview.notes.filter(isModeNote),
        preview,
        run: runWith(skill.ref, total),
      };
    }

    const trained = toolCheckSkills(tool, deriveSheet(sheet).skills);
    const offer: Offer = {
      skills: trained.map((skill) => option(sheet, skill)),
      preselected: trained.find((skill) => skill.ability === ability)?.ref ?? null,
    };
    withMode(sheet, request, runWith(null, modifier), undefined, offer);
    settle();
  }

  /** A rest ends whatever roll was waiting; nothing was spent on it. */
  function beginRest(event: 'shortRest' | 'longRest'): void {
    saves.length = 0;
    owedCosts.length = 0;
    current = null;
    store.spend(spentAfter(event, store.state().spent));
  }

  /** Each die size asked for is rolled and adds CON; one card shows them all. */
  function spendHitDice(sheet: SheetData, spend: HitDiceSpend): void {
    const constitution = abilityModifier(
      effectiveAbilityScore(sheet.character, 'CON', liveEffects(sheet))
    );
    const rolled = rollHitDicePool(spend, constitution, env.random);
    const count = spendTotal(spend);
    const label: MessageRef = { key: 'sheet.log.hitDice', values: { count } };
    const card = rollCard(label, rolled.dice, rolled.healed, { ...env, why: null });
    store.update((past) => healFromHitDice(past, spend, rolled.healed, env.t, env.now));
    current = { kind: 'result', card };
  }

  /** The type picked for a spell, else the first of its choices. */
  function damageType(ref: string): string | null {
    const picked = damageTypes.get(ref);
    if (picked !== undefined) return picked;
    const sheet = store.state().sheet;
    const action = sheet?.actions.find((entry) => entry.ref === ref);
    if (sheet === null || action === undefined) return null;
    return defaultDamageType(sheet, action);
  }

  /** The save the character makes for the action itself. */
  function ownSave(sheet: SheetData, action: ActionDetail, save: PackOwnSave): void {
    const request: D20Request = {
      kind: 'save',
      label: {
        key: 'sheet.log.ownSave',
        values: { action: env.render(action.name), dc: ownSaveDc(sheet, action, save) },
      },
      scopes: rollScopes('save'),
      ability: save.ability,
      proficient: saveProficient(sheet.character, save.ability, liveEffects(sheet)),
    };
    withMode(sheet, request, (past, mode, spent, rollEnv) =>
      ownSaveRoll(past, action, save, mode, spent, rollEnv)
    );
  }

  /** `after` runs once the cast has happened, never on a cancel. */
  function start(play: PlayStep, after?: () => void): void {
    const sheet = idle();
    const { action, step } = play;
    if (sheet === null || !hasSlotFor(sheet, action) || !actionReady(sheet, action)) return;
    if (action.ownSave !== undefined) {
      ownSave(sheet, action, action.ownSave);
    } else if (step.dice === HIT_DIE) {
      const spend = biggestHitDie(sheet);
      if (spend !== null) spendHitDice(sheet, spend);
    } else if (action.spendOnSuccess) {
      askReplace(sheet, { ...play, action: { ...action, costs: [] } }, () => {
        owedCosts.push(action);
      });
    } else {
      withType(action, step, (typed) => askReplace(sheet, { ...play, step: typed }, after));
    }
    settle();
  }

  /** The option never changes the spell; its points are spent once it is cast. */
  function castWith(play: PlayStep, option: SheetMetamagicContent | null): void {
    if (option === null) {
      start(play);
      return;
    }
    start(play, () => store.update((past) => spendMetamagic(past, option, env.t, env.now)));
  }

  /** Damage on its own: the hit was decided by an earlier roll. */
  function damageRoll(action: ActionDetail, step: ActionStep): void {
    if (idle() === null) return;
    withType(action, step, (typed) => throwDamage(action, typed));
    settle();
  }

  function throwDamage(action: ActionDetail, step: ActionStep): void {
    const cast = castAt(action, step, null, damageType(action.ref));
    const run: Throw = (sheet, _mode, spent, rollEnv) => {
      const outcome = damageOutcome(sheet, cast.action, cast.step, spent, rollEnv);
      const commit = (past: SheetData): SheetData => ({
        ...past,
        rollLog: appendLogs(past.rollLog, outcome.entries, rollEnv.now),
      });
      return { card: outcome.display, commit, spent: outcome.spent };
    };
    throwDice(run, 'normal', null);
  }

  return {
    start,
    castWith,
    damageRoll,
    toolCheck,
    /** A roll a spell row offers beside its cast; neither spends the slot. */
    spellExtra(extra: SpellExtra): void {
      if ('again' in extra) {
        start(extra.again);
        return;
      }
      damageRoll(extra.damage.cast, extra.damage.step);
    },
    /** The answer to a cast question: its type is kept and the spell thrown. */
    cast(choice: CastChoice): void {
      const { damageType: type } = choice;
      if (type !== null) damageTypes.set(choice.cast.action.ref, type);
      const play = choicePlay(choice);
      if (play !== null) castWith(play, choice.metamagic ?? null);
    },
    initiative(): void {
      const sheet = idle();
      if (sheet === null) return;
      check(
        sheet,
        { key: 'sheet.log.initiative' },
        abilityModifier(abilityScore(sheet, 'DEX')),
        'initiative',
        'DEX',
        deriveSheet(sheet).initiativeProficient
      );
    },
    abilityCheck(ability: AbilityCode): void {
      const sheet = idle();
      if (sheet === null) return;
      const action = env.t({ key: ABILITY_NAMES[ability] });
      const label: MessageRef = { key: 'sheet.log.check', values: { action } };
      check(sheet, label, abilityModifier(abilityScore(sheet, ability)), 'check', ability);
    },
    savingThrow(ability: AbilityCode): void {
      const sheet = idle();
      if (sheet === null) return;
      const effects = liveEffects(sheet);
      const action = env.t({ key: ABILITY_NAMES[ability] });
      check(
        sheet,
        { key: 'sheet.log.save', values: { action } },
        saveModifier(sheet.character, ability, effects),
        'save',
        ability,
        saveProficient(sheet.character, ability, effects)
      );
    },
    skillCheck(skill: SkillSummary): void {
      const sheet = idle();
      if (sheet === null) return;
      const action = skillLabel(skill.ref, skill.name, env.t);
      check(
        sheet,
        { key: 'sheet.log.check', values: { action } },
        skillBase(sheet, skill),
        'check',
        skill.ability,
        skill.proficient || skill.expertise,
        skill.ref
      );
    },
    /** Returns the hit dice spent: no more of a size than are left. A rest
     *  cannot start at 0 hit points. */
    shortRest(request: HitDiceSpend): number {
      const sheet = store.state().sheet;
      if (sheet === null || !canAct(sheet)) return 0;
      const spend = affordableSpend(sheet, request);
      const count = spendTotal(spend);
      beginRest('shortRest');
      store.update((past) => shortRest(past));
      const rested = store.state().sheet;
      if (count > 0 && rested !== null) spendHitDice(rested, spend);
      settle();
      return count;
    },
    longRest(): void {
      const sheet = store.state().sheet;
      if (sheet === null || !canAct(sheet)) return;
      beginRest('longRest');
      store.update((past) => longRest(past, env.t, env.now, env.random));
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
      withMode(sheet, request, (past, mode, spent, rollEnv) => ({
        ...deathSaveRoll(past, mode, spent, rollEnv),
        held: true,
      }));
      settle();
    },
    /** Every hit taken while concentrating owes its own save. */
    damage(amount: number, critical = false): void {
      if (amount <= 0) return;
      store.update((sheet) => applyDamage(sheet, amount, env.t, env.now, critical));
      if (store.state().sheet?.concentration == null) return;
      saves.push(concentrationSaveDc(amount));
      settle();
    },
    damageType,
    chooseDamageType(ref: string, type: string): void {
      damageTypes.set(ref, type);
    },
    /** Only a reroll throws a d20, so only a reroll can ask how many. */
    reaction(action: ActionDetail): void {
      const sheet = idle();
      if (sheet === null || restActionUsed(sheet, action)) return;
      if (!hasSlotFor(sheet, action) || !actionReady(sheet, action)) return;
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
      if (current?.kind === 'mode' && current.rollKind === 'concentration_save') {
        saves.unshift(askedDc);
      }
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
