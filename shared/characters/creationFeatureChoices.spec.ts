import { describe, expect, it } from 'vitest';

import { EN } from '../i18n/en';
import { ES } from '../i18n/es';
import { translate, type MessageRef } from '../i18n/messages';
import type { FeatureChoiceDetail, FeatureDetail } from '../models/Character';
import {
  featureChoiceGroups,
  openPickCount,
  toggleFeatureChoice,
  type ChoiceInputs,
} from './creationFeatureChoices';

const t = (message: MessageRef): string => translate(EN, message);

function choice(patch: Partial<FeatureChoiceDetail>): FeatureChoiceDetail {
  return { key: 'k', kind: 'skill', choose: 1, counts: [], options: [], ...patch };
}

function inputsFor(detail: FeatureChoiceDetail, patch: Partial<ChoiceInputs> = {}): ChoiceInputs {
  return {
    features: [{ ref: 'pack/f', name: 'F', choices: [detail] } as FeatureDetail],
    level: 1,
    proficiencyBonus: 2,
    choices: [],
    proficientSkills: [],
    heldTools: [],
    heldLanguages: [],
    spells: [],
    bookSpells: [],
    allSpells: [],
    maxSpellLevel: 9,
    skills: [],
    tools: [],
    languages: [],
    originFeats: [],
    excludedFeats: [],
    heldFeats: [],
    invocations: [],
    invocationChoices: [],
    knownCantrips: [],
    preparedSpells: [],
    ...patch,
  };
}

const groupOf = (inputs: ChoiceInputs) => featureChoiceGroups(inputs, t)[0].groups[0];

describe('creationFeatureChoices', () => {
  it('shows what the character already holds as taken, so a pick cannot drop it', () => {
    const options = [
      { kind: 'language', ref: 'pack/elvish', name: 'Elvish', text: null, description: null },
      { kind: 'language', ref: 'pack/dwarvish', name: 'Dwarvish', text: null, description: null },
    ];
    const inputs = inputsFor(choice({ kind: 'language', options }), {
      heldLanguages: [{ language: 'pack/elvish' }],
    });

    expect(groupOf(inputs).rows.map((row) => [row.checked, row.disabled])).toEqual([
      [true, true],
      [false, false],
    ]);
    expect(toggleFeatureChoice(inputs, 'pack/f', 'k', 'language', 'pack/elvish', true)).toBeNull();
  });

  it('does not offer Expertise in a skill that already has it', () => {
    const inputs = inputsFor(choice({ kind: 'skill_expertise', options: [] }), {
      skills: [
        { ref: 'pack/stealth', name: 'Stealth' },
        { ref: 'pack/arcana', name: 'Arcana' },
      ],
      proficientSkills: [
        { skill: 'pack/stealth', proficient: true, expertise: true },
        { skill: 'pack/arcana', proficient: true, expertise: false },
      ],
    });

    expect(groupOf(inputs).rows.map((row) => [row.ref, row.checked, row.disabled])).toEqual([
      ['pack/stealth', true, true],
      ['pack/arcana', false, false],
    ]);
    expect(
      toggleFeatureChoice(inputs, 'pack/f', 'k', 'skill', 'pack/stealth', true),
    ).toBeNull();
  });

  it('names the listed skills by the catalogue of the language in use', () => {
    const listed = inputsFor(
      choice({
        options: [
          { kind: 'skill', ref: 'srd-5.2.1/stealth', name: 'Stealth', description: null, text: null },
        ],
      }),
    );
    const spanish = featureChoiceGroups(listed, (message) => translate(ES, message))[0].groups[0];

    expect(spanish.rows.map((row) => row.name)).toEqual(['Sigilo']);
  });

  it('names expertise skills', () => {
    const inputs = inputsFor(choice({ kind: 'skill_expertise' }), {
      proficientSkills: [
        { skill: 'pack/stealth', proficient: true, expertise: false },
        { skill: 'pack/other', proficient: false, expertise: false },
      ],
      skills: [{ ref: 'pack/stealth', name: 'Stealth' }],
    });

    expect(groupOf(inputs).rows.map((row) => row.name)).toEqual(['Stealth']);
  });

  it.each(['skill_expertise', 'damage_type'])('ticks and unticks a listed %s option', (kind) => {
    const listed = inputsFor(
      choice({
        kind,
        options: [
          { kind, ref: 'pack/x', name: 'X', description: null, text: null },
          { kind, ref: 'pack/y', name: 'Y', description: null, text: null },
        ],
      })
    );
    const added = toggleFeatureChoice(listed, 'pack/f', 'k', kind, 'pack/x', true)!;
    const after = { ...listed, choices: added };

    expect(groupOf(after).rows.map((row) => [row.checked, row.disabled])).toEqual([
      [true, false],
      [false, true],
    ]);
    expect(groupOf(after).picked).toHaveLength(1);
    expect(toggleFeatureChoice(after, 'pack/f', 'k', kind, 'pack/x', false)).toEqual([]);
  });

  it('shows a pick whose content is gone by its ref', () => {
    const inputs = inputsFor(choice({ kind: 'language' }), {
      choices: [
        { feature: 'pack/f', choiceKey: 'k', pickNo: 1, payload: { language: 'pack/removed' } },
      ],
    });

    expect(groupOf(inputs).picked).toEqual([{ pickNo: 1, name: 'pack/removed' }]);
  });

  it('shows a feat granted elsewhere but will not add it', () => {
    const inputs = inputsFor(choice({ kind: 'origin_feat' }), {
      originFeats: [{ ref: 'pack/alert', name: 'Alert' }],
      excludedFeats: ['pack/alert'],
    });

    expect(groupOf(inputs).rows[0]).toMatchObject({
      disabled: true,
      note: t({ key: 'creation.featureChoices.alreadyChosen' }),
    });
    expect(
      toggleFeatureChoice(inputs, 'pack/f', 'k', 'origin_feat', 'pack/alert', true)
    ).toBeNull();
  });

  it('counts by level and gives the next pick the lowest free number', () => {
    const inputs = inputsFor(
      choice({ kind: 'ability', counts: [{ level: 4, count: 2 }], abilityBonus: 2 }),
      {
        level: 4,
        choices: [{ feature: 'pack/f', choiceKey: 'k', pickNo: 3, payload: { ability: 'STR' } }],
      }
    );

    expect(groupOf(inputs).expected).toBe(2);
    expect(toggleFeatureChoice(inputs, 'pack/f', 'k', 'ability', 'DEX', true)?.[1]).toEqual({
      feature: 'pack/f',
      choiceKey: 'k',
      pickNo: 1,
      payload: { ability: 'DEX' },
      bonus: 2,
    });
  });

  it('offers only the cantrips on the list of the class a choice names', () => {
    const allSpells = [
      { ref: 'srd/chill-touch', name: 'Chill Touch', level: 0, classes: ['srd/warlock', 'srd/wizard'] },
      { ref: 'pack/mind-sliver', name: 'Mind Sliver', level: 0, classes: ['srd/warlock'] },
      { ref: 'srd/light', name: 'Light', level: 0, classes: ['srd/wizard'] },
      { ref: 'srd/hex', name: 'Hex', level: 1, classes: ['srd/warlock'] },
    ] as unknown as ChoiceInputs['allSpells'];
    const detail = choice({ kind: 'spell', choose: 2, spellClass: 'srd/warlock', minSpellLevel: 0, maxSpellLevel: 0 });

    expect(groupOf(inputsFor(detail, { allSpells })).rows.map((row) => row.ref)).toEqual([
      'srd/chill-touch',
      'pack/mind-sliver',
    ]);
  });

  it('keeps a book to leveled spells and says when a pool is empty', () => {
    const spells = [
      { ref: 'pack/cantrip', name: 'C', level: 0, description: null },
      { ref: 'pack/first', name: 'F', level: 1, description: null },
    ] as unknown as ChoiceInputs['spells'];

    expect(
      groupOf(inputsFor(choice({ kind: 'spellbook' }), { spells })).rows.map((row) => row.ref)
    ).toEqual(['pack/first']);
    expect(groupOf(inputsFor(choice({ kind: 'spell' }))).emptyMessage).toBe(
      t({ key: 'creation.featureChoices.noSpells' })
    );
    expect(groupOf(inputsFor(choice({ kind: 'mystery' }))).emptyMessage).toBe(
      t({ key: 'creation.featureChoices.openPool' })
    );
    expect(groupOf(inputsFor(choice({ kind: 'tool' }))).emptyMessage).toBeNull();
  });

  it('counts the picks still to make', () => {
    const inputs = inputsFor(choice({ choose: 2 }));
    const picked = {
      ...inputs,
      choices: [{ feature: 'pack/f', choiceKey: 'k', pickNo: 1, payload: { skill: 'a' } }],
    };

    expect(openPickCount(inputs, t)).toBe(2);
    expect(openPickCount(picked, t)).toBe(1);
  });

  it('names a picked Metamagic instead of printing its ref', () => {
    const detail = choice({
      kind: 'metamagic',
      options: [
        { kind: 'metamagic', ref: 'pack/quickened', name: 'Quickened', description: null, text: null },
      ],
    });
    const picked = inputsFor(detail, {
      choices: [
        { feature: 'pack/f', choiceKey: 'k', pickNo: 1, payload: { valueText: 'pack/quickened' } },
      ],
    });

    expect(groupOf(picked).picked).toEqual([{ pickNo: 1, name: 'Quickened' }]);
  });
});
