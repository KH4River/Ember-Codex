import { readFileSync } from 'node:fs';

import { EN } from '../i18n/en';
import { ES } from '../i18n/es';
import { text, translate, renderDisplay } from '../i18n/messages';
import type { AbilityCode } from '../models/ContentPack';
import type { SheetData, SheetEffectRollModifier, SkillSummary } from '../models/Sheet';
import {
  action,
  deepFreeze,
  sheetEffect,
  sheetWith,
  step,
} from '../testing/sheet-fixture';
import { deriveSheet } from './derive';
import {
  abilityScore,
  attackModifier,
  checkKind,
  d20Request,
  isModeNote,
  planD20,
  proficiencyBonus,
  reasonFor,
  rollBonus,
  rollContext,
  rollScopes,
  saveModifier,
  skillBase,
  type D20Request,
} from './sheetRolls';
import type { Spent } from './sheetRest';

const english = (message: Parameters<typeof translate>[1]) => translate(EN, message);
const render = (value: Parameters<typeof renderDisplay>[1]) => renderDisplay(EN, value);
const none: Spent = { turn: new Set(), rest: new Set() };

const rider = (overrides: Partial<SheetEffectRollModifier>): SheetEffectRollModifier => ({
  id: 1,
  scope: 'save',
  ability: null,
  kind: 'flat',
  amount: 1,
  dice: null,
  damageType: null,
  trigger: null,
  basis: null,
  multiplier: { numerator: 1, denominator: 1 },
  when: null,
  limit: 'none',
  ...overrides,
});

const withScores = (
  scores: Partial<Record<AbilityCode, number>>,
  overrides: Partial<SheetData> = {},
): SheetData => {
  const base = sheetWith();
  return deepFreeze(
    sheetWith({
      character: {
        ...base.character,
        classes: [{ class: 'test/fighter', level: 5, subclass: null }],
        abilities: base.character.abilities.map((row) => ({
          ...row,
          base: scores[row.ability] ?? row.base,
        })),
      },
      ...overrides,
    }),
  );
};

const saveRequest: D20Request = {
  kind: 'save',
  label: { key: 'sheet.log.save', values: { action: 'Wisdom' } },
  scopes: ['save'],
  ability: 'WIS',
  proficient: false,
};

describe('modifiers', () => {
  it('uses the one proficiency formula the sheet prints', () => {
    const sheet = withScores({});
    expect(proficiencyBonus(sheet.character)).toBe(3);
  });

  it('adds proficiency to a save the character is trained in', () => {
    const base = withScores({ WIS: 14 });
    const trained = deepFreeze({
      ...base,
      character: {
        ...base.character,
        abilities: base.character.abilities.map((row) =>
          row.ability === 'WIS' ? { ...row, proficient: true } : row,
        ),
      },
    });
    expect(saveModifier(base.character, 'WIS', [])).toBe(2);
    expect(saveModifier(trained.character, 'WIS', [])).toBe(5);
  });

  it('adds proficiency to a save an effect grants', () => {
    const sheet = withScores({ WIS: 14 });
    const granted = sheetEffect({ saveProficiencies: ['WIS'] });
    expect(saveModifier(sheet.character, 'WIS', [granted])).toBe(5);
  });

  it('adds proficiency to an attack unless the step says none', () => {
    const sheet = withScores({ STR: 16 });
    const weapon = step({ ability: 'STR', bonus: 1, proficiency: 'weapon' });
    expect(attackModifier(sheet.character, weapon, [])).toBe(7);
    expect(attackModifier(sheet.character, { ...weapon, proficiency: 'none' }, [])).toBe(4);
    expect(attackModifier(sheet.character, { ...weapon, ability: null, bonus: 5 }, [])).toBe(5);
  });

  it('equals the skill total the sheet derives', () => {
    const sheet = withScores({ DEX: 14 });
    const skill: SkillSummary = {
      ref: 'test/stealth',
      name: 'Stealth',
      ability: 'DEX',
      proficient: true,
      expertise: true,
      modifier: 0,
    };
    expect(skillBase(sheet, skill)).toBe(2 + 3 + 3);
    const picked = {
      ...sheet,
      skills: [skill],
      character: {
        ...sheet.character,
        skills: [{ skill: 'test/stealth', proficient: true, expertise: true }],
      },
    };
    const derived = deriveSheet(picked);
    expect(derived.skills[0].modifier).toBe(skillBase(sheet, skill));
  });

  it('reads an ability score through the live effects', () => {
    expect(abilityScore(withScores({ CHA: 12 }), 'CHA')).toBe(12);
  });

  it('builds the context a conditional row reads', () => {
    const sheet = withScores({ STR: 18 });
    const context = rollContext(sheet.character, [], true);
    expect(context).toMatchObject({ proficiencyBonus: 3, proficient: true, level: 5 });
    expect(context.abilityScores.STR).toBe(18);
  });
});

describe('scopes and kinds', () => {
  it('names the scopes a check, a skill and an initiative roll', () => {
    expect(rollScopes('save')).toEqual(['save']);
    expect(rollScopes('check')).toEqual(['ability_check']);
    expect(rollScopes('check', true)).toEqual(['ability_check', 'skill_check']);
    expect(rollScopes('initiative')).toEqual(['initiative', 'ability_check', 'skill_check']);
  });

  it('names the roll kind', () => {
    expect(checkKind('check', false)).toBe('ability_check');
    expect(checkKind('check', true)).toBe('skill_check');
    expect(checkKind('save', false)).toBe('save');
  });

  it('spots the notes that grant a mode', () => {
    expect(isModeNote({ key: 'sheet.roll.effect.advantage' })).toBe(true);
    expect(isModeNote({ key: 'sheet.roll.effect.flat' })).toBe(false);
  });
});

describe('d20Request', () => {
  const sheet = withScores({});
  const strike = action({ name: text('Strike') });

  it('asks a weapon attack for a weapon roll and a spell attack for a spell roll', () => {
    const weapon = d20Request(sheet, strike, step({ kind: 'attack', proficiency: 'weapon' }), render);
    const spell = d20Request(sheet, strike, step({ kind: 'attack', proficiency: 'spell' }), render);
    expect(weapon?.kind).toBe('weapon_attack');
    expect(spell?.kind).toBe('spell_attack');
    expect(weapon?.label).toEqual({ key: 'sheet.log.attack', values: { action: 'Strike' } });
  });

  it('knows a save is proficient from the character', () => {
    const trained = deepFreeze({
      ...sheet,
      character: {
        ...sheet.character,
        abilities: sheet.character.abilities.map((row) =>
          row.ability === 'CON' ? { ...row, proficient: true } : row,
        ),
      },
    });
    const request = d20Request(trained, strike, step({ kind: 'save', ability: 'CON' }), render);
    expect(request).toMatchObject({ kind: 'save', proficient: true, scopes: ['save'] });
  });

  it('is null for a step that throws no d20', () => {
    expect(d20Request(sheet, strike, step({ kind: 'damage' }), render)).toBeNull();
  });
});

describe('planD20', () => {
  const grantsAdvantage = sheetEffect({
    name: 'Bardic',
    rollModifiers: [rider({ id: 2, kind: 'advantage', amount: 0 })],
  });
  const grantsDisadvantage = sheetEffect({
    ref: 'test/other',
    name: 'Burdened',
    rollModifiers: [rider({ id: 3, kind: 'disadvantage', amount: 0 })],
  });
  const plan = (preference: 'never' | 'ask' | 'always', effects = [grantsAdvantage]) =>
    planD20(withScores({}, { effects }), saveRequest, none, preference).plan;

  it('rolls plain with no effects and no habit', () => {
    expect(plan('never', [])).toEqual({ mode: 'normal', ask: false });
  });

  it('asks every time for Ask, even with nothing granted', () => {
    expect(plan('ask', [])).toEqual({ mode: 'normal', ask: true });
  });

  it('rolls with advantage for Always', () => {
    expect(plan('always', [])).toEqual({ mode: 'advantage', ask: false });
  });

  it('asks and suggests advantage when an effect grants it', () => {
    expect(plan('never')).toEqual({ mode: 'advantage', ask: true });
  });

  it('asks for a plain roll when the effects disagree', () => {
    expect(plan('never', [grantsAdvantage, grantsDisadvantage])).toEqual({
      mode: 'normal',
      ask: true,
    });
  });

  it('lists the effects behind the suggestion', () => {
    const { preview } = planD20(withScores({}, { effects: [grantsAdvantage] }), saveRequest, none, 'never');
    expect(preview.notes.filter(isModeNote)).toHaveLength(1);
  });
});

describe('a rider that fires once', () => {
  const once = sheetEffect({
    name: 'Smite',
    rollModifiers: [rider({ id: 9, kind: 'flat', amount: 2, limit: 'turn' })],
  });
  const sheet = withScores({}, { effects: [once] });
  const spent: Spent = deepFreeze({ turn: new Set<number>(), rest: new Set<number>() });

  it('previews without spending: the input sets are unchanged', () => {
    const { preview } = planD20(sheet, saveRequest, spent, 'never');
    expect(preview.usedTurn).toEqual([9]);
    expect(spent.turn.size).toBe(0);
  });

  it('is marked used only when the roll takes its bonus', () => {
    const context = rollContext(sheet.character, sheet.effects, false);
    const first = rollBonus(sheet.effects, ['save'], 'WIS', context, spent);
    expect(first.bonus.modifier).toBe(2);
    expect([...first.spent.turn]).toEqual([9]);
    const second = rollBonus(sheet.effects, ['save'], 'WIS', context, first.spent);
    expect(second.bonus.modifier).toBe(0);
  });

  it('keeps the same set when nothing fired', () => {
    const context = rollContext(sheet.character, [], false);
    const result = rollBonus([], ['save'], 'WIS', context, spent);
    expect(result.spent.turn).toBe(spent.turn);
    expect(result.spent.rest).toBe(spent.rest);
  });

  it('is available again after the turn ends', () => {
    const context = rollContext(sheet.character, sheet.effects, false);
    const used = rollBonus(sheet.effects, ['save'], 'WIS', context, spent).spent;
    const fresh = { turn: new Set<number>(), rest: used.rest };
    expect(rollBonus(sheet.effects, ['save'], 'WIS', context, fresh).bonus.modifier).toBe(2);
  });
});

describe('reasonFor', () => {
  const granted = sheetEffect({
    name: 'Bardic',
    rollModifiers: [rider({ id: 2, kind: 'advantage', amount: 0 })],
  });
  const preview = (effects: ReturnType<typeof sheetEffect>[]) =>
    planD20(withScores({}, { effects }), saveRequest, none, 'never').preview;

  it('is empty for a plain roll', () => {
    expect(reasonFor(withScores({}), 'normal', 'save', preview([]), 'never', english)).toBeNull();
  });

  it('names the effect that granted the mode', () => {
    const reason = reasonFor(withScores({}), 'advantage', 'save', preview([granted]), 'never', english);
    expect(reason).toContain('Bardic');
  });

  it('says the player chose it when nothing granted it', () => {
    const chosen = reasonFor(withScores({}), 'advantage', 'save', preview([]), 'ask', english);
    expect(chosen).toBe(english({ key: 'advantage.reason.choice', values: { mode: english({ key: 'advantage.mode.advantage' }) } }));
  });

  it('tells the app default from the character’s own rule', () => {
    const app = reasonFor(withScores({}), 'advantage', 'save', preview([]), 'always', english);
    const own = withScores({}, {
      character: {
        ...withScores({}).character,
        rules: { ...withScores({}).character.rules, rollPreferences: { save: 'always' } },
      },
    });
    const character = reasonFor(own, 'advantage', 'save', preview([]), 'always', english);
    expect(app).not.toBe(character);
  });

  it('words the reason in the translator language', () => {
    const spanish = reasonFor(withScores({}), 'advantage', 'save', preview([granted]), 'never', (m) => translate(ES, m));
    expect(spanish).not.toBe(reasonFor(withScores({}), 'advantage', 'save', preview([granted]), 'never', english));
  });
});

describe('purity', () => {
  it('reads no ambient randomness or clock', () => {
    const source = readFileSync(new URL('./sheetRolls.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/Math\.random|Date\.now|new Date/);
  });
});
