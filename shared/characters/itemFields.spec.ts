import { describe, expect, it } from 'vitest';

import { EN } from '../i18n/en';
import { translate } from '../i18n/messages';
import type { CustomItemInput, ItemFormOptions } from '../models/CustomItem';
import type { Translate } from '../packs/diagnostics';
import * as edits from './itemDraft';
import { itemFields, type ItemField, type ItemSection } from './itemFields';

const english: Translate = (message) => translate(EN, message);

const options: ItemFormOptions = {
  abilities: ['STR', 'DEX', 'WIS'],
  categories: ['simple_melee', 'martial_melee'],
  damageTypes: ['fire', 'slashing'],
  masteries: ['sap'],
  properties: ['versatile', 'finesse'],
  rollScopes: ['attack_roll', 'save'],
  conditions: [{ ref: 'test-fright', name: 'Frightened' }],
  languages: [{ ref: 'test-tongue', name: 'Test Tongue' }],
  classes: [{ ref: 'test/mage', name: 'Mage' }],
  ammunition: [],
};

function apply(...changes: edits.ItemEdit[]): CustomItemInput {
  return changes.reduce((draft, change) => change(draft), edits.emptyItem());
}

function fieldsOf(draft: CustomItemInput, full = false, extra = options) {
  return itemFields(draft, full, extra, english);
}

const labels = (fields: ItemField[]) => fields.map((field) => field.label);
const ids = (sections: ItemSection[]) => sections.map((section) => section.id);

function typed(draft: CustomItemInput, fields: ItemField[], label: string, raw: string) {
  const found = fields.find((field) => field.label === label);
  if (found === undefined) throw new Error(`no field ${label}`);
  if (found.kind === 'toggle' || found.kind === 'many') throw new Error(`${label} is not typed`);
  return found.change(raw)(draft);
}

describe('the item fields', () => {
  it('lists the simple half, and a block only once it is switched on', () => {
    const fields = fieldsOf(apply());

    expect(labels(fields.basics)).toEqual(['Name', 'Description', 'Weight (lb)', 'Cost (cp)']);
    expect(labels(fields.flags)).toEqual(['Requires attunement', 'Magic item', 'Is ammunition']);
    expect(fields.weapon.toggle.value).toBe(false);
    expect(fields.weapon.fields).toEqual([]);
    expect(fields.armour.fields).toEqual([]);
    expect(fields.effects).toEqual([]);

    const armed = fieldsOf(apply(edits.toggleWeapon(true)));
    expect(labels(armed.weapon.fields)).toContain('Damage dice');
    expect(labels(armed.weapon.fields)).not.toContain('Uses ammunition');
    const ammunition = [{ ref: 'test/arrow', name: 'Arrow' }];
    const stocked = fieldsOf(apply(edits.toggleWeapon(true)), false, { ...options, ammunition });
    expect(labels(stocked.weapon.fields)).toContain('Uses ammunition');
  });

  it('reads typed text into the draft', () => {
    const draft = apply();
    const { basics } = fieldsOf(draft);

    expect(typed(draft, basics, 'Weight (lb)', '0,5').weight).toBe(0.5);
    expect(typed(draft, basics, 'Cost (cp)', '').costCp).toBe(0);
    expect(typed(draft, basics, 'Name', 'Rope').name).toBe('Rope');
  });

  it('leaves a choice of none out of the draft', () => {
    const draft = apply(edits.toggleWeapon(true));
    const { weapon } = fieldsOf(draft);
    const mastery = weapon.fields.find((field) => field.label === 'Mastery');

    expect(mastery?.kind === 'choice' && mastery.options[0]).toEqual({ value: '', label: 'None' });
    expect(typed(draft, weapon.fields, 'Mastery', 'sap').weapon?.masteryProperty).toBe('sap');
    expect(typed(draft, weapon.fields, 'Mastery', '').weapon?.masteryProperty).toBeUndefined();
  });

  it('keeps the deeper parts of an effect behind the full switch', () => {
    const draft = apply(edits.addEffect());

    expect(ids(fieldsOf(draft).effects[0].sections)).toEqual([
      'abilityModifiers',
      'rollModifiers',
      'recharge',
    ]);
    expect(ids(fieldsOf(draft, true).effects[0].sections)).toEqual([
      'abilityModifiers',
      'rollModifiers',
      'recharge',
      'speeds',
      'senses',
      'grants',
      'conditionModifiers',
      'damageModifiers',
      'actionOverrides',
      'armourClass',
    ]);
  });

  it('titles and sums up an effect and counts what each part holds', () => {
    const draft = apply(
      edits.addEffect(),
      edits.addEffectRow(0, 'rollModifiers'),
      edits.addEffectRow(0, 'senses'),
      edits.toggleArmourClass(0, true)
    );

    const [effect] = fieldsOf(draft, true).effects;

    expect(effect.title).toBe('Unnamed');
    expect(effect.summary).toBe('Roll modifiers: 1 · Senses: 1 · Armour class: 1');
    expect(effect.sections.find((section) => section.id === 'senses')?.count).toBe(1);
    expect(effect.sections.find((section) => section.id === 'recharge')?.count).toBe(0);
  });

  it('shows the fields a roll modifier row can use', () => {
    const draft = apply(edits.addEffect(), edits.addEffectRow(0, 'rollModifiers'));
    const rows = (full: boolean, from = draft) => fieldsOf(from, full).effects[0].sections[1].rows;

    expect(labels(rows(false)[0].fields)).toEqual(['Scope', 'Kind', 'Amount', 'Limit']);
    expect(labels(rows(true)[0].fields)).toContain('When');
    expect(rows(true)[0].adds.map((add) => add.label)).toEqual(['+ Level row']);

    const dice = edits.setRollKind(0, 0, 'dice')(draft);
    expect(labels(rows(false, dice)[0].fields)).toContain('Dice');
    const scaled = edits.setRollKind(0, 0, 'ability')(draft);
    expect(labels(rows(true, scaled)[0].fields)).toContain('Scales with');
    const checked = edits.setRollCondition(0, 0, 'ability_at_least')(draft);
    expect(labels(rows(true, checked)[0].fields)).toContain('Check score');
  });

  it('changes one end of a fraction and keeps the other', () => {
    const draft = apply(edits.addEffect(), edits.addEffectRow(0, 'rollModifiers'));
    const row = fieldsOf(draft, true).effects[0].sections[1].rows[0];

    const halved = typed(draft, row.fields, 'Fraction (bottom)', '2');

    expect(halved.effects?.[0].rollModifiers?.[0].multiplier).toEqual({
      numerator: 1,
      denominator: 2,
    });
  });

  it('offers level rows on a walking speed only', () => {
    const draft = apply(edits.addEffect(), edits.addEffectRow(0, 'speeds'));
    const speed = (from: CustomItemInput) => fieldsOf(from, true).effects[0].sections[3].rows[0];

    expect(speed(draft).adds).toEqual([]);
    const walking = edits.patchEffectRow(0, 'speeds', 0, { kind: 'walk' })(draft);
    expect(speed(walking).adds.map((add) => add.label)).toEqual(['+ Level row']);
  });

  it('groups an action and offers the common steps first', () => {
    const draft = apply(edits.addAction(), edits.addStep(0, 'attack'), edits.addCost(0));
    const [action] = fieldsOf(draft).actions;

    expect(ids(action.sections)).toEqual(['timing', 'costs', 'steps']);
    expect(action.summary).toBe('Action · Attack');
    const steps = action.sections[2];
    expect(steps.adds.map((add) => add.label)).toEqual([
      '+ Attack',
      '+ Damage',
      '+ Heal',
      '+ Apply Effect',
      '+ Note',
    ]);
    expect(steps.rows[0].title).toBe('Attack');
    expect(steps.rows[0].adds.map((add) => add.label)).toEqual(['+ Damage']);
    expect(ids(fieldsOf(draft, true).actions[0].sections)).toEqual([
      'timing',
      'costs',
      'mitigation',
      'reroll',
      'slotRestore',
      'steps',
    ]);
  });

  it('shows the field a cost kind carries', () => {
    const draft = apply(edits.addAction(), edits.addCost(0));
    const cost = (from: CustomItemInput) => fieldsOf(from).actions[0].sections[1].rows[0];

    expect(labels(cost(draft).fields)).toEqual(['Cost kind', 'Amount']);
    const slot = typed(draft, cost(draft).fields, 'Cost kind', 'spell_slot');
    expect(labels(cost(slot).fields)).toEqual(['Cost kind', 'Slot level', 'Amount']);
  });

  it('adds and removes through the edits it carries', () => {
    const draft = apply(edits.addEffect());
    const [effect] = fieldsOf(draft).effects;

    const added = effect.sections[0].adds[0].edit(draft);
    expect(added.effects?.[0].modifiers).toHaveLength(1);
    expect(fieldsOf(added).effects[0].sections[0].rows[0].remove(added)).toEqual(draft);
    expect(effect.remove(draft).effects).toEqual([]);
  });
});
