import { describe, expect, it } from 'vitest';

import type { PlayStep } from '../../../shared/characters/sheetPlay';
import { EN } from '../../../shared/i18n/en';
import { renderDisplay, text, translate, type MessageRef } from '../../../shared/i18n/messages';
import type { SheetCombatSave, SheetData } from '../../../shared/models/Sheet';
import {
  action,
  concentrating,
  damagingConcentration,
  sheetEffect,
  sheetWith,
  step,
} from '../../../shared/testing/sheet-fixture';
import { rollFlow, type Prompt } from './rollFlow';
import { createSheetStore } from '../../../shared/characters/sheetStore';

const env = {
  t: (message: MessageRef) => translate(EN, message),
  render: (value: Parameters<typeof renderDisplay>[1]) => renderDisplay(EN, value),
  now: () => Date.parse('2026-12-12T12:00:00Z'),
  random: () => 0.5,
};

const opened = async (overrides: Partial<SheetData> = {}, current = 10) => {
  const base = sheetWith(overrides);
  const sheet = { ...base, character: { ...base.character, hp: { max: 40, current, temp: 0 } } };
  const saves: SheetCombatSave[] = [];
  const store = createSheetStore(
    {
      loadSheet: async () => sheet,
      getSettings: async () => ({
        uiLocale: 'en' as const,
        uiScheme: 'dark' as const,
        uiAccent: 'ember' as const,
        rollPreferences: { spell_attack: 'ask' as const, initiative: 'ask' as const },
      }),
      saveCombatState: async (_uuid: string, state: SheetCombatSave) => {
        saves.push(state);
      },
    },
    'test-uuid'
  );
  await store.load();
  return { store, saves, flow: rollFlow(store, env) };
};

/** A spell attack that opens a concentration window and asks who it lands on. */
const hex = (): PlayStep => {
  const { cast } = damagingConcentration();
  const attack = step({ kind: 'attack', proficiency: 'spell' });
  const window = { ...cast.steps[1], askOnSelf: true };
  return { action: { ...cast, steps: [attack, window] }, step: attack, effects: [window] };
};

const expectPrompt = <K extends Prompt['kind']>(prompt: Prompt | null, kind: K) => {
  expect(prompt?.kind).toBe(kind);
  return prompt as Extract<Prompt, { kind: K }>;
};

describe('rollFlow', () => {
  it('asks about concentration, then the target, then the dice, then shows the roll', async () => {
    const { flow, store } = await opened({ concentration: concentrating('Bless') });

    flow.start(hex());
    const replace = expectPrompt(flow.pending(), 'replace');
    expect([replace.name, replace.held]).toEqual(['Moonbeam', 'Bless']);
    replace.confirm();
    expectPrompt(flow.pending(), 'onSelf').choose(true);
    expectPrompt(flow.pending(), 'mode').choose('normal');

    expectPrompt(flow.pending(), 'result');
    expect(store.state().sheet?.concentration?.name).toBe('Moonbeam');
    expect(store.state().sheet?.spellSlots).toHaveLength(1);
  });

  it('spends and saves nothing when any prompt is cancelled', async () => {
    const { flow, store, saves } = await opened({ concentration: concentrating('Bless') });
    const before = store.state().sheet;

    flow.start(hex());
    flow.cancel();
    flow.start(hex());
    expectPrompt(flow.pending(), 'replace').confirm();
    flow.cancel();
    flow.start(hex());
    expectPrompt(flow.pending(), 'replace').confirm();
    expectPrompt(flow.pending(), 'onSelf').choose(true);
    flow.cancel();
    await store.flush();

    expect(flow.pending()).toBeNull();
    expect(store.state().sheet).toBe(before);
    expect(saves).toEqual([]);
  });

  it('ignores a second start while a prompt is open', async () => {
    const { flow } = await opened({ concentration: concentrating('Bless') });
    flow.start(hex());
    const first = flow.pending();

    flow.start(hex());

    expect(flow.pending()).toBe(first);
  });

  it('takes one answer from a prompt however often it is tapped', async () => {
    const { flow, store } = await opened();
    flow.start(hex());
    expectPrompt(flow.pending(), 'onSelf').choose(true);
    const mode = expectPrompt(flow.pending(), 'mode');

    mode.choose('normal');
    mode.choose('normal');

    expect(store.state().sheet?.spellSlots).toEqual([expect.objectContaining({ spent: 1 })]);
  });

  it('asks for a save for each hit taken while concentrating', async () => {
    const { flow } = await opened({ concentration: concentrating('Bless') }, 40);

    flow.damage(24);
    flow.damage(4);

    expect(expectPrompt(flow.pending(), 'concentrationSave').dc).toBe(12);
    flow.cancel();
    expectPrompt(flow.pending(), 'concentrationSave').roll();
    expectPrompt(flow.pending(), 'result');
  });

  it('asks for no save when the damage drops the character', async () => {
    const { flow, store } = await opened({ concentration: concentrating('Bless') });

    flow.damage(30);

    expect(flow.pending()).toBeNull();
    expect(store.state().sheet?.concentration).toBeNull();
  });

  it('rolls initiative after asking how many dice', async () => {
    const { flow, store } = await opened();

    flow.initiative();
    expectPrompt(flow.pending(), 'mode').choose('advantage');

    expect(expectPrompt(flow.pending(), 'result').card.dice).toHaveLength(2);
    expect(store.state().sheet?.rollLog).toHaveLength(1);
  });

  it('rolls a death save only at 0 hit points', async () => {
    const standing = await opened();
    standing.flow.deathSave();
    expect(standing.flow.pending()).toBeNull();

    const down = await opened({}, 0);
    down.flow.deathSave();

    expectPrompt(down.flow.pending(), 'result');
    expect(down.store.state().sheet?.combat.deathSaveSuccesses).toBe(1);
  });

  it('rolls damage on its own and writes it', async () => {
    const hit = step({ damage: [{ dice: '1d8', type: 'slashing' }] });
    const axe = action({ steps: [hit] });
    const { flow, store } = await opened({ actions: [axe] });

    flow.damageRoll(axe, hit);

    expect(expectPrompt(flow.pending(), 'result').card.total).toBe(5);
    expect(store.state().sheet?.rollLog).toHaveLength(1);
  });

  it('rolls the damage of a spell as the type it was cast with', async () => {
    const hit = step({ damage: [{ dice: '3d8', type: 'acid' }] });
    const orb = action({ ref: 'spell:test/orb:test/mage', steps: [hit] });
    const { flow, store } = await opened();

    flow.chooseDamageType(orb.ref, 'fire');
    flow.damageRoll(orb, hit);

    const log = JSON.stringify(store.state().sheet?.rollLog);
    expect([log.includes('Fire'), log.includes('Acid')]).toEqual([true, false]);
  });

  it('remembers the damage type a spell was cast with', async () => {
    const { flow } = await opened();

    expect(flow.damageType('spell:test/orb:test/mage')).toBeNull();
    flow.chooseDamageType('spell:test/orb:test/mage', 'fire');

    expect(flow.damageType('spell:test/orb:test/mage')).toBe('fire');
  });

  it('uses a reaction and ignores one that is used up', async () => {
    const parry = action({ mitigation: { operation: 'half' } as never, oncePer: 'long_rest' });
    const { flow, store } = await opened({ actions: [parry] });

    flow.reaction(parry);
    flow.cancel();
    flow.reaction(parry);

    expect(store.state().sheet?.rollLog).toHaveLength(1);
  });

  const shown = (prompt: Prompt | null) =>
    expectPrompt(prompt, 'logged').entries.map((entry) => entry.label);

  it('shows what a halving reaction wrote, as it has no card', async () => {
    const parry = action({ mitigation: { operation: 'half' } as never });
    const { flow } = await opened({ actions: [parry] });

    flow.reaction(parry);

    expect(shown(flow.pending())).toEqual(['Fate Bolt: damage halved (round down)']);
  });

  it('shows what a use that rolls nothing wrote', async () => {
    const note = step({ kind: 'note', label: text('Look around') });
    const look = action({ steps: [note] });
    const { flow } = await opened({ actions: [look] });

    flow.start({ action: look, step: note, effects: [] });

    expect(shown(flow.pending())).toEqual(['Fate Bolt: Look around']);
  });

  it('shows what an overridden action wrote, and tells the views', async () => {
    const dash = action({ key: 'dash', name: text('Dash') });
    const nimble = sheetEffect({
      actionOverrides: [{ action: 'dash', activation: 'bonus_action' }],
    });
    const { flow } = await opened({ actions: [dash], effects: [nimble] });
    let told = 0;
    flow.subscribe(() => told++);

    flow.override(dash);

    expect(shown(flow.pending())).toEqual(['Dash: Bonus action']);
    expect(told).toBe(1);
  });
});
