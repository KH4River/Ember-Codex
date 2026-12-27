import { describe, expect, it } from 'vitest';

import { readMulticlass, readTraining } from './classTraining';
import type { Line } from './types';

const lines = (...texts: string[]): Line[] => texts.map((text) => ({ text, page: 4, indent: false, size: 10 }));
const TOOLS = [
  { key: 'thieves-tools', name: "Thieves' Tools", isArtisan: false },
  { key: 'smiths-tools', name: "Smith's Tools", isArtisan: true },
  { key: 'drum', name: 'Drum', isArtisan: false }, { key: 'lute', name: 'Lute', isArtisan: false },
];
const group = (...from: string[]) => ({ choose: 1, minScore: 13, from });

describe('readTraining', () => {
  const read = (...rows: string[]) => readTraining(lines(...rows), TOOLS);

  it.each([
    ['Strength', [group('STR')]],
    ['Strength or Dexterity', [group('STR', 'DEX')]],
    ['Dexterity and Wisdom', [group('DEX'), group('WIS')]],
  ])('reads what multiclassing asks for: %s', (written, prereqs) => {
    expect(read(`Primary Ability ${written}`, 'Hit Point Die D8 per level').values.multiclassPrereqs).toEqual(prereqs);
  });

  it('reads the weapons a mastery is limited to', () => {
    const { values } = read('Primary Ability Dexterity', 'Weapon Proficiencies Simple weapons and Mar-',
      'tial weapons that have the', 'Finesse or Light property');
    expect(values.masteryRequirements).toEqual([
      { category: 'martial_melee', properties: ['finesse', 'light'] },
      { category: 'martial_ranged', properties: ['finesse', 'light'] },
    ]);
  });

  it.each([
    ["Thieves' Tools", { tools: [{ tool: 'srd-5.2.1/thieves-tools' }] }],
    ['Choose 3 Musical Instruments (see chapter 6)', { toolChoice: { choose: 3, from: ['srd-5.2.1/drum', 'srd-5.2.1/lute'] } }],
    ["Choose one type of Artisan's Tools or Musical Instrument",
      { toolChoice: { choose: 1, from: ['srd-5.2.1/smiths-tools', 'srd-5.2.1/drum', 'srd-5.2.1/lute'] } }],
  ])('reads the tools: %s', (written, values) => {
    const read_ = read('Primary Ability Wisdom', `Tool Proficiencies ${written}`, 'Armor Training None');
    expect(read_.values).toMatchObject(values);
    expect(read_.notes).toEqual([]);
  });

  it('flags tools it does not know, and an ability it could not read', () => {
    expect(read('Primary Ability Luck', 'Tool Proficiencies Moth Net').notes).toEqual([
      { kind: 'unread-text', field: 'multiclassPrereqs' }, { kind: 'unread-text', field: 'tools' },
    ]);
  });
});

describe('readMulticlass', () => {
  const skillChoice = { choose: 3, from: ['srd-5.2.1/history', 'srd-5.2.1/arcana'] };
  const read = (...text: string[]) => readMulticlass(lines(...text), skillChoice, TOOLS);

  it('reads the traits a second class brings', () => {
    expect(read('Gain the following traits from the Core Tender', 'Traits table: Hit Point Die, proficiency with Mar-',
      "tial weapons, proficiency in one skill of your choice from the Tender's skill list, pro-",
      "ficiency with Thieves' Tools, and training with Light and Medium armor and Shields.",
      "Gain the Tender's level 1 features, which are listed with heavy type.")).toEqual({
      armourTypes: ['light', 'medium', 'shield'], weaponCategories: ['martial_melee', 'martial_ranged'],
      skillChoice: { ...skillChoice, choose: 1 }, tools: [{ tool: 'srd-5.2.1/thieves-tools' }],
    });
  });

  it('reads an instrument of choice', () => {
    expect(read('Gain the following traits: Hit Point Die, proficiency with one Musical In-', 'strument of your choice, and training with Light armor.'))
      .toEqual({ armourTypes: ['light'], toolChoice: { choose: 1, from: ['srd-5.2.1/drum', 'srd-5.2.1/lute'] } });
  });

  it('reads a class that brings its hit die alone', () => {
    expect(read('Gain the Hit Point Die from the Core Tender', 'Traits table.')).toEqual({});
  });

  it('says nothing where the text was lost', () => {
    expect(read()).toBeUndefined();
    expect(read('Gain the fo1lowing tra')).toBeUndefined();
  });
});
