import type {
  CharacterCantrip,
  CharacterSpell,
  ClassChoice,
  ClassOptions,
  GrantedSpellChoice,
  SpellChoice,
  SubclassChoice,
} from '../models/Character';
import type { Translate } from './creationSources';
import type { StepResult } from './creationStep';
import { buildSpellPlan, type SpellPlan, type SpellSelection } from './spells';

export interface SpellStepInputs {
  classChoice: ClassChoice;
  level: number;
  /** The chosen subclass, when it adds spells or casting of its own. */
  subclass: SubclassChoice | undefined;
  options: ClassOptions;
  spells: readonly CharacterSpell[];
  cantrips: readonly CharacterCantrip[];
  /** The refs the class's spellbook picks name. */
  bookSpells: readonly string[];
  /** Refs already held that this step cannot take away. */
  kept?: readonly string[];
}

export interface SpellRow {
  spell: SpellChoice;
  checked: boolean;
  disabled: boolean;
  notInBook: boolean;
}

export interface SpellStepView {
  plan: SpellPlan;
  /** Granted outright by the subclass, never part of the pickable list. */
  granted: GrantedSpellChoice[];
  cantrips: SpellRow[];
  cantripCount: number;
  groups: { level: number; rows: SpellRow[] }[];
  /** Chosen on the class step, so shown here without ticks. */
  book: SpellChoice[];
  preparedCount: number;
}

export function spellStepView(inputs: SpellStepInputs): SpellStepView {
  const plan = planFor(inputs);
  const cantripCount = ownCantrips(inputs).length;
  const preparedCount = preparedCountOf(inputs);
  const prepared = inputs.options.spells.filter(
    (spell) => spell.level > 0 && spell.level <= plan.maxSpellLevel
  );
  const levels = [...new Set(prepared.map((spell) => spell.level))].sort((a, b) => a - b);
  const kept = new Set(inputs.kept);
  const preparedRow = (spell: SpellChoice): SpellRow => {
    const checked = isPrepared(inputs, spell.ref);
    const notInBook = plan.spellbook && !inputs.bookSpells.includes(spell.ref);
    return {
      spell,
      checked,
      disabled:
        kept.has(spell.ref) || (!checked && (preparedCount >= plan.preparedCap || notInBook)),
      notInBook,
    };
  };
  return {
    plan,
    granted: (inputs.subclass?.grantedSpells ?? []).filter(
      (spell) => spell.grantLevel === null || spell.grantLevel <= inputs.level
    ),
    cantrips: inputs.options.spells
      .filter((spell) => spell.level === 0)
      .map((spell) => {
        const checked = ownCantrips(inputs).some((entry) => entry.spell === spell.ref);
        const disabled = kept.has(spell.ref) || (!checked && cantripCount >= plan.cantripCap);
        return { spell, checked, disabled, notInBook: false };
      }),
    cantripCount,
    groups: levels.map((level) => ({
      level,
      rows: prepared.filter((spell) => spell.level === level).map(preparedRow),
    })),
    book: prepared.filter((spell) => inputs.bookSpells.includes(spell.ref)),
    preparedCount,
  };
}

export function toggleCantrip(
  inputs: SpellStepInputs,
  ref: string,
  checked: boolean,
  t: Translate
): StepResult<SpellSelection> {
  const owned = (entry: CharacterCantrip): boolean =>
    entry.class === inputs.classChoice.ref && entry.spell === ref;
  if (!checked) {
    return selection(
      inputs.spells,
      inputs.cantrips.filter((entry) => !owned(entry))
    );
  }
  if (inputs.cantrips.some(owned)) return null;
  const cap = planFor(inputs).cantripCap;
  if (ownCantrips(inputs).length >= cap) {
    return {
      warning: t({
        key: 'creation.spells.cantripCap',
        values: { class: inputs.classChoice.name, cap },
      }),
    };
  }
  return selection(inputs.spells, [
    ...inputs.cantrips,
    { spell: ref, class: inputs.classChoice.ref },
  ]);
}

export function togglePrepared(
  inputs: SpellStepInputs,
  ref: string,
  checked: boolean,
  t: Translate
): StepResult<SpellSelection> {
  const classRef = inputs.classChoice.ref;
  const owned = (entry: CharacterSpell): boolean => entry.class === classRef && entry.spell === ref;
  if (!checked) {
    return selection(
      inputs.spells.filter((entry) => !owned(entry)),
      inputs.cantrips
    );
  }
  if (isPrepared(inputs, ref)) return null;
  const plan = planFor(inputs);
  const name = inputs.classChoice.name;
  if (plan.spellbook && !inputs.bookSpells.includes(ref)) {
    const spell = inputs.options.spells.find((entry) => entry.ref === ref)?.name ?? ref;
    return { warning: t({ key: 'creation.spells.notInBook', values: { spell, class: name } }) };
  }
  if (preparedCountOf(inputs) >= plan.preparedCap) {
    return {
      warning: t({
        key: 'creation.spells.preparedCap',
        values: { class: name, cap: plan.preparedCap },
      }),
    };
  }
  if (inputs.spells.some(owned)) {
    const spells = inputs.spells.map((entry) => {
      if (!owned(entry)) return entry;
      return { ...entry, prepared: true };
    });
    return selection(spells, inputs.cantrips);
  }
  return selection(
    [
      ...inputs.spells,
      { spell: ref, class: classRef, prepared: true, inSpellbook: plan.spellbook },
    ],
    inputs.cantrips
  );
}

function planFor(inputs: SpellStepInputs): SpellPlan {
  return buildSpellPlan(inputs.classChoice, inputs.level, inputs.subclass);
}

function ownCantrips(inputs: SpellStepInputs): CharacterCantrip[] {
  return inputs.cantrips.filter(
    (entry) => entry.class === inputs.classChoice.ref && entry.granted !== true
  );
}

function ownSpells(inputs: SpellStepInputs): CharacterSpell[] {
  return inputs.spells.filter(
    (entry) => entry.class === inputs.classChoice.ref && entry.granted !== true
  );
}

function isPrepared(inputs: SpellStepInputs, ref: string): boolean {
  return ownSpells(inputs).some((entry) => entry.spell === ref && entry.prepared);
}

function preparedCountOf(inputs: SpellStepInputs): number {
  return ownSpells(inputs).filter((entry) => entry.prepared).length;
}

function selection(
  spells: readonly CharacterSpell[],
  cantrips: readonly CharacterCantrip[]
): StepResult<SpellSelection> {
  return { change: { spells: [...spells], cantrips: [...cantrips] } };
}
