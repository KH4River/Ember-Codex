import { describe, expect, it } from 'vitest';

import { EN } from '../i18n/en';
import { text, translate, type MessageRef } from '../i18n/messages';
import type {
  ActionCost,
  ActionStep,
  SheetData,
  SheetMetamagicContent,
  SheetResource,
  SheetSpellContent,
} from '../models/Sheet';
import { action, damagingConcentration, sheetWith, spell, step } from '../testing/sheet-fixture';
import {
  asksBeforeCast,
  asksFirst,
  castingLines,
  metamagicOptions,
  metamagicPools,
  spellExtras,
  castChoice,
  castLevelFor,
  choicePlay,
  defaultDamageType,
  noSlotAt,
  noSlots,
  spellCastFor,
  spellList,
  healAgain,
  spellDamage,
  spellHeal,
  spellHit,
  spellSeparate,
  spellSource,
  spellTags,
  spellUses,
  spendMetamagic,
  ritualPlay,
  spellCells,
} from './sheetSpells';

const english = (message: MessageRef): string => translate(EN, message);

type Pool = 'spellcasting' | 'pact';

const known = (name: string, level: number): SheetSpellContent =>
  spell({ ref: `test/${name}`, name, level });

const cast = (entry: SheetSpellContent, pool: Pool | null) =>
  action({
    ref: `spell:${entry.ref}:test/mage`,
    name: text(entry.name),
    source: 'spell',
    ownerKind: 'spell',
    owner: entry.ref,
    slotLevel: entry.level,
    slotPool: pool,
  });

const spark = known('spark', 0);
const bolt = known('bolt', 1);
const hex = known('hex', 1);

const caster = (overrides: Partial<SheetData> = {}): SheetData =>
  sheetWith({
    spells: [spark, bolt],
    actions: [cast(spark, null), cast(bolt, 'spellcasting')],
    spellSlotMax: [
      { pool: 'spellcasting', level: 1, max: 2 },
      { pool: 'spellcasting', level: 2, max: 1 },
    ],
    ...overrides,
  });

const spentSlots = (pool: Pool, slotLevel: number, spent: number) => ({
  pool,
  slotLevel,
  spent,
  shortRestGeneration: 0,
  longRestGeneration: 0,
});

describe('spellList', () => {
  it('gives cantrips no slots and no slot to spend', () => {
    const [cantrips] = spellList(caster(), english) ?? [];

    expect(cantrips.level).toBe(0);
    expect(cantrips.slots).toEqual([]);
    expect(cantrips.rows.map((row) => [row.cast?.needsSlot, row.cast?.castLevels])).toEqual([
      [false, []],
    ]);
  });

  it('offers every level with a slot left', () => {
    const sections = spellList(caster(), english) ?? [];

    expect(sections.map((section) => section.level)).toEqual([0, 1, 2]);
    expect(sections[1].slots).toEqual([{ pool: 'spellcasting', level: 1, max: 2, spent: 0 }]);
    expect(sections[1].rows[0].cast?.castLevels).toEqual([1, 2]);
  });

  it('offers no level once every slot is spent', () => {
    const sheet = caster({
      spellSlots: [spentSlots('spellcasting', 1, 2), spentSlots('spellcasting', 2, 1)],
    });

    const row = spellList(sheet, english)?.[1].rows[0];

    expect(row?.cast?.needsSlot).toBe(true);
    expect(row?.cast?.castLevels).toEqual([]);
  });

  it('lists the pact slots apart and above the levels', () => {
    const sheet = caster({
      spells: [bolt, hex],
      actions: [cast(bolt, 'spellcasting'), cast(hex, 'pact')],
      spellSlotMax: [
        { pool: 'spellcasting', level: 1, max: 2 },
        { pool: 'pact', level: 1, max: 1 },
      ],
    });

    const sections = spellList(sheet, english) ?? [];

    expect(
      sections.map((section) => [section.level, section.slots.map((slot) => slot.pool)])
    ).toEqual([
      [null, ['pact']],
      [1, ['spellcasting']],
    ]);
    expect(sections[0].rows).toEqual([]);
    expect(sections[1].rows.map((row) => row.spell.name)).toEqual(['bolt', 'hex']);
  });

  it('lists the spells at 0 hit points', () => {
    const sheet = caster();
    const down = {
      ...sheet,
      character: { ...sheet.character, hp: { max: 10, current: 0, temp: 0 } },
    };

    expect(spellList(down, english)).toHaveLength(3);
  });
});

describe('spellCastFor', () => {
  it('finds the spell behind an action', () => {
    const sheet = caster();

    expect(spellCastFor(sheet, sheet.actions[1])?.spell.name).toBe('bolt');
  });

  it('finds none for an action that is no spell', () => {
    expect(spellCastFor(caster(), action())).toBeNull();
  });
});

describe('castLevelFor', () => {
  it('takes the wanted level while it has a slot, else the lowest left', () => {
    expect(castLevelFor([1, 2], 2)).toBe(2);
    expect(castLevelFor([2, 3], 1)).toBe(2);
  });
});

describe('asksFirst', () => {
  it('asks for a slot or a damage type, and nothing of a plain cantrip', () => {
    const chaos = { ...spark, damageTypeChoices: ['fire', 'cold'] };
    const sheet = caster({ spells: [spark, bolt] });
    const chosen = caster({ spells: [chaos] });

    expect(asksFirst(spellCastFor(sheet, sheet.actions[0])!)).toBe(false);
    expect(asksFirst(spellCastFor(sheet, sheet.actions[1])!)).toBe(true);
    expect(asksFirst(spellCastFor(chosen, chosen.actions[0])!)).toBe(true);
  });
});

describe('defaultDamageType', () => {
  it('starts a damage type choice at its first type', () => {
    const orb = { ...bolt, damageTypeChoices: ['acid', 'fire'] };
    const sheet = caster({ spells: [spark, orb] });

    expect(defaultDamageType(sheet, cast(orb, 'spellcasting'))).toBe('acid');
    expect(defaultDamageType(sheet, cast(spark, null))).toBeNull();
  });
});

describe('castChoice', () => {
  it('opens a cast on a level that has a slot', () => {
    const sheet = caster({ spellSlots: [spentSlots('spellcasting', 1, 2)] });
    const found = spellCastFor(sheet, cast(bolt, 'spellcasting'))!;

    expect(castChoice(found, 1, null).level).toBe(2);
    expect([noSlots(found), noSlotAt(found, 1), noSlotAt(found, 2)]).toEqual([false, true, false]);
  });

  it('throws the chosen level and type', () => {
    const row = {
      ...cast(bolt, 'spellcasting'),
      costs: [
        {
          kind: 'spell_slot' as const,
          pool: 'spellcasting' as const,
          level: 1,
          amount: 1,
        } as ActionCost,
      ],
      steps: [step()],
    };
    const sheet = caster({ spells: [bolt], actions: [row] });

    const play = choicePlay({ cast: spellCastFor(sheet, row)!, level: 2, damageType: null });

    expect(play?.action.costs.map((cost) => cost.level)).toEqual([2]);
  });
});

const casting = (steps: ActionStep[], separateDamage?: ActionStep) => {
  const { spell: wall, cast: built } = damagingConcentration();
  const row = { ...built, steps, separateDamage };
  return { wall, row, sheet: sheetWith({ spells: [wall], actions: [row] }) };
};

const cold = (dice: string) => [{ dice, type: 'cold' as const }];

const pool = (ref: string, maxOverride: number): SheetResource =>
  ({ ref, name: ref, spent: 0, maxOverride } as SheetResource);

describe('spell row texts', () => {
  it('names the class a spell comes from, or that it was granted', () => {
    const sheet = sheetWith({ classes: [{ ref: 'test/mage', name: 'Mage' } as never] });
    const source = (overrides: Partial<SheetSpellContent>) =>
      spellSource(sheet, spell(overrides), english);

    expect(source({ classRef: 'test/mage' })).toBe('Mage');
    expect(source({ granted: true })).toBe(english({ key: 'sheet.group.granted' }));
    expect(source({ classRef: 'test/none' })).toBe(english({ key: 'sheet.noClass' }));
  });

  it('tags concentration and ritual, those that apply', () => {
    expect(spellTags(spell({ concentration: true, ritual: true }), english)).toEqual([
      english({ key: 'sheet.concentration' }),
      english({ key: 'sheet.ritual' }),
    ]);
    expect(spellTags(spell({ concentration: false, ritual: false }), english)).toEqual([]);
  });

  it('forces the attack of its row, else the bonus it carries, else nothing', () => {
    const { wall, sheet } = casting([step({ proficiency: 'spell' })]);
    const loose = spell({ ref: 'test/loose', attack: { bonus: 5 } as never, save: null });
    const plain = spell({ ref: 'test/plain', attack: null, save: null });

    expect(spellHit(sheet, [], wall, english)).toBe('+2');
    expect(spellHit(sheet, [], loose, english)).toBe('+5');
    expect(spellHit(sheet, [], plain, english)).toBeNull();
  });

  it('forces the DC of the class that casts it', () => {
    const hold = spell({
      ref: 'test/hold',
      classRef: 'test/mage',
      save: { ability: 'WIS' } as never,
    });
    const rows = [{ class: 'test/mage', saveDc: 14 }] as never;

    expect(spellHit(sheetWith(), rows, hold, english)).toContain('14');
    expect(spellHit(sheetWith(), [], hold, english)).toBeNull();
  });

  it('prints every damage step with the type picked', () => {
    const steps = [
      step({ kind: 'damage', damage: cold('5d6') }),
      step({ kind: 'damage', damage: cold('1d6') }),
    ];
    const { wall, sheet } = casting(steps);

    const found = spellDamage(sheet, wall, 1, 'fire', english);

    expect(found?.text).toBe(`5d6 + 1d6 (${english({ key: 'damage.fire' as never })})`);
    expect(found?.step.damage[0].type).toBe('fire');
    expect(spellDamage(sheet, wall, 1, null, english)?.text).toBe('5d6 + 1d6');
  });

  it('prints damage dealt apart from the cast', () => {
    const apart = step({ kind: 'damage', ability: null, damage: cold('5d6') });
    const { wall, sheet } = casting([], apart);

    expect(spellSeparate(sheet, [], wall, 1, null, english)?.text).toBe('5d6');
    expect(spellDamage(sheet, wall, 1, null, english)).toBeNull();
  });

  it('names the save of damage dealt apart from the cast', () => {
    const apart = step({ kind: 'damage', ability: 'CON', damage: cold('5d6') });
    const { wall, sheet } = casting([], apart);

    expect(spellSeparate(sheet, [], wall, 1, null, english)?.text).toMatch(/^5d6 · .*CON$/);
  });

  it('says what a spell heals, temporary or not', () => {
    const cure = casting([step({ kind: 'heal', dice: '2d8', damageBonus: 3 })]);
    const ward = casting([step({ kind: 'heal', dice: '2d4 + 4', temporary: true })]);

    expect(spellHeal(cure.sheet, cure.wall, 1, english)?.text).toBe('Heal: 2d8+3');
    expect(spellHeal(ward.sheet, ward.wall, 1, english)?.text).toBe('Temp HP: 2d4 + 4');
  });

  it('rolls healing again without a slot', () => {
    const { wall, sheet } = casting([step({ kind: 'heal', dice: '2d8' })]);
    const heal = spellHeal(sheet, wall, 1, english)!;

    expect(healAgain(heal).action.costs).toEqual([]);
    expect(healAgain(heal).step).toBe(heal.step);
  });

  it('counts the free casts a spell spends', () => {
    const { wall, row } = casting([step()]);
    const free = {
      ...row,
      costs: [{ kind: 'resource', resource: 'test/free', amount: 1 } as ActionCost],
    };
    const sheet = sheetWith({ spells: [wall], actions: [free], resources: [pool('test/free', 1)] });

    expect(spellUses(sheet, wall)).toBe('1/1');
    expect(spellUses(sheetWith(), wall)).toBeNull();
  });
});

describe('spendMetamagic', () => {
  const option = {
    ref: 'test/quick',
    name: 'Quickened',
    cost: 2,
    resource: 'test/sorcery',
  } as SheetMetamagicContent;
  const sheet = sheetWith({ resources: [pool('test/sorcery', 5)] });

  it('spends the points of a Metamagic option and logs it', () => {
    const next = spendMetamagic(sheet, option, english, () => 0);

    expect(next.resources[0].spent).toBe(2);
    expect(next.rollLog.at(-1)?.messageKey).toBe('sheet.log.metamagic');
  });

  it('logs an option with no pool and spends nothing', () => {
    const next = spendMetamagic(sheet, { ...option, resource: null }, english, () => 0);

    expect(next.resources[0].spent).toBe(0);
    expect(next.rollLog).toHaveLength(1);
  });
});

describe('asksBeforeCast', () => {
  it('also asks a plain cantrip cast by someone with Metamagic', () => {
    const sheet = caster();
    const plain = spellCastFor(sheet, sheet.actions[0])!;
    const known = { ...plain.action, metamagics: [{ ref: 'test/quick' } as SheetMetamagicContent] };

    expect(asksBeforeCast(plain)).toBe(false);
    expect(asksBeforeCast({ ...plain, action: known })).toBe(true);
  });
});

describe('spellExtras', () => {
  const roll = (text: string) => ({ cast: action(), step: step(), text });
  const cells = spellCells(caster(), [], bolt, 1, () => null, english);

  it('offers damage, pass-through damage and healing again, those the spell has', () => {
    const extras = spellExtras(
      { ...cells, damage: roll('1d6'), separate: roll('2d6'), heal: roll('Heal: 1d8') },
      english
    );

    expect(extras.map((extra) => extra.text)).toEqual(['1d6', 'Pass through: 2d6', 'Heal: 1d8']);
    expect(extras.map((extra) => 'again' in extra)).toEqual([false, false, true]);
  });

  it('offers none for a spell that only casts', () => {
    expect(spellExtras(cells, english)).toEqual([]);
  });
});

describe('castingLines', () => {
  it('words the ability, save DC and attack of each casting class', () => {
    const [line] = castingLines(
      [{ class: 'test/mage', className: 'Mage', ability: 'CHA', saveDc: 15, attackBonus: 7 }],
      english
    );

    expect(line).toEqual({
      key: 'test/mage',
      name: 'Mage',
      ability: 'CHA',
      saveDc: 'Save DC 15',
      attack: 'Attack +7',
    });
  });
});

describe('metamagic', () => {
  const option = (ref: string, cost: number, resource: string | null) =>
    ({ ref, name: ref, description: null, cost, resource }) as SheetMetamagicContent;
  const cheap = option('test/cheap', 1, 'test/sorcery');
  const dear = option('test/dear', 3, 'test/sorcery');
  const free = option('test/free', 3, null);
  const sheet = sheetWith({ resources: [{ ...pool('test/sorcery', 5), spent: 3 }] });
  const known = action({ metamagics: [cheap, dear, free] });

  it('says which options the points left can pay', () => {
    expect(metamagicOptions(sheet, known)).toEqual([
      { option: cheap, affordable: true },
      { option: dear, affordable: false },
      { option: free, affordable: true },
    ]);
    expect(metamagicOptions(sheet, action())).toEqual([]);
  });

  it('names each pool the options spend once, with what is left', () => {
    expect(metamagicPools(sheet, known)).toEqual(['test/sorcery 2/5']);
  });
});

describe('ritualPlay', () => {
  const rite = { ...bolt, ritual: true };
  const paid = (entry: SheetSpellContent): SheetData =>
    caster({
      spells: [entry],
      actions: [
        {
          ...cast(entry, 'spellcasting'),
          steps: [step({ kind: 'note' })],
          costs: [{ kind: 'spell_slot', level: 1, amount: 1 } as never],
        },
      ],
    });
  const ritualOf = (sheet: SheetData) => ritualPlay(spellCastFor(sheet, sheet.actions[0])!, rite.level);

  it('casts a ritual spell and spends nothing', () => {
    expect(ritualOf(paid(rite))?.action.costs).toEqual([]);
  });

  it('is not offered on a row that casts the spell with a higher slot', () => {
    const sheet = paid(rite);

    expect(ritualPlay(spellCastFor(sheet, sheet.actions[0])!, rite.level + 1)).toBeNull();
  });

  it('is not offered without the Ritual tag', () => {
    expect(ritualOf(paid(bolt))).toBeNull();
  });

  it('is not offered when casting costs nothing anyway', () => {
    expect(ritualOf(caster({ spells: [rite], actions: [cast(rite, 'spellcasting')] }))).toBeNull();
  });
});

describe('spellCells', () => {
  it('blocks a row whose level has no slot and says so', () => {
    const base = caster({ spellSlots: [spentSlots('spellcasting', 1, 2)] });
    const sheet = {
      ...base,
      character: { ...base.character, hp: { max: 8, current: 8, temp: 0 } },
    };

    const cells = spellCells(sheet, [], bolt, 1, () => null, english);

    expect(cells.blocked).toBe(true);
    expect(cells.tags).toContain('No slots');
  });
});

describe('spellCells without a slot to check', () => {
  it('leaves a spell nothing casts open to read but with nothing to roll', () => {
    const bolt = spell({ ref: 'test/bolt', name: 'Bolt', level: 1 });
    const base = sheetWith({ spells: [bolt] });
    const sheet = {
      ...base,
      character: { ...base.character, hp: { max: 8, current: 8, temp: 0 } },
    };

    const cells = spellCells(sheet, [], bolt, 1, () => null, english);

    expect(cells).toMatchObject({ hit: null, damage: null, ritual: null, blocked: false });
  });

  it('is blocked at 0 hit points', () => {
    const bolt = spell({ ref: 'test/bolt', name: 'Bolt', level: 1 });
    const base = sheetWith({ spells: [bolt] });
    const sheet = {
      ...base,
      character: { ...base.character, hp: { max: 8, current: 0, temp: 0 } },
    };

    expect(spellCells(sheet, [], bolt, 1, () => null, english).blocked).toBe(true);
  });
});
