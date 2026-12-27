import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { toggleFeatureChoice } from '../characters/creationFeatureChoices';
import { grantRows, pickWeapon } from '../characters/creationGrants';
import { spellStepView, toggleSpell } from '../characters/creationSpells';
import { restChangeMoments, type RestMoment } from '../characters/choiceChange';
import { createRestChangeStore, type RestChangeStore } from '../characters/restChangeStore';
import { loadCharacter } from '../db/repositories/characters';
import { loadSheet } from '../db/repositories/sheet';
import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { Character } from '../models/Character';
import { openSrd, srd } from '../testing/srdCharacters';

const t = (message: MessageRef) => translate(EN, message);

/** What each shipped class and species may change when a rest ends. */
describe('changes after a rest', () => {
  let world: Awaited<ReturnType<typeof openSrd>>;

  beforeAll(async () => {
    world = await openSrd();
  });

  afterAll(async () => {
    await world.port.close();
  });

  /** A stored character of the class at a level, with the picks named. */
  async function member(
    slug: string,
    level: number,
    subclass: string | null,
    picks: Character['featureChoices'] = [],
  ): Promise<Character> {
    const base = await world.built(slug);
    let subclassRef: string | null = null;
    if (subclass !== null) subclassRef = srd(subclass);
    return world.stored({
      ...base,
      classes: [{ class: srd(slug), level, subclass: subclassRef }],
      featureChoices: [...base.featureChoices, ...picks],
    });
  }

  async function opened(character: Character, moment?: RestMoment): Promise<RestChangeStore> {
    const store = createRestChangeStore(world.api, character.uuid, t, moment);
    await store.load();
    expect(store.state().failure).toBeNull();
    return store;
  }

  async function saved(store: RestChangeStore): Promise<Character> {
    const uuid = await store.save();
    expect(store.state().failure).toBeNull();
    expect(uuid).not.toBeNull();
    return (await loadCharacter(world.port, uuid!))!;
  }

  const momentsOf = async (character: Character) =>
    restChangeMoments((await loadSheet(world.port, character.uuid))!);

  function spellInputs(store: RestChangeStore) {
    const caster = store.view()!.caster!;
    return {
      ...caster,
      bookSpells: caster.book,
      spells: store.state().draft!.spells,
      cantrips: store.state().draft!.cantrips,
    };
  }

  function rowsOf(store: RestChangeStore) {
    const step = spellStepView(spellInputs(store));
    return { cantrips: step.cantrips, spells: step.groups.flatMap((group) => group.rows) };
  }

  function press(store: RestChangeStore, ref: string, checked: boolean): boolean {
    const { cantrips, spells } = rowsOf(store);
    const row = [...cantrips, ...spells].find((entry) => entry.spell.ref === ref)!;
    if (row.disabled) return false;
    const result = toggleSpell(spellInputs(store), row.spell, checked, t);
    if (result === null || 'warning' in result) return false;
    store.setSpells(result.change);
    return true;
  }

  const option = (feature: string, key: string, chosen: string) => ({
    feature: srd(feature),
    choiceKey: key,
    pickNo: 1,
    payload: { feature: srd(chosen) },
  });

  function choose(store: RestChangeStore, key: string, ref: string, checked: boolean): boolean {
    for (const inputs of store.view()!.choices) {
      const feature = inputs.features.find((entry) =>
        entry.choices?.some((choice) => choice.key === key),
      );
      const choice = feature?.choices?.find((entry) => entry.key === key);
      if (feature === undefined || choice === undefined) continue;
      const next = toggleFeatureChoice(inputs, feature.ref, key, choice.kind, srd(ref), checked);
      if (next === null) return false;
      store.setFeatureChoices(next);
      return true;
    }
    return false;
  }

  it('lets a Wizard replace one cantrip and any prepared spell after a long rest', async () => {
    const wizard = await member('wizard', 1, null);
    expect(await momentsOf(wizard)).toEqual(['long_rest']);
    const store = await opened(wizard);
    const [first, second] = wizard.cantrips.map((row) => row.spell);

    expect(press(store, first, false)).toBe(true);
    expect(press(store, second, false)).toBe(false);
    const fresh = rowsOf(store).cantrips.find((row) => !row.checked && row.spell.ref !== first)!;
    expect(press(store, fresh.spell.ref, true)).toBe(true);
    const prepared = wizard.spells.filter((row) => row.prepared).map((row) => row.spell);
    expect(press(store, prepared[0], false)).toBe(true);
    expect(press(store, prepared[1], false)).toBe(true);

    const cantrips = (await saved(store)).cantrips.map((row) => row.spell);
    expect(cantrips).toContain(fresh.spell.ref);
    expect(cantrips).not.toContain(first);
    expect(cantrips).toHaveLength(wizard.cantrips.length);
  });

  it('lets a level 5 Wizard memorize one spell from the book on a short rest', async () => {
    const wizard = await member('wizard', 5, null);
    expect(await momentsOf(wizard)).toEqual(['short_rest', 'long_rest']);
    const store = await opened(wizard, 'short_rest');
    const prepared = wizard.spells.filter((row) => row.prepared).map((row) => row.spell);

    expect(press(store, wizard.cantrips[0].spell, false)).toBe(false);
    expect(press(store, prepared[0], false)).toBe(true);
    expect(press(store, prepared[1], false)).toBe(false);
  });

  it('gives a Bard nothing to change on a rest', async () => {
    const bard = await member('bard', 5, null);
    expect(await momentsOf(bard)).toEqual([]);
    expect((await opened(bard)).view()?.moments).toEqual([]);
  });

  it.each([
    ['fighter', true],
    ['rogue', false],
  ])('changes the weapon masteries of a %s', async (slug, onlyOne) => {
    const store = await opened(await member(slug, 1, null));
    const mastery = () => store.view()!.masteries[0].inputs;
    const rows = grantRows(mastery(), t);
    const held = rows.map((row) => row.pick?.item);
    const other = mastery().options.weapons.find((entry) => !held.includes(entry.ref))!;
    store.setGrants(pickWeapon(mastery(), rows[0].slot, ''));
    expect(store.view()?.complete).toBe(false);
    store.setGrants(pickWeapon(mastery(), rows[0].slot, other.ref));

    const after = grantRows(mastery(), t);
    expect(after[0].locked).toBe(false);
    expect(after.slice(1).every((row) => row.locked === onlyOne)).toBe(true);
    const items = (await saved(store)).grantPicks.map((pick) => pick.item);
    expect(items).toContain(other.ref);
    expect(items).not.toContain(rows[0].pick?.item);
  });

  it('trades the High Elf cantrip for another Wizard one', async () => {
    const elf = await world.built('fighter', 'elf', 'elven-lineage-high-elf');
    expect(await momentsOf(elf)).toEqual(['long_rest']);
    const store = await opened(elf);
    const [swap] = store.view()!.swaps;
    expect(swap.spell).toBe(srd('prestidigitation'));
    expect(swap.options.map((spell) => spell.ref)).toContain(srd('fire-bolt'));

    store.chooseCantrip(swap.feature, srd('fire-bolt'));
    const traded = await saved(store);
    const spells = (await loadSheet(world.port, traded.uuid))!.spells.map((spell) => spell.ref);
    expect(spells).toContain(srd('fire-bolt'));
    expect(spells).not.toContain(srd('prestidigitation'));

    const back = await opened(traded);
    back.chooseCantrip(swap.feature, srd('prestidigitation'));
    expect((await saved(back)).grantedSpells).toEqual([]);
  });

  it('changes the land after a long rest only, and the Hunter options after either', async () => {
    const land = 'circle-of-the-land-circle-of-the-land-spells';
    const druid = await member('druid', 3, 'circle-of-the-land', [
      option(land, 'land', 'circle-land-arid'),
    ]);
    expect(await momentsOf(druid)).toEqual(['long_rest']);
    const store = await opened(druid);
    expect(choose(store, 'land', 'circle-land-arid', false)).toBe(true);
    expect(store.view()?.complete).toBe(false);
    expect(await store.save()).toBeNull();
    expect(choose(store, 'land', 'circle-land-polar', true)).toBe(true);
    const spells = (await loadSheet(world.port, (await saved(store)).uuid))!.spells;
    expect(spells.map((spell) => spell.ref)).toContain(srd('fog-cloud'));

    const hunter = await member('ranger', 3, 'hunter', [
      option('hunter-hunter-s-prey', 'prey', 'colossus-slayer'),
    ]);
    const short = await opened(hunter, 'short_rest');
    expect(short.view()?.moments).toEqual(['short_rest', 'long_rest']);
    expect(short.view()?.caster).toBeNull();
    expect(short.view()?.masteries).toEqual([]);
    expect(choose(short, 'prey', 'colossus-slayer', false)).toBe(true);
    expect(choose(short, 'prey', 'horde-breaker', true)).toBe(true);
    expect((await saved(short)).featureChoices).toContainEqual(
      option('hunter-hunter-s-prey', 'prey', 'horde-breaker'),
    );
  });

  it('starts over when the other rest is chosen', async () => {
    const wizard = await member('wizard', 5, null);
    const store = await opened(wizard, 'short_rest');
    press(store, wizard.spells.find((row) => row.prepared)!.spell, false);
    expect(store.view()?.changed).toBe(true);
    store.chooseMoment('long_rest');
    expect(store.view()?.changed).toBe(false);
  });
});
