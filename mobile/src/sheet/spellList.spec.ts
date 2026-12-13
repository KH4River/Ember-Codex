import { describe, expect, it } from 'vitest';

import { EN } from '../../../shared/i18n/en';
import { text, translate, type MessageRef } from '../../../shared/i18n/messages';
import type { SheetData, SheetSpellContent } from '../../../shared/models/Sheet';
import { action, sheetWith, spell, step } from '../../../shared/testing/sheet-fixture';
import { asksFirst, attackDamage, castLevelFor, spellCastFor, spellList } from './spellList';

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

  it('has nothing to offer at 0 hit points', () => {
    const sheet = caster();
    const down = {
      ...sheet,
      character: { ...sheet.character, hp: { max: 10, current: 0, temp: 0 } },
    };

    expect(spellList(down, english)).toBeNull();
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

describe('attackDamage', () => {
  const ray = known('ray', 1);
  const aimed = {
    ...cast(ray, 'spellcasting'),
    steps: [step({ damage: [{ dice: '4d6', type: 'radiant' }] })],
    scaling: [
      { level: 2, damage: [{ dice: '5d6', type: 'radiant' as const }], heal: null, note: null },
    ],
  };

  it('rolls the dice of the level the row is listed at', () => {
    const sheet = caster({ spells: [ray], actions: [aimed] });

    const play = attackDamage(spellCastFor(sheet, aimed)!, 2);

    expect(play?.step.damage[0].dice).toBe('5d6');
  });

  it('leaves a spell without an attack to its cast', () => {
    const sheet = caster();

    expect(attackDamage(spellCastFor(sheet, sheet.actions[1])!, 1)).toBeNull();
  });
});
