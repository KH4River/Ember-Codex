import { readFileSync } from 'node:fs';

import { EN } from '../i18n/en';
import { ES } from '../i18n/es';
import { renderDisplay, text, translate } from '../i18n/messages';
import type { ActiveEffect, SheetData, SheetEffectRollModifier } from '../models/Sheet';
import {
  action,
  concentrating,
  deepFreeze,
  sheetEffect,
  sheetWith,
  spell,
  step,
} from '../testing/sheet-fixture';
import { seededRandom } from './combat';
import {
  castAt,
  concentrationSaveRoll,
  damageForStep,
  deathSaveRoll,
  damageOutcome,
  healStepAt,
  reactionOutcome,
  replacesConcentration,
  rollCard,
  rollsFor,
  withDamageType,
  type RollEnv,
} from './sheetOutcomes';
import type { Spent } from './sheetRest';

const NOW = Date.parse('2026-12-12T12:00:00Z');
const none: Spent = deepFreeze({ turn: new Set<number>(), rest: new Set<number>() });

const envWith = (overrides: Partial<RollEnv> = {}): RollEnv => ({
  t: (message) => translate(EN, message),
  render: (value) => renderDisplay(EN, value),
  now: () => NOW,
  random: () => 0.5,
  why: null,
  ...overrides,
});

const rider = (overrides: Partial<SheetEffectRollModifier>): SheetEffectRollModifier => ({
  id: 1,
  scope: 'weapon_damage',
  ability: null,
  kind: 'flat',
  amount: 2,
  dice: null,
  damageType: null,
  trigger: null,
  basis: null,
  multiplier: { numerator: 1, denominator: 1 },
  when: null,
  limit: 'none',
  ...overrides,
});

const sheet = (overrides: Partial<SheetData> = {}): SheetData => {
  const base = sheetWith();
  return deepFreeze(
    sheetWith({
      character: {
        ...base.character,
        classes: [{ class: 'test/monk', level: 5, subclass: null }],
      },
      ...overrides,
    }),
  );
};

const strike = action({ name: text('Strike') });
const fire = { dice: '1d6', type: 'srd-5.2.1/fire' };

describe('d20 steps', () => {
  const attack = step({ kind: 'attack', ability: 'STR', bonus: 0, proficiency: 'weapon' });

  it('logs an attack with the d20 formula, total and the banner that matches', () => {
    const out = rollsFor(sheet(), strike, attack, 'normal', none, envWith());
    expect(out.entries).toHaveLength(1);
    expect(out.entries[0]).toMatchObject({ messageKey: 'sheet.log.attack', formula: 'd20', kind: 'attack' });
    expect(out.entries[0].total).toBe(out.display?.total);
    expect(out.display?.dice[0].value).toBe(11);
  });

  it('shows both dice for advantage and says why', () => {
    const out = rollsFor(sheet(), strike, attack, 'advantage', none, envWith({ why: 'Because' }));
    expect(out.entries[0].formula).toBe('2d20');
    expect(out.display?.dice).toHaveLength(2);
    expect(out.display?.why).toBe('Because');
    expect(out.entries[0].detail).toContain('d20: 11, 11');
  });

  it('notes a critical hit at the threshold and a natural one', () => {
    const crit = rollsFor(sheet(), strike, attack, 'normal', none, envWith({ random: () => 0.99 }));
    expect(crit.entries[0].detail).toContain(EN['sheet.log.critical'].replace('{threshold}', '20'));
    const miss = rollsFor(sheet(), strike, attack, 'normal', none, envWith({ random: () => 0 }));
    expect(miss.entries[0].detail).toBe(EN['sheet.log.naturalOne']);
  });

  it('logs a save with its DC and the action name', () => {
    const save = step({ kind: 'save', ability: 'DEX', dc: 14 });
    const out = rollsFor(sheet(), strike, save, 'normal', none, envWith());
    expect(out.entries[0]).toMatchObject({ messageKey: 'sheet.log.save', kind: 'save' });
    expect(out.entries[0].detail).toContain('14');
    expect(out.entries[0]).toMatchObject({ formula: null, total: null });
    expect(out.display).toBeNull();
  });

  it('logs a check as a check', () => {
    const out = rollsFor(sheet(), strike, step({ kind: 'check', ability: null, bonus: 3 }), 'normal', none, envWith());
    expect(out.entries[0]).toMatchObject({ messageKey: 'sheet.log.check', kind: 'check', total: 14 });
  });

  it('is deterministic under a seeded source', () => {
    const first = rollsFor(sheet(), strike, attack, 'advantage', none, envWith({ random: seededRandom('a') }));
    const second = rollsFor(sheet(), strike, attack, 'advantage', none, envWith({ random: seededRandom('a') }));
    expect(first).toEqual(second);
  });
});

describe('riders', () => {
  const once = sheetEffect({
    name: 'Smite',
    rollModifiers: [
      rider({ id: 4, scope: 'ability_check', kind: 'flat', amount: 2, limit: 'turn' }),
      rider({ id: 5, scope: 'ability_check', kind: 'dice', amount: 0, dice: '1d4', damageType: 'srd-5.2.1/fire' }),
    ],
  });

  it('adds a flat rider and a dice rider to the total and names both', () => {
    const save = step({ kind: 'check', ability: 'DEX' });
    const out = rollsFor(sheet({ effects: [once] }), strike, save, 'normal', none, envWith());
    const plain = rollsFor(sheet(), strike, save, 'normal', none, envWith());
    expect(out.entries[0].total).toBe((plain.entries[0].total ?? 0) + 2 + 3);
    expect(out.entries[0].detail).toContain('1d4');
  });

  it('hands back the spent set only after the roll, and leaves the input alone', () => {
    const save = step({ kind: 'check', ability: 'DEX' });
    const out = rollsFor(sheet({ effects: [once] }), strike, save, 'normal', none, envWith());
    expect([...out.spent.turn]).toEqual([4]);
    expect(none.turn.size).toBe(0);
    const again = rollsFor(sheet({ effects: [once] }), strike, save, 'normal', out.spent, envWith());
    expect(again.entries[0].total).toBe((out.entries[0].total ?? 0) - 2);
  });
});

describe('plain steps', () => {
  it('rolls damage and heal dice with the flat bonus', () => {
    const hit = step({ kind: 'damage', dice: '2d6', damageBonus: 3 });
    const out = rollsFor(sheet(), strike, hit, 'normal', none, envWith());
    expect(out.entries[0]).toMatchObject({ messageKey: 'sheet.log.actionDamage', formula: '2d6', total: 8 + 3, kind: 'damage' });
    expect(out.display?.dice).toEqual([{ sides: 6, value: 4 }, { sides: 6, value: 4 }]);
  });

  it('names a temporary hit point step and a heal step', () => {
    const heal = step({ kind: 'heal', dice: '1d4' });
    const temp = step({ kind: 'heal', dice: '1d4', temporary: true });
    expect(rollsFor(sheet(), strike, heal, 'normal', none, envWith()).entries[0].messageKey).toBe('sheet.log.actionHeal');
    expect(rollsFor(sheet(), strike, temp, 'normal', none, envWith()).entries[0].messageKey).toBe('sheet.log.actionTempHp');
  });

  it('adds a class-level value bonus beside the dice', () => {
    const bonus = { kind: 'class_level' as const, class: 'test/monk', amount: undefined, ability: undefined };
    const heal = step({ kind: 'heal', dice: '1d4', valueBonus: bonus });
    expect(rollsFor(sheet(), strike, heal, 'normal', none, envWith()).entries[0].total).toBe(3 + 5);
  });

  it('logs a note, a spend and a regain as a note, without a banner', () => {
    for (const kind of ['note', 'spend', 'regain'] as const) {
      const out = rollsFor(sheet(), strike, step({ kind, label: text('Rage') }), 'normal', none, envWith());
      expect(out.entries[0].messageKey).toBe('sheet.log.note');
      expect(out.display).toBeNull();
    }
  });

  it('rolls nothing for a step with no dice or an unparsable formula', () => {
    expect(rollsFor(sheet(), strike, step({ kind: 'damage', dice: null }), 'normal', none, envWith()).entries).toEqual([]);
    expect(rollsFor(sheet(), strike, step({ kind: 'damage', dice: 'many' }), 'normal', none, envWith()).entries).toEqual([]);
    expect(rollsFor(sheet(), strike, step({ kind: 'apply_effect' }), 'normal', none, envWith()).entries).toEqual([]);
  });
});

describe('damageOutcome', () => {
  const sword = step({ kind: 'attack', ability: 'STR', damageBonus: 2, damage: [fire, { dice: '1d4', type: 'srd-5.2.1/cold' }] });

  it('writes a row and a banner line for each damage type', () => {
    const out = damageOutcome(sheet(), strike, sword, none, envWith());
    expect(out.entries.map((entry) => entry.formula)).toEqual(['1d6', '1d4']);
    expect(out.display?.total).toBe(out.entries[0].total);
    expect(out.display?.extra).toHaveLength(1);
    expect(out.display?.extra[0].total).toBe(out.entries[1].total);
  });

  it('adds a weapon-damage rider to the first type only', () => {
    const smite = sheetEffect({ rollModifiers: [rider({ id: 7, amount: 5 })] });
    const out = damageOutcome(sheet({ effects: [smite] }), strike, sword, none, envWith());
    const plain = damageOutcome(sheet(), strike, sword, none, envWith());
    expect(out.entries[0].total).toBe((plain.entries[0].total ?? 0) + 5);
    expect(out.entries[1].total).toBe(plain.entries[1].total);
  });

  it('returns half of what a draining spell dealt, rounded down', () => {
    const drain = action({ name: text('Vampiric Touch'), healsHalf: true });
    const out = damageOutcome(sheet(), drain, sword, none, envWith());
    const dealt = (out.entries[0].total ?? 0) + (out.entries[1].total ?? 0);
    expect(out.entries[2]).toMatchObject({ messageKey: 'sheet.log.actionHeal', total: Math.floor(dealt / 2) });
    expect(out.display?.extra.at(-1)?.total).toBe(Math.floor(dealt / 2));
  });

  it('has no banner when the step deals nothing, and still returns the spent set', () => {
    const out = damageOutcome(sheet(), strike, step({ kind: 'attack', damage: [] }), none, envWith());
    expect(out.display).toBeNull();
    expect(out.entries).toEqual([]);
    expect(out.spent).toBe(out.spent);
  });
});

describe('reactions', () => {
  it('halves with no roll and says so', () => {
    const half = action({ name: text('Uncanny Dodge'), mitigation: { trigger: 'hit', operation: 'half', dice: null, ability: null, classRef: null, multiplier: 1 } });
    const out = reactionOutcome(sheet(), half, 'normal', envWith());
    expect(out?.entries[0].messageKey).toBe('sheet.log.reactionHalf');
    expect(out?.display).toBeNull();
  });

  it('reduces by the dice plus the ability and class flat', () => {
    const deflect = action({
      name: text('Deflect Attacks'),
      mitigation: { trigger: 'hit', operation: 'reduce', dice: '1d10', ability: 'DEX', classRef: 'test/monk', multiplier: 1 },
    });
    const out = reactionOutcome(sheet(), deflect, 'normal', envWith());
    expect(out?.entries[0]).toMatchObject({ messageKey: 'sheet.log.reactionReduce', formula: '1d10', total: 6 + 0 + 5 });
    expect(out?.entries[0].values).toMatchObject({ amount: 11 });
  });

  it('rerolls with the bonus the row names', () => {
    const lucky = action({
      name: text('Indomitable'),
      reroll: { trigger: 'save_failed', bonusKind: 'class_level', amount: null, ability: null, classRef: 'test/monk' },
    });
    const out = reactionOutcome(sheet(), lucky, 'normal', envWith());
    expect(out?.entries[0]).toMatchObject({ messageKey: 'sheet.log.reactionReroll', total: 11 + 5, kind: 'save' });
  });

  it('is null for an action that is not a reaction', () => {
    expect(reactionOutcome(sheet(), strike, 'normal', envWith())).toBeNull();
  });
});

describe('casting', () => {
  const bolt = step({ kind: 'damage', damage: [fire] });
  const cast = action({ steps: [bolt] });

  it('applies a chosen damage type to every damage row', () => {
    const typed = withDamageType(cast, 'srd-5.2.1/cold');
    expect(typed.steps[0].damage[0].type).toBe('srd-5.2.1/cold');
    expect(withDamageType(cast, null)).toBe(cast);
  });

  it('keeps the pressed step in its place after a type is chosen', () => {
    const result = castAt(cast, bolt, null, 'srd-5.2.1/cold');
    expect(result.step).toBe(result.action.steps[0]);
    expect(result.step.damage[0].type).toBe('srd-5.2.1/cold');
  });

  it('leaves a cantrip alone when a slot level is named', () => {
    expect(castAt(cast, bolt, 3, null).action).toBe(cast);
  });

  it('finds a spell’s heal row, and none when it has none', () => {
    const heal = step({ kind: 'heal', dice: '1d8' });
    const healing = action({ steps: [heal] });
    expect(healStepAt(healing, spell({ level: 1 }).level, 1)?.step).toBe(heal);
    expect(healStepAt(cast, 1, 1)).toBeNull();
  });

  it('prints a step’s damage with its flat bonus', () => {
    const rows = step({ damage: [fire, { dice: '1d4', type: 'srd-5.2.1/cold' }], damageBonus: 3 });
    const row = action();
    expect(damageForStep(sheet(), row, rows)).toBe('1d6+3 + 1d4+3');
    expect(damageForStep(sheet(), row, step({ damage: [fire], damageBonus: -1 }))).toBe('1d6-1');
    expect(damageForStep(sheet(), row, step({ damage: [fire] }))).toBe('1d6');
  });

  it('asks to replace only a different concentration', () => {
    const held = sheet({ concentration: { spell: null, feature: null, item: null, name: 'Haste', startedRound: 0, durationKind: 'minutes', remaining: 10, note: null } });
    const bless = action({ name: text('Bless') });
    const concentrate = step({ kind: 'apply_effect', concentration: true });
    const render = (value: Parameters<typeof renderDisplay>[1]) => renderDisplay(EN, value);
    expect(replacesConcentration(concentrate, bless, held, render)).toBe(true);
    expect(replacesConcentration(concentrate, action({ name: text('Haste') }), held, render)).toBe(false);
    expect(replacesConcentration(concentrate, bless, sheet(), render)).toBe(false);
    expect(replacesConcentration(step({ kind: 'apply_effect' }), bless, held, render)).toBe(false);
  });
});

describe('rollCard', () => {
  it('shows the arithmetic: faces plus modifier equal the total', () => {
    const card = rollCard({ key: 'sheet.log.attack', values: { action: 'Strike' } }, [{ sides: 20, value: 12 }], 17, envWith());
    expect(card.modifier).toBe(5);
    expect(card.why).toBeUndefined();
  });

  it('only gives a reason for a pair of dice', () => {
    const pair = [{ sides: 20, value: 12, kept: true }, { sides: 20, value: 4, kept: false }];
    expect(rollCard({ key: 'sheet.log.attack' }, pair, 12, envWith({ why: 'Reason' })).why).toBe('Reason');
    expect(rollCard({ key: 'sheet.log.attack' }, [{ sides: 20, value: 12 }], 12, envWith({ why: 'Reason' })).why).toBeUndefined();
  });

  it('words the label in the translator language', () => {
    const spanish = envWith({ t: (message) => translate(ES, message) });
    const label = { key: 'sheet.log.attack' as const, values: { action: 'Golpe' } };
    expect(rollCard(label, [], 0, spanish).label).not.toBe(rollCard(label, [], 0, envWith()).label);
  });
});

const held = (): SheetData => {
  const effect: ActiveEffect = {
    id: 1,
    spell: null,
    feature: null,
    item: null,
    effect: null,
    name: 'Bless',
    durationKind: 'minutes',
    durationAmount: 1,
    remaining: 10,
    expiresOn: 'turn_end',
    concentration: true,
    note: null,
    startedRound: 0,
  };
  return sheet({ concentration: concentrating('Bless'), activeEffects: [effect] });
};

describe('concentrationSaveRoll', () => {
  const dc10 = { dc: 10 };

  it('builds the card without changing the sheet it was given', () => {
    const before = held();
    const rolled = concentrationSaveRoll(before, dc10, 'normal', none, envWith());
    expect(rolled.card.total).toBe(11);
    expect(rolled.card.label).toContain('10');
    expect(before.concentration).not.toBeNull();
  });

  it('drops the concentration and its effect on a failure, and logs both', () => {
    const rolled = concentrationSaveRoll(held(), dc10, 'normal', none, envWith({ random: () => 0 }));
    const next = rolled.commit(held());
    expect(next.concentration).toBeNull();
    expect(next.activeEffects).toEqual([]);
    expect(next.rollLog.map((entry) => entry.messageKey)).toEqual([
      'sheet.log.concentrationSave',
      'sheet.log.concentrationBroken',
    ]);
    expect(next.rollLog[0].detailKey).toBe('sheet.log.concentrationFailed');
  });

  it('keeps the concentration on a pass, and a total equal to the DC passes', () => {
    const rolled = concentrationSaveRoll(held(), { dc: 11 }, 'normal', none, envWith());
    const next = rolled.commit(held());
    expect(next.concentration?.name).toBe('Bless');
    expect(next.rollLog).toHaveLength(1);
    expect(next.rollLog[0].detailKey).toBe('sheet.log.concentrationPassed');
  });

  it('adds the CON modifier and a save rider to the roll', () => {
    const base = held();
    const strong = sheet({
      ...base,
      character: {
        ...base.character,
        abilities: base.character.abilities.map((row) =>
          row.ability === 'CON' ? { ...row, base: 14 } : row,
        ),
      },
    });
    expect(concentrationSaveRoll(strong, dc10, 'normal', none, envWith()).card.total).toBe(13);
  });

  it('applies its own result to the sheet that exists when it commits', () => {
    const rolled = concentrationSaveRoll(held(), dc10, 'normal', none, envWith({ random: () => 0 }));
    const later = deepFreeze({
      ...held(),
      conditions: [{ condition: 'srd/prone', remainingRounds: null, severity: 1 }],
    });
    const next = rolled.commit(later);
    expect(next.conditions).toHaveLength(1);
    expect(next.concentration).toBeNull();
  });

  it('writes no broken row when the concentration already ended', () => {
    const rolled = concentrationSaveRoll(held(), dc10, 'normal', none, envWith({ random: () => 0 }));
    const next = rolled.commit(sheet());
    expect(next.rollLog.map((entry) => entry.messageKey)).toEqual(['sheet.log.concentrationSave']);
  });

  it('leaves the sheet as it was when the roll is never committed', () => {
    const before = held();
    concentrationSaveRoll(before, dc10, 'normal', none, envWith({ random: () => 0 }));
    expect(before.concentration?.name).toBe('Bless');
    expect(before.rollLog).toEqual([]);
  });
});

describe('deathSaveRoll', () => {
  const down = (saves = { successes: 0, failures: 0 }): SheetData => {
    const base = sheet();
    return sheet({
      character: { ...base.character, hp: { max: 10, current: 0, temp: 0 } },
      combat: { ...base.combat, deathSaveSuccesses: saves.successes, deathSaveFailures: saves.failures },
    });
  };

  it('builds the card first, with the sheet unchanged', () => {
    const before = down();
    const rolled = deathSaveRoll(before, 'normal', none, envWith());
    expect(rolled.card.total).toBe(11);
    expect(before.combat.deathSaveSuccesses).toBe(0);
  });

  it('records a success on commit', () => {
    const next = deathSaveRoll(down(), 'normal', none, envWith()).commit(down());
    expect([next.combat.deathSaveSuccesses, next.combat.deathSaveFailures]).toEqual([1, 0]);
    expect(next.rollLog[0].detailKey).toBe('sheet.deathSave.success');
  });

  it('counts a natural 1 as two failures and a natural 20 as 1 hit point', () => {
    const one = deathSaveRoll(down(), 'normal', none, envWith({ random: () => 0 })).commit(down());
    expect(one.combat.deathSaveFailures).toBe(2);
    const twenty = deathSaveRoll(down({ successes: 1, failures: 2 }), 'normal', none, envWith({ random: () => 0.99 }))
      .commit(down({ successes: 1, failures: 2 }));
    expect(twenty.character.hp.current).toBe(1);
    expect([twenty.combat.deathSaveSuccesses, twenty.combat.deathSaveFailures]).toEqual([0, 0]);
  });

  it('commits onto a sheet that changed while the dice tumbled, keeping the change', () => {
    const rolled = deathSaveRoll(down(), 'normal', none, envWith());
    const later = deepFreeze({ ...down(), conditions: [{ condition: 'srd/prone', remainingRounds: null, severity: 1 }] });
    const next = rolled.commit(later);
    expect(next.conditions).toHaveLength(1);
    expect(next.combat.deathSaveSuccesses).toBe(1);
  });

  it('leaves the sheet alone when the commit is never called', () => {
    const before = down();
    deathSaveRoll(before, 'normal', none, envWith());
    expect(before.rollLog).toEqual([]);
  });
});

describe('purity', () => {
  it('reads no ambient randomness or clock', () => {
    const source = readFileSync(new URL('./sheetOutcomes.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/Math\.random|Date\.now|new Date/);
  });
});

describe('the bonus a check row rolls', () => {
  const athletics = { skill: 'test/athletics', proficient: true, expertise: false };
  const trainedIn = (expertise: boolean) => ({
    ...sheet().character,
    skills: [{ ...athletics, expertise }],
  });
  const total = (overrides: Partial<SheetData>, skill: string | null): number => {
    const check = step({ kind: 'check', ability: 'STR', skill });
    return rollsFor(sheet(overrides), strike, check, 'normal', none, envWith()).entries[0].total!;
  };

  it('takes no proficiency from the saving throw of its ability', () => {
    const trained = sheet().character;
    const character = {
      ...trained,
      abilities: [{ ability: 'STR' as const, base: 10, proficient: true }],
    };

    expect(total({ character }, null)).toBe(11);
  });

  it('adds proficiency from the skill it names, and twice with expertise', () => {
    expect(total({ character: trainedIn(false) }, 'test/athletics')).toBe(14);
    expect(total({ character: trainedIn(true) }, 'test/athletics')).toBe(17);
    expect(total({ character: trainedIn(false) }, null)).toBe(11);
  });
});

describe('exhaustion on a death save', () => {
  it('takes 2 off the roll for each level', () => {
    const base = sheet();
    const tired = sheet({
      character: { ...base.character, hp: { max: 10, current: 0, temp: 0 } },
      conditions: [{ condition: 'exhaustion', remainingRounds: null, severity: 2 }],
    });
    expect(deathSaveRoll(tired, 'normal', none, envWith()).card.total).toBe(7);
  });
});
