import { describe, expect, it } from 'vitest';

import type { CustomItemInput } from '../models/CustomItem';
import type { Translate } from '../packs/diagnostics';
import * as edits from './itemDraft';

function apply(...changes: edits.ItemEdit[]): CustomItemInput {
  return changes.reduce((draft, change) => change(draft), edits.emptyItem());
}

const effect = (draft: CustomItemInput) => draft.effects![0];
const action = (draft: CustomItemInput) => draft.actions![0];
const step = (draft: CustomItemInput, at = 0) => action(draft).steps![at];

describe('the item draft', () => {
  it('starts empty', () => {
    expect(edits.emptyItem()).toEqual({
      name: '',
      weight: 0,
      costCp: 0,
      requiresAttunement: false,
    });
  });

  it('adds, patches and removes the weapon and armour', () => {
    expect(apply(edits.toggleWeapon(true)).weapon).toEqual({
      category: 'simple_melee',
      damageDice: '',
      damageType: '',
      properties: [],
    });
    expect(apply(edits.toggleWeapon(true), edits.toggleWeapon(false)).weapon).toBeUndefined();
    expect(apply(edits.toggleArmour(true), edits.patchArmour({ baseAc: 14 })).armour).toEqual({
      armourType: 'light',
      baseAc: 14,
      stealthDisadvantage: false,
    });
  });

  it.each(['range', 'thrownRange'] as const)('keeps both ends of %s as they are typed', (key) => {
    const long = apply(edits.toggleWeapon(true), edits.patchRange(key, 'long', 60));
    expect(edits.itemInput(long).weapon?.[key]).toBeUndefined();

    const both = edits.patchRange(key, 'normal', 20)(long);
    expect(both.weapon?.[key]).toEqual({ normal: 20, long: 60 });

    const cleared = edits.patchRange(key, 'normal', 0)(both);
    expect(edits.rangePart(cleared.weapon!, key, 'long')).toBe(60);
    expect(edits.rangePart(cleared.weapon!, key, 'normal')).toBeUndefined();
    expect(edits.patchRange(key, 'long', 0)(cleared).weapon?.[key]).toBeUndefined();

    const one = edits.patchRange(key, 'long', 0)(both);
    expect(one.weapon?.[key]).toEqual({ normal: 20 });
  });

  it('adds, patches and removes item damage modifiers', () => {
    const added = apply(
      edits.addDamageModifier(),
      edits.patchDamageModifier(0, { damageType: 'x' })
    );
    expect(added.damageModifiers).toEqual([{ damageType: 'x', relation: 'resistant' }]);
    expect(edits.removeDamageModifier(0)(added).damageModifiers).toEqual([]);
  });

  it.each([
    ['modifiers', { ability: 'STR', amount: 0, maxScore: 20 }, { amount: 2 }],
    ['rollModifiers', { scope: '', kind: 'flat', amount: 1 }, { amount: 2 }],
    ['speeds', { kind: 'fly', speedDelta: 0 }, { speedDelta: 10 }],
    ['senses', { kind: 'darkvision', rangeFeet: 30 }, { rangeFeet: 60 }],
    ['conditionModifiers', { condition: '', relation: 'immune' }, { condition: 'c' }],
    ['damageModifiers', { damageType: '', relation: 'resistant' }, { damageType: 'd' }],
    ['actionOverrides', { action: 'dash', activation: 'bonus_action' }, { action: 'hide' }],
  ] as const)('adds, patches and removes effect %s', (list, fresh, patch) => {
    const added = apply(edits.addEffect(), edits.addEffectRow(0, list));
    expect(effect(added)[list]).toEqual([fresh]);
    const patched = edits.patchEffectRow(0, list, 0, patch)(added);
    expect(effect(patched)[list]).toEqual([{ ...fresh, ...patch }]);
    expect(effect(edits.removeEffectRow(0, list, 0)(added))[list]).toEqual([]);
  });

  it('names effects and lists them for a step to choose', () => {
    const draft = apply(
      edits.addEffect(),
      edits.patchEffect(0, { name: 'Glow' }),
      edits.addEffect()
    );
    const [first, second] = draft.effects!;
    expect(edits.effectChoices(draft)).toEqual([
      { key: first.key, name: 'Glow' },
      { key: second.key, name: second.key },
    ]);
    expect(edits.removeEffect(0)(draft).effects).toEqual([second]);
  });

  it('clears the amount for a roll that is a basis', () => {
    const roll = apply(edits.addEffect(), edits.addEffectRow(0, 'rollModifiers'));
    for (const kind of ['proficiency', 'ability', 'level'] as const) {
      expect(effect(edits.setRollKind(0, 0, kind)(roll)).rollModifiers![0]).toMatchObject({
        kind,
        amount: 0,
      });
    }
    expect(effect(edits.setRollKind(0, 0, 'dice')(roll)).rollModifiers![0].amount).toBe(1);
  });

  it('shapes a roll condition', () => {
    const roll = apply(edits.addEffect(), edits.addEffectRow(0, 'rollModifiers'));
    const when = (draft: CustomItemInput) => effect(draft).rollModifiers![0].when;
    const atLeast = edits.setRollCondition(0, 0, 'ability_at_least')(roll);
    expect(when(atLeast)).toEqual({ kind: 'ability_at_least', ability: 'WIS', score: 13 });
    expect(when(edits.patchConditionScore(0, 0, 15)(atLeast))).toMatchObject({ score: 15 });
    expect(when(edits.patchConditionAbility(0, 0, 'INT')(atLeast))).toMatchObject({
      ability: 'INT',
    });
    expect(when(edits.setRollCondition(0, 0, 'proficient')(roll))).toEqual({ kind: 'proficient' });
    expect(when(edits.setRollCondition(0, 0, 'always')(atLeast))).toBeUndefined();
  });

  it('adds, patches and removes roll and speed levels', () => {
    const draft = apply(
      edits.addEffect(),
      edits.addEffectRow(0, 'rollModifiers'),
      edits.addRollLevel(0, 0),
      edits.patchRollLevel(0, 0, 0, { dice: '1d6' }),
      edits.addEffectRow(0, 'speeds'),
      edits.addSpeedLevel(0, 0),
      edits.patchSpeedLevel(0, 0, 0, { speedDelta: 10 })
    );
    expect(effect(draft).rollModifiers![0].byLevel).toEqual([{ level: 1, amount: 0, dice: '1d6' }]);
    expect(effect(draft).speeds![0].byLevel).toEqual([{ level: 1, speedDelta: 10 }]);
    expect(effect(edits.removeRollLevel(0, 0, 0)(draft)).rollModifiers![0].byLevel).toEqual([]);
    expect(effect(edits.removeSpeedLevel(0, 0, 0)(draft)).speeds![0].byLevel).toEqual([]);
  });

  it('turns recharge, crit and armour class on and off', () => {
    const draft = apply(
      edits.addEffect(),
      edits.toggleRecharge(0, true),
      edits.addRechargeLevel(0),
      edits.patchRechargeLevel(0, 0, { usesBonus: 2 }),
      edits.patchRecharge(0, { usesMax: 3 }),
      edits.setCrit(0, 19),
      edits.toggleArmourClass(0, true),
      edits.patchArmourClass(0, { base: 1 })
    );
    expect(effect(draft).recharge).toEqual({
      interval: 'long_rest',
      usesMax: 3,
      levelBonuses: [{ classLevel: 1, usesBonus: 2 }],
    });
    expect(effect(draft).crit).toEqual({ threshold: 19 });
    expect(effect(draft).armourClass).toEqual({ kind: 'bonus', base: 1 });
    expect(effect(edits.removeRechargeLevel(0, 0)(draft)).recharge?.levelBonuses).toEqual([]);
    expect(effect(edits.setCrit(0, undefined)(draft)).crit).toBeUndefined();
    expect(effect(edits.toggleRecharge(0, false)(draft)).recharge).toBeUndefined();
    expect(effect(edits.toggleArmourClass(0, false)(draft)).armourClass).toBeUndefined();
  });

  it('adds, patches and removes actions and their optional parts', () => {
    const draft = apply(
      edits.addAction(),
      edits.patchAction(0, { name: 'Flare' }),
      edits.toggleMitigation(0, true),
      edits.toggleReroll(0, true),
      edits.toggleSlotRestore(0, true),
      edits.addCost(0)
    );
    expect(action(draft)).toMatchObject({
      name: 'Flare',
      activation: 'action',
      mitigation: { trigger: 'hit', operation: 'half' },
      reroll: { trigger: 'save_failed', bonusKind: 'constant', amount: 1 },
      slotRestore: { pool: 'spellcasting', budgetKind: 'half_level' },
      costs: [{ kind: 'use', amount: 1 }],
    });
    const patched = [
      edits.patchMitigation(0, { operation: 'reduce' }),
      edits.patchReroll(0, { amount: 2 }),
      edits.patchSlotRestore(0, { pool: 'pact' }),
      edits.patchCost(0, 0, { amount: 3 }),
    ].reduce((current, change) => change(current), draft);
    expect(action(patched)).toMatchObject({
      mitigation: { operation: 'reduce' },
      reroll: { amount: 2 },
      slotRestore: { pool: 'pact' },
      costs: [{ kind: 'use', amount: 3 }],
    });
    expect(action(edits.removeCost(0, 0)(draft)).costs).toEqual([]);
    expect(edits.removeAction(0)(draft).actions).toEqual([]);
  });

  it('gives a cost its own field when its kind changes', () => {
    const use = apply(edits.addAction(), edits.addCost(0), edits.patchCost(0, 0, { amount: 2 }));
    const resource = edits.patchCost(0, 0, { kind: 'resource' })(use);
    expect(action(resource).costs).toEqual([{ kind: 'resource', resource: '', amount: 2 }]);
    const slot = edits.patchCost(0, 0, { kind: 'spell_slot' })(resource);
    expect(action(slot).costs).toEqual([{ kind: 'spell_slot', level: 1, amount: 2 }]);
    expect(action(edits.patchCost(0, 0, { kind: 'use' })(slot)).costs).toEqual([
      { kind: 'use', amount: 2 },
    ]);
  });

  it('clears a removed effect from the steps that named it', () => {
    const draft = apply(edits.addEffect(), edits.addEffect(), edits.addAction());
    const [first, second] = draft.effects!;
    const named = [
      edits.addStep(0, 'apply_effect'),
      edits.addStep(0, 'apply_effect'),
      edits.patchStep(0, 0, ['apply_effect'], { effect: first.key }),
      edits.patchStep(0, 1, ['apply_effect'], { effect: second.key }),
    ].reduce((current, change) => change(current), draft);

    const removed = edits.removeEffect(0)(named);

    expect(step(removed, 0)).toMatchObject({ effect: undefined });
    expect(step(removed, 1)).toMatchObject({ effect: second.key });
  });

  it.each([
    ['attack', { ability: 'STR', proficiency: 'weapon', damage: [] }],
    ['damage', { dice: '', type: '' }],
    ['heal', { dice: '' }],
    ['save', { ability: 'DEX' }],
    ['check', { ability: 'DEX' }],
    ['apply_effect', { name: '' }],
    ['spend', { resource: '', amount: 1 }],
    ['regain', { resource: '' }],
    ['note', { text: '' }],
  ] as const)('starts a %s step with its own fields', (kind, fields) => {
    const draft = apply(edits.addAction(), edits.addStep(0, kind));
    expect(step(draft)).toEqual({ kind, ...fields });
    expect(action(edits.removeStep(0, 0)(draft)).steps).toEqual([]);
  });

  it('patches a step only when it is one of the named kinds', () => {
    const draft = apply(
      edits.addAction(),
      edits.addStep(0, 'heal'),
      edits.addStep(0, 'note'),
      edits.patchStep(0, 0, ['damage', 'heal'], { dice: '2d4' }),
      edits.patchStep(0, 1, ['damage', 'heal'], { dice: '2d4' })
    );
    expect(step(draft, 0)).toEqual({ kind: 'heal', dice: '2d4' });
    expect(step(draft, 1)).toEqual({ kind: 'note', text: '' });
  });

  it('turns a step bonus and a duration on and off', () => {
    const draft = apply(
      edits.addAction(),
      edits.addStep(0, 'damage'),
      edits.addStep(0, 'apply_effect'),
      edits.toggleStepBonus(0, 0, true),
      edits.patchStepBonus(0, 0, { amount: 2 }),
      edits.toggleDuration(0, 1, true),
      edits.patchDuration(0, 1, { amount: 10 })
    );
    expect(step(draft, 0)).toMatchObject({ bonus: { kind: 'constant', amount: 2 } });
    expect(step(draft, 1)).toMatchObject({ duration: { kind: 'rounds', amount: 10 } });
    expect(step(edits.toggleStepBonus(0, 0, false)(draft), 0)).toMatchObject({ bonus: undefined });
    expect(step(edits.toggleDuration(0, 1, false)(draft), 1)).toMatchObject({
      duration: undefined,
    });
  });

  it('adds, patches and removes attack damage', () => {
    const draft = apply(
      edits.addAction(),
      edits.addStep(0, 'attack'),
      edits.addAttackDamage(0, 0),
      edits.patchAttackDamage(0, 0, 0, { dice: '1d8' })
    );
    expect(step(draft)).toMatchObject({ damage: [{ dice: '1d8', type: '' }] });
    expect(step(edits.removeAttackDamage(0, 0, 0)(draft))).toMatchObject({ damage: [] });
  });

  it('leaves the draft alone when the target is missing', () => {
    const draft = apply(edits.addAction(), edits.addStep(0, 'note'));
    for (const change of [
      edits.patchWeapon({ damageDice: '1d4' }),
      edits.patchArmour({ baseAc: 1 }),
      edits.addEffectRow(4, 'modifiers'),
      edits.addRollLevel(4, 0),
      edits.patchRecharge(4, { usesMax: 2 }),
      edits.patchReroll(0, { amount: 2 }),
      edits.addCost(4),
      edits.addStep(4, 'note'),
      edits.toggleStepBonus(0, 0, true),
      edits.patchDuration(0, 9, { amount: 1 }),
      edits.addAttackDamage(0, 0),
    ]) {
      expect(change(draft)).toEqual(draft);
    }
  });

  it('trims what is sent', () => {
    const sent = edits.itemInput(apply(edits.patchItem({ name: '  Stick ', description: '   ' })));
    expect(sent.name).toBe('Stick');
    expect(sent.description).toBeUndefined();
  });

  it('reads a range as a number or a pair', () => {
    const weapon = apply(edits.toggleWeapon(true)).weapon!;
    const bare = { ...weapon, thrownRange: 20 };
    expect(edits.rangePart(weapon, 'thrownRange', 'normal')).toBeUndefined();
    expect(edits.rangePart(bare, 'thrownRange', 'normal')).toBe(20);
    expect(edits.rangePart(bare, 'thrownRange', 'long')).toBeUndefined();
  });

  it('offers the common steps until the form is full', () => {
    expect(edits.stepKindsShown(false)).toEqual([
      'attack',
      'damage',
      'heal',
      'apply_effect',
      'note',
    ]);
    expect(edits.stepKindsShown(true)).toHaveLength(9);
  });

  it('reads number boxes', () => {
    expect(edits.numberFrom('', 20)).toBe(20);
    expect(edits.numberFrom('x')).toBe(0);
    expect(edits.numberFrom(' 3 ')).toBe(3);
    expect(edits.optionalNumberFrom(' ')).toBeUndefined();
    expect(edits.optionalNumberFrom('x')).toBeUndefined();
    expect(edits.optionalNumberFrom('19')).toBe(19);
  });

  it('labels codes and damage types', () => {
    const t: Translate = (message) => message.key;
    expect(edits.codeLabel('two_handed')).toBe('Two Handed');
    expect(edits.damageTypeLabel('fire', t)).toBe('damage.fire');
    expect(edits.damageTypeLabel('void_touch', t)).toBe('Void Touch');
  });
});

describe('a typed number', () => {
  it('takes a comma for the decimal mark', () => {
    expect(edits.optionalNumberFrom('1,5')).toBe(1.5);
  });
});
