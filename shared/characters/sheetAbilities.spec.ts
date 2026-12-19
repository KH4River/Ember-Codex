import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { SheetData } from '../models/Sheet';
import { sheetWith } from '../testing/sheet-fixture';
import { deriveSheet } from './derive';
import { abilityLayout } from './sheetAbilities';

const t = (message: MessageRef): string => translate(EN, message);

/** A fighter-like sheet: strength and constitution saves, Athletics proficient,
 *  Stealth with expertise, and no skill on constitution. */
function layoutSheet(): SheetData {
  const base = sheetWith();
  return sheetWith({
    skills: [
      { ref: 'test/athletics', name: 'Athletics', ability: 'STR' },
      { ref: 'test/stealth', name: 'Stealth', ability: 'DEX' },
      { ref: 'test/acrobatics', name: 'Acrobatics', ability: 'DEX' },
      { ref: 'test/arcana', name: 'Arcana', ability: 'INT' },
    ],
    character: {
      ...base.character,
      abilities: base.character.abilities.map((entry) => ({
        ...entry,
        proficient: entry.ability === 'STR' || entry.ability === 'CON',
      })),
      skills: [
        { skill: 'test/athletics', proficient: true, expertise: false },
        { skill: 'test/stealth', proficient: true, expertise: true },
      ],
    },
  });
}

function layoutOf(sheet: SheetData) {
  return abilityLayout(sheet, deriveSheet(sheet), t);
}

describe('abilityLayout', () => {
  it('orders the bubbles strength, dexterity, constitution, intelligence, wisdom, charisma', () => {
    expect(layoutOf(layoutSheet()).bubbles.map((bubble) => bubble.ability)).toEqual([
      'STR',
      'DEX',
      'CON',
      'INT',
      'WIS',
      'CHA',
    ]);
  });

  it('splits the saves into physical on the left and mental on the right', () => {
    const { saves } = layoutOf(layoutSheet());
    expect(saves.left.map((cell) => cell.ability)).toEqual(['STR', 'DEX', 'CON']);
    expect(saves.right.map((cell) => cell.ability)).toEqual(['INT', 'WIS', 'CHA']);
  });

  it('marks a proficient save and leaves the rest none', () => {
    const { saves } = layoutOf(layoutSheet());
    const dots = [...saves.left, ...saves.right].map((cell) => [cell.ability, cell.dot]);
    expect(dots).toEqual([
      ['STR', 'proficient'],
      ['DEX', 'none'],
      ['CON', 'proficient'],
      ['INT', 'none'],
      ['WIS', 'none'],
      ['CHA', 'none'],
    ]);
  });

  it('carries the bubble modifier and the save bonus from the derived sheet', () => {
    const sheet = layoutSheet();
    const derived = deriveSheet(sheet);
    const layout = abilityLayout(sheet, derived, t);
    const strength = derived.saves.find((save) => save.ability === 'STR');
    expect(layout.saves.left[0].bonus).toBe(strength?.modifier);
    expect(layout.bubbles[0].name).toBe('Strength');
  });

  it('marks a proficient skill proficient and an expert skill expertise', () => {
    const { skillGroups } = layoutOf(layoutSheet());
    const skills = skillGroups.flatMap((group) => group.skills);
    const dot = (ref: string) => skills.find((skill) => skill.ref === ref)?.dot;
    expect(dot('test/athletics')).toBe('proficient');
    expect(dot('test/stealth')).toBe('expertise');
    expect(dot('test/acrobatics')).toBe('none');
  });

  it('leaves out an ability with no skills but keeps its bubble and save', () => {
    const layout = layoutOf(layoutSheet());
    expect(layout.skillGroups.map((group) => group.ability)).toEqual(['STR', 'DEX', 'INT']);
    expect(layout.bubbles.map((bubble) => bubble.ability)).toContain('CON');
    expect(layout.saves.left.map((cell) => cell.ability)).toContain('CON');
  });
});
