import { readFileSync } from 'node:fs';

import { EN } from '../i18n/en';
import { ES } from '../i18n/es';
import { translate } from '../i18n/messages';
import type { SheetData } from '../models/Sheet';
import { concentrating, deepFreeze, sheetWith } from '../testing/sheet-fixture';
import { resolveDeathSave, rollD20, seededRandom, type D20Roll } from './combat';
import {
  adjustDeathSave,
  applyDamage,
  applyDeathSave,
  canAct,
  setTempHp,
  withHealing,
  withRegained,
  deathSaves,
  setDeathSaves,
  deathNote,
} from './sheetHp';

const NOW = Date.parse('2026-12-12T12:00:00Z');
const now = () => NOW;
const english = (message: Parameters<typeof translate>[1]) => translate(EN, message);

const at = (
  hp: { max: number; current: number; temp: number },
  saves: { successes: number; failures: number } = { successes: 0, failures: 0 },
): SheetData => {
  const base = sheetWith();
  return deepFreeze(
    sheetWith({
      character: { ...base.character, hp },
      combat: {
        ...base.combat,
        deathSaveSuccesses: saves.successes,
        deathSaveFailures: saves.failures,
      },
    }),
  );
};

const counts = (sheet: SheetData) => [
  sheet.combat.deathSaveSuccesses,
  sheet.combat.deathSaveFailures,
];

const rolled = (natural: number): D20Roll => ({
  dice: [natural],
  total: natural,
  natural,
  advantage: false,
  disadvantage: false,
});

describe('applyDamage', () => {
  it('spends temporary hit points before real ones', () => {
    const next = applyDamage(at({ max: 10, current: 8, temp: 3 }), 5, english, now);
    expect(next.character.hp).toEqual({ max: 10, current: 6, temp: 0 });
  });

  it('logs the damage with its key', () => {
    const next = applyDamage(at({ max: 10, current: 8, temp: 0 }), 2, english, now);
    expect(next.rollLog).toHaveLength(1);
    expect(next.rollLog[0].messageKey).toBe('sheet.log.damage');
    expect(next.rollLog[0].values).toEqual({ amount: 2 });
  });

  it('adds a death-save failure for damage that lands at 0', () => {
    const next = applyDamage(at({ max: 10, current: 0, temp: 0 }, { successes: 1, failures: 0 }), 2, english, now);
    expect(counts(next)).toEqual([1, 1]);
    expect(next.rollLog.map((entry) => entry.messageKey)).toEqual([
      'sheet.log.damage',
      'sheet.log.deathSaveFailure',
    ]);
  });

  it('starts the counts again when the damage takes the last hit point', () => {
    const next = applyDamage(at({ max: 10, current: 3, temp: 0 }, { successes: 2, failures: 2 }), 5, english, now);
    expect(next.character.hp.current).toBe(0);
    expect(counts(next)).toEqual([0, 0]);
  });

  it('keeps the death saves when temporary hit points take the whole hit at 0 HP', () => {
    const next = applyDamage(at({ max: 10, current: 0, temp: 5 }, { successes: 1, failures: 2 }), 3, english, now);
    expect(next.character.hp).toEqual({ max: 10, current: 0, temp: 2 });
    expect(counts(next)).toEqual([1, 2]);
  });

  it('writes a Spanish label and keeps the key and values', () => {
    const spanish = (message: Parameters<typeof translate>[1]) => translate(ES, message);
    const sheet = at({ max: 10, current: 8, temp: 0 });
    const next = applyDamage(sheet, 2, spanish, now);
    const base = applyDamage(sheet, 2, english, now);
    expect(next.rollLog[0].label).not.toBe(base.rollLog[0].label);
    expect(next.rollLog[0].messageKey).toBe('sheet.log.damage');
    expect(next.rollLog[0].values).toEqual({ amount: 2 });
  });
});

describe('concentration at 0 hit points', () => {
  const holding = (current: number) => {
    const base = at({ max: 10, current, temp: 0 });
    return deepFreeze({
      ...base,
      concentration: concentrating('Bless'),
      activeEffects: [
        {
          id: 1,
          spell: null,
          feature: null,
          item: null,
          effect: null,
          name: 'Bless',
          durationKind: 'minutes' as const,
          durationAmount: 1,
          remaining: 10,
          expiresOn: 'turn_end' as const,
          concentration: true,
          note: null,
          startedRound: 0,
        },
      ],
    });
  };

  it('ends concentration and its effect at 0 hit points', () => {
    const next = applyDamage(holding(4), 9, english, now);
    expect(next.concentration).toBeNull();
    expect(next.activeEffects).toEqual([]);
    expect(next.rollLog.map((entry) => entry.messageKey)).toContain('sheet.log.endedConcentration');
  });

  it('keeps concentration while hit points remain', () => {
    const next = applyDamage(holding(8), 3, english, now);
    expect(next.concentration?.name).toBe('Bless');
    expect(next.activeEffects).toHaveLength(1);
  });
});

describe('canAct', () => {
  it('canAct is false at 0, stable or not, and true at 1', () => {
    expect(canAct(at({ max: 10, current: 0, temp: 0 }))).toBe(false);
    expect(canAct(at({ max: 10, current: 0, temp: 0 }, { successes: 3, failures: 0 }))).toBe(false);
    expect(canAct(at({ max: 10, current: 1, temp: 0 }))).toBe(true);
  });

  it('is false for a character with three failures and hit points left', () => {
    expect(canAct(at({ max: 10, current: 5, temp: 0 }, { successes: 0, failures: 3 }))).toBe(false);
  });
});

describe('healing', () => {
  it('stops at the maximum', () => {
    expect(withHealing(at({ max: 10, current: 8, temp: 0 }), 5).character.hp.current).toBe(10);
  });

  it('starts the death saves again when it brings a character up from 0', () => {
    const up = withHealing(at({ max: 10, current: 0, temp: 0 }, { successes: 2, failures: 1 }), 4);
    expect(up.character.hp.current).toBe(4);
    expect(counts(up)).toEqual([0, 0]);
  });

  it('leaves the counts alone when nothing was regained', () => {
    const same = withHealing(at({ max: 10, current: 0, temp: 0 }, { successes: 2, failures: 1 }), 0);
    expect(counts(same)).toEqual([2, 1]);
  });

  it('keeps the larger temporary pool', () => {
    const sheet = at({ max: 10, current: 5, temp: 4 });
    expect(withRegained(sheet, true, 2).character.hp.temp).toBe(4);
    expect(withRegained(sheet, true, 7).character.hp.temp).toBe(7);
    expect(withRegained(sheet, false, 3).character.hp.current).toBe(8);
  });

  it('sets the temporary pool', () => {
    expect(setTempHp(at({ max: 10, current: 5, temp: 4 }), 9).character.hp.temp).toBe(9);
  });
});

describe('adjustDeathSave', () => {
  it('records a success or a failure through the shared rule', () => {
    const sheet = at({ max: 10, current: 0, temp: 0 });
    expect(counts(adjustDeathSave(sheet, 'success', 1))).toEqual([1, 0]);
    expect(counts(adjustDeathSave(sheet, 'failure', 1))).toEqual([0, 1]);
  });

  it('lowers a count by hand and stops between 0 and 3', () => {
    const sheet = at({ max: 10, current: 0, temp: 0 }, { successes: 1, failures: 0 });
    expect(counts(adjustDeathSave(sheet, 'success', -1))).toEqual([0, 0]);
    expect(counts(adjustDeathSave(sheet, 'failure', -1))).toEqual([1, 0]);
  });
});

describe('applyDeathSave', () => {
  const sheet = at({ max: 10, current: 0, temp: 0 }, { successes: 1, failures: 1 });

  it('writes the counts and a log row with the roll', () => {
    const roll = rolled(4);
    const outcome = resolveDeathSave({ successes: 1, failures: 1 }, roll);
    const next = applyDeathSave(sheet, outcome, roll, english, now);
    expect(counts(next)).toEqual([1, 2]);
    expect(next.rollLog[0].total).toBe(4);
    expect(next.rollLog[0].detailKey).toBe('sheet.deathSave.failure');
  });

  it('brings a natural 20 back at 1 hit point', () => {
    const roll = rolled(20);
    const outcome = resolveDeathSave({ successes: 1, failures: 1 }, roll);
    const next = applyDeathSave(sheet, outcome, roll, english, now);
    expect(next.character.hp.current).toBe(1);
    expect(counts(next)).toEqual([0, 0]);
  });

  it('leaves hit points alone on any other result', () => {
    const roll = rolled(12);
    const outcome = resolveDeathSave({ successes: 1, failures: 1 }, roll);
    expect(applyDeathSave(sheet, outcome, roll, english, now).character.hp.current).toBe(0);
  });

  it('is deterministic under a seeded source', () => {
    const roll = rollD20(0, 'normal', seededRandom('death'));
    const outcome = resolveDeathSave({ successes: 0, failures: 0 }, roll);
    const again = rollD20(0, 'normal', seededRandom('death'));
    expect(applyDeathSave(sheet, outcome, roll, english, now)).toEqual(
      applyDeathSave(sheet, resolveDeathSave({ successes: 0, failures: 0 }, again), again, english, now),
    );
  });
});

describe('purity', () => {
  it('reads no ambient randomness or clock', () => {
    for (const file of ['./sheetHp.ts', './sheetLog.ts']) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      expect(source).not.toMatch(/Math\.random|Date\.now/);
    }
  });
});

const marked = (successes: number, failures: number) => {
  const base = sheetWith();
  return deepFreeze(
    sheetWith({
      combat: { ...base.combat, deathSaveSuccesses: successes, deathSaveFailures: failures },
    })
  );
};

describe('deathSaves', () => {
  it('reads the death saves and how they stand', () => {
    expect(deathSaves(marked(1, 3))).toEqual({ successes: 1, failures: 3, outcome: 'dead' });
  });
});

describe('setDeathSaves', () => {
  it('sets the count to the pip tapped', () => {
    expect(counts(setDeathSaves(marked(0, 0), 'success', 2))).toEqual([2, 0]);
    expect(counts(setDeathSaves(marked(0, 3), 'failure', 1))).toEqual([0, 1]);
  });

  it('empties the last filled pip when it is tapped again', () => {
    expect(counts(setDeathSaves(marked(1, 0), 'success', 1))).toEqual([0, 0]);
    expect(counts(setDeathSaves(marked(0, 2), 'failure', 2))).toEqual([0, 1]);
  });
});

describe('deathNote', () => {
  it('explains each outcome', () => {
    expect(deathNote('rolling')).toBe('sheet.deathNote');
    expect(deathNote('stable')).toBe('sheet.deathStableNote');
    expect(deathNote('dead')).toBe('sheet.deathDeadNote');
  });
});

describe('damage at 0 hit points', () => {
  const down = (saves = { successes: 0, failures: 0 }) =>
    at({ max: 10, current: 0, temp: 0 }, saves);

  it('is one failed death save, and two from a critical hit', () => {
    expect(counts(applyDamage(down(), 3, english, now))).toEqual([0, 1]);
    expect(counts(applyDamage(down(), 3, english, now, true))).toEqual([0, 2]);
  });

  it('kills when it equals or exceeds the hit point maximum', () => {
    expect(counts(applyDamage(down(), 9, english, now))).toEqual([0, 1]);
    expect(counts(applyDamage(down(), 10, english, now))).toEqual([0, 3]);
  });

  it('wakes a stable character into death saves and drops its successes', () => {
    expect(counts(applyDamage(down({ successes: 3, failures: 0 }), 2, english, now))).toEqual([0, 1]);
  });
});

describe('massive damage', () => {
  it('kills when the damage left after reaching 0 equals the maximum', () => {
    const next = applyDamage(at({ max: 12, current: 6, temp: 0 }), 18, english, now);
    expect(next.character.hp.current).toBe(0);
    expect(counts(next)).toEqual([0, 3]);
    expect(next.rollLog.map((entry) => entry.messageKey)).toContain('sheet.log.massiveDamage');
  });

  it('only drops the character to 0 when the remainder is below the maximum', () => {
    const next = applyDamage(at({ max: 12, current: 6, temp: 0 }), 17, english, now);
    expect(counts(next)).toEqual([0, 0]);
  });

  it('counts only the damage that got past temporary hit points', () => {
    const next = applyDamage(at({ max: 12, current: 6, temp: 6 }), 18, english, now);
    expect(counts(next)).toEqual([0, 0]);
  });
});
