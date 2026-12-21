import type {
  CharacterCantrip,
  CharacterSpell,
  ClassChoice,
  ClassOptions,
  GrantedSpellChoice,
  SpellChoice,
  SubclassChoice,
} from '../models/Character';
import type { SpellSchool } from '../models/ContentPack';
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

export interface SpellFilter {
  query: string;
  /** Empty means every level. */
  levels: readonly number[];
  /** Empty means every school. */
  schools: readonly SpellSchool[];
}

export interface SpellSearchView {
  /** The levels and schools the list holds, for the chips. */
  levels: number[];
  schools: SpellSchool[];
  rows: SpellRow[];
}

export function spellStepView(inputs: SpellStepInputs): SpellStepView {
  const plan = planFor(inputs);
  const row = rowBuilder(inputs, plan);
  const prepared = inputs.options.spells.filter(
    (spell) => spell.level > 0 && spell.level <= plan.maxSpellLevel
  );
  const levels = levelsOf(prepared);
  return {
    plan,
    granted: (inputs.subclass?.grantedSpells ?? []).filter(
      (spell) => spell.grantLevel === null || spell.grantLevel <= inputs.level
    ),
    cantrips: inputs.options.spells.filter((spell) => spell.level === 0).map(row),
    cantripCount: ownCantrips(inputs).length,
    groups: levels.map((level) => ({
      level,
      rows: prepared.filter((spell) => spell.level === level).map(row),
    })),
    book: prepared.filter((spell) => inputs.bookSpells.includes(spell.ref)),
    preparedCount: preparedCountOf(inputs),
  };
}

/** Every level of the list at once, narrowed by name, level and school. */
export function spellSearch(inputs: SpellStepInputs, filter: SpellFilter): SpellSearchView {
  const all = [...inputs.options.spells].sort((a, b) => a.level - b.level);
  const query = filter.query.trim().toLowerCase();
  const found = all.filter(
    (spell) =>
      spell.name.toLowerCase().includes(query) &&
      (filter.levels.length === 0 || filter.levels.includes(spell.level)) &&
      (filter.schools.length === 0 || filter.schools.includes(spell.school))
  );
  return {
    levels: levelsOf(all),
    schools: [...new Set(all.map((spell) => spell.school))].sort(),
    rows: found.map(rowBuilder(inputs, planFor(inputs))),
  };
}

function levelsOf(spells: readonly SpellChoice[]): number[] {
  return [...new Set(spells.map((spell) => spell.level))].sort((a, b) => a - b);
}

/** A cantrip is ticked against the cantrip cap, any other spell against the
 *  prepared cap, the book and the highest slot. */
function rowBuilder(inputs: SpellStepInputs, plan: SpellPlan): (spell: SpellChoice) => SpellRow {
  const cantripCount = ownCantrips(inputs).length;
  const preparedCount = preparedCountOf(inputs);
  const kept = new Set(inputs.kept);
  const granted = grantedRefs(inputs);
  return (spell) => {
    let checked: boolean;
    let full: boolean;
    let notInBook = false;
    if (granted.has(spell.ref)) {
      return { spell, checked: true, disabled: true, notInBook };
    }
    if (spell.level === 0) {
      checked = ownCantrips(inputs).some((entry) => entry.spell === spell.ref);
      full = cantripCount >= plan.cantripCap;
    } else {
      checked = isPrepared(inputs, spell.ref);
      notInBook = plan.spellbook && !inputs.bookSpells.includes(spell.ref);
      full = preparedCount >= plan.preparedCap || notInBook || spell.level > plan.maxSpellLevel;
    }
    return { spell, checked, disabled: kept.has(spell.ref) || (!checked && full), notInBook };
  };
}

export function toggleSpell(
  inputs: SpellStepInputs,
  spell: SpellChoice,
  checked: boolean,
  t: Translate
): StepResult<SpellSelection> {
  if (spell.level === 0) return toggleCantrip(inputs, spell.ref, checked, t);
  return togglePrepared(inputs, spell.ref, checked, t);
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

/** What a feature gives this class: held, and not the player's to untick. */
function grantedRefs(inputs: SpellStepInputs): Set<string> {
  const rows = [...inputs.spells, ...inputs.cantrips].filter(
    (entry) => entry.class === inputs.classChoice.ref && entry.granted === true
  );
  return new Set(rows.map((entry) => entry.spell));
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
