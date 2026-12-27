import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { deriveSheet, liveEffects, speedWithEffects } from '../characters/derive';
import { quickBuildCharacter } from '../characters/quickBuild';
import { rollFlow, type Prompt } from '../characters/rollFlow';
import { saveCharacter } from '../characters/saveCharacter';
import { rowButtons, rowPress } from '../characters/sheetActions';
import { damageForStep } from '../characters/sheetOutcomes';
import { actionReady } from '../characters/sheetHp';
import { togglePact } from '../characters/sheetItems';
import { resourceMax } from '../characters/sheetResources';
import { createSheetStore } from '../characters/sheetStore';
import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import {
  getSpeciesDetail,
  listClasses,
  listClassOptions,
  listCreationContent,
} from '../db/repositories/creation-choices';
import { loadCharacter } from '../db/repositories/characters';
import { loadSheet, saveCombatState } from '../db/repositories/sheet';
import { EN } from '../i18n/en';
import { renderDisplay, translate } from '../i18n/messages';
import type { AbilityCode } from '../models/ContentPack';
import type { Character } from '../models/Character';
import type { ActionDetail, SheetData } from '../models/Sheet';
import { NodeSqlitePort } from '../testing/node-sqlite.port';
import { ensureSrdContent } from './ensureSrdContent';

const srd = (slug: string) => `srd-5.2.1/${slug}`;

/** A die that lands on `face`. */
type Die = [face: number, sides: number];

type Change = (character: Character) => Partial<Character>;

/** Every rule is read back from a saved character's sheet and thrown through
 *  the same flow both apps press. */
describe('the SRD rules the sheet applies in play', () => {
  let port: NodeSqlitePort;
  let queue: number[] = [];

  beforeAll(async () => {
    port = new NodeSqlitePort();
    await port.open();
    await runMigrations(port, MIGRATIONS);
    await ensureSrdContent(port);
  });

  afterAll(async () => {
    await port.close();
  });

  const lands = (...dice: Die[]) => {
    queue = dice.map(([face, sides]) => (face - 0.5) / sides);
  };

  const env = {
    t: (message: Parameters<typeof translate>[1]) => translate(EN, message),
    render: (value: Parameters<typeof renderDisplay>[1]) => renderDisplay(EN, value),
    now: () => Date.parse('2026-01-01T00:00:00Z'),
    random: () => queue.shift() ?? 0.5,
  };

  /** A saved character on its own sheet, with the presses of the views. */
  async function play(
    classSlug: string,
    level: number,
    subclass: string | null = null,
    change: Change = () => ({}),
    species = 'dwarf',
  ) {
    const result = quickBuildCharacter(
      {
        uuid: crypto.randomUUID(),
        name: 'Rules',
        classRef: srd(classSlug),
        speciesRef: srd(species),
        backgroundRef: srd('criminal'),
      },
      {
        classes: await listClasses(port),
        content: await listCreationContent(port),
        options: await listClassOptions(port, srd(classSlug)),
        species: await getSpeciesDetail(port, srd(species)),
      },
    );
    if (result === null) throw new Error(`${classSlug} did not build`);
    const { character } = result;
    character.classes = [
      { class: srd(classSlug), level, subclass: subclass === null ? null : srd(subclass) },
    ];
    character.hp = { max: 100, current: 40, temp: 0 };
    Object.assign(character, change(character));
    await saveCharacter(port, character);
    const store = createSheetStore(
      {
        loadSheet: async (uuid) => (await loadSheet(port, uuid)) ?? null,
        loadCharacter: async (uuid) => (await loadCharacter(port, uuid)) ?? null,
        saveCharacter: async (saved) => saveCharacter(port, saved),
        getSettings: async () => ({ uiLocale: 'en', uiScheme: 'dark', uiAccent: 'ember' }),
        saveCombatState: (uuid, state) => saveCombatState(port, uuid, state),
      } as Parameters<typeof createSheetStore>[0],
      character.uuid,
    );
    await store.load();
    const flow = rollFlow(store, env);
    const sheet = (): SheetData => {
      const current = store.state().sheet;
      if (current === null) throw new Error('the sheet did not load');
      return current;
    };
    const find = (key: string): ActionDetail | undefined =>
      sheet().actions.find((action) => action.key === key || action.ref.endsWith(key));
    const row = (key: string): ActionDetail => {
      const action = find(key);
      if (action === undefined) {
        throw new Error(`no ${key} in ${sheet().actions.map((each) => each.key).join(', ')}`);
      }
      return action;
    };
    /** The open prompt; a question of how many d20 takes its suggestion. */
    const prompt = <K extends Prompt['kind']>(kind: K): Extract<Prompt, { kind: K }> => {
      let open = flow.pending();
      if (open?.kind === 'mode' && kind !== 'mode') {
        open.choose(open.suggested);
        open = flow.pending();
      }
      if (open?.kind !== kind) throw new Error(`${open?.kind ?? 'nothing'} is open, not ${kind}`);
      return open as Extract<Prompt, { kind: K }>;
    };
    const use = (key: string): void => {
      const press = rowPress(sheet(), row(key), null);
      if (press === null || !('play' in press)) throw new Error(`${key} asks first`);
      flow.start(press.play);
    };
    /** The total of the card on screen, which is then put away. */
    const total = (): number => {
      const { card } = prompt('result');
      flow.cancel();
      return card.total;
    };
    const damage = (key: string): number => {
      const action = row(key);
      flow.damageRoll(action, rowButtons(sheet(), action).damage[0]);
      return total();
    };
    /** What the damage button says before it is pressed. */
    const label = (key: string): string => {
      const action = row(key);
      return damageForStep(sheet(), action, rowButtons(sheet(), action).damage[0]);
    };
    const spent = (pool: string): number =>
      sheet().resources.find((entry) => entry.ref === srd(pool))?.spent ?? 0;
    return { store, flow, sheet, find, row, prompt, use, total, damage, label, spent };
  }

  const scores = (values: Partial<Record<AbilityCode, number>>): Change => (character) => ({
    abilities: character.abilities.map((entry) => ({
      ...entry,
      base: values[entry.ability] ?? entry.base,
    })),
    backgroundAsi: [],
  });

  const invocations = (...held: string[]): Change => () => ({ invocations: held.map(srd) });

  describe('on a d20', () => {
    it('rerolls a 1 for a Halfling', async () => {
      const { flow, total } = await play('fighter', 1, null, scores({ INT: 10 }), 'halfling');
      lands([1, 20], [12, 20]);
      flow.abilityCheck('INT');
      expect(total()).toBe(12);
    });

    it('gives a Gnome Advantage on mental saves only', async () => {
      const { flow, prompt } = await play('fighter', 1, null, () => ({}), 'gnome');
      lands([4, 20], [15, 20]);
      flow.savingThrow('INT');
      expect(prompt('result').card.dice).toHaveLength(2);
      flow.cancel();
      flow.savingThrow('DEX');
      expect(prompt('result').card.dice).toHaveLength(1);
    });

    it('counts a low d20 as 10 on a skill a Rogue is proficient with', async () => {
      const { flow, sheet, total } = await play('rogue', 7, null, scores({ DEX: 10 }));
      const skills = deriveSheet(sheet()).skills ?? [];
      const trained = skills.find((skill) => skill.proficient && !skill.expertise);
      const untrained = skills.find((skill) => !skill.proficient && !skill.expertise);
      if (trained === undefined || untrained === undefined) throw new Error('no skills');
      lands([3, 20]);
      flow.skillCheck(trained);
      expect(total()).toBe(10 + trained.modifier);
      lands([3, 20]);
      flow.skillCheck(untrained);
      expect(total()).toBe(3 + untrained.modifier);
    });

    it('never lets a Strength check fall under the score at Barbarian level 18', async () => {
      const { flow, total } = await play('barbarian', 18, null, scores({ STR: 20 }));
      lands([2, 20]);
      flow.abilityCheck('STR');
      expect(total()).toBe(20);
      lands([2, 20]);
      flow.savingThrow('STR');
      expect(total()).toBe(20);
    });

    it('gives Eldritch Mind Advantage on the concentration save, not on other CON saves', async () => {
      const { flow, store, prompt } = await play('warlock', 2, null, invocations('eldritch-mind'));
      store.update((past) => ({
        ...past,
        concentration: { name: 'Hex', source: 'hex' } as unknown as SheetData['concentration'],
      }));
      flow.damage(5);
      prompt('concentrationSave').roll();
      expect(prompt('result').card.dice).toHaveLength(2);
      flow.cancel();
      flow.savingThrow('CON');
      expect(prompt('result').card.dice).toHaveLength(1);
    });

    it('counts a Champion death save of 18 as a 20', async () => {
      const { flow, store, sheet, prompt } = await play('fighter', 18, 'champion');
      store.update((past) => ({
        ...past,
        character: { ...past.character, hp: { ...past.character.hp, current: 0 } },
      }));
      lands([5, 20], [18, 20]);
      flow.deathSave();
      prompt('result');
      expect(sheet().character.hp.current).toBe(1);
    });
  });

  describe('damage', () => {
    it('grows Sneak Attack with the Rogue', async () => {
      const buttons = async (level: number) => {
        const rogue = await play('rogue', level);
        return rowButtons(rogue.sheet(), rogue.row('sneak-attack')).damage[0].damage[0].dice;
      };
      expect(await buttons(1)).toBe('1d6');
      expect(await buttons(4)).toBe('2d6');
      expect(await buttons(20)).toBe('10d6');
    });

    it('adds 1d8 Radiant to a Paladin melee hit from level 11', async () => {
      const { damage, sheet } = await play('paladin', 11, null, scores({ STR: 10, DEX: 10 }));
      const strike = sheet().actions.find((action) => action.source === 'unarmed');
      if (strike === undefined) throw new Error('no unarmed strike');
      lands([6, 8]);
      expect(damage(strike.key)).toBe(1 + 6);
    });

    it("rolls Hunter's Mark with a d10 at Ranger level 20", async () => {
      const dice = async (level: number) => {
        const ranger = await play('ranger', level);
        const mark = ranger.sheet().actions.find((action) => action.ref.includes('hunters-mark'));
        return mark?.steps.find((step) => step.damage.length > 0)?.damage[0].dice;
      };
      expect(await dice(19)).toBe('1d6');
      expect(await dice(20)).toBe('1d10');
    });

    it('rolls the weapon dice twice once per turn with Savage Attacker', async () => {
      const { sheet, damage } = await play('fighter', 1, null, (character) => ({
        ...scores({ STR: 10, DEX: 10 })(character),
        originFeats: [{ feat: srd('savage-attacker'), origin: 'background' }],
        items: [{ item: srd('longsword'), quantity: 1, equipped: true, attuned: false }],
      }));
      const sword = sheet().actions.find((action) => action.owner === srd('longsword'));
      if (sword === undefined) throw new Error('no longsword');
      lands([2, 8], [7, 8]);
      expect(damage(sword.key)).toBe(7);
      lands([2, 8], [7, 8]);
      expect(damage(sword.key)).toBe(2);
    });

    it('offers Frenzy only in a Rage and Brutal Strike only after Reckless Attack', async () => {
      const { sheet, row, use, flow } = await play('barbarian', 9, 'path-of-the-berserker');
      expect(actionReady(sheet(), row('frenzy'))).toBe(false);
      expect(actionReady(sheet(), row('brutal-strike'))).toBe(false);
      use('rage');
      flow.cancel();
      use('reckless-attack');
      flow.cancel();
      expect(actionReady(sheet(), row('frenzy'))).toBe(true);
      expect(actionReady(sheet(), row('brutal-strike'))).toBe(true);
      expect(rowButtons(sheet(), row('frenzy')).damage[0].damage[0].dice).toBe('3d6');
    });

    it('spends a pact slot on Eldritch Smite at the level reached', async () => {
      const { sheet, row, find, use, total } = await play(
        'warlock',
        5,
        null,
        invocations('pact-of-the-blade', 'eldritch-smite'),
      );
      expect(find('lifedrinker')).toBeUndefined();
      expect(row('eldritch-smite').costs).toEqual([
        expect.objectContaining({ kind: 'spell_slot', pool: 'pact', level: 3 }),
      ]);
      expect(rowButtons(sheet(), row('eldritch-smite'))).toMatchObject({ damage: [], use: 'primary' });
      lands([8, 8], [8, 8], [8, 8], [8, 8]);
      use('eldritch-smite');
      expect(total()).toBe(32);
      expect(sheet().spellSlots.find((slot) => slot.pool === 'pact')?.spent).toBe(1);
    });
  });

  describe('healing', () => {
    async function cureWounds(level: number, onSelf: boolean) {
      const cleric = await play('cleric', level, 'life-domain', scores({ WIS: 16 }));
      const cure = cleric.sheet().actions.find((action) => action.ref.includes('cure-wounds'));
      if (cure === undefined) throw new Error('no cure wounds');
      const press = rowPress(cleric.sheet(), cure, null);
      if (press === null) throw new Error('no press');
      if ('ask' in press) cleric.flow.cast(press.ask);
      else cleric.flow.start(press.play);
      lands([3, 8], [4, 8]);
      const before = cleric.sheet().character.hp.current;
      cleric.prompt('onSelf').choose(onSelf);
      const healed = cleric.total();
      return { healed, gained: cleric.sheet().character.hp.current - before };
    }

    it('adds 2 plus the slot level for a Life Cleric', async () => {
      const { healed, gained } = await cureWounds(3, true);
      expect(healed).toBe(7 + 3 + 3);
      expect(gained).toBe(13);
    });

    it('heals the Cleric too when someone else is healed from level 6', async () => {
      expect((await cureWounds(6, false)).gained).toBe(3);
      expect((await cureWounds(3, false)).gained).toBe(0);
    });

    it('does not roll the dice of a Life Cleric of level 17', async () => {
      expect((await cureWounds(17, true)).healed).toBe(16 + 3 + 3);
    });

    it('asks which damage Lifedrinker and Divine Spark deal', async () => {
      const warlock = await play('warlock', 9, null, invocations('pact-of-the-blade', 'lifedrinker'));
      const drink = warlock.row('lifedrinker');
      warlock.flow.damageRoll(drink, drink.steps[0]);
      const question = warlock.prompt('damageType');
      expect(question.types.map((each) => each.label)).toEqual(['Necrotic', 'Psychic', 'Radiant']);
      lands([4, 6]);
      question.choose('psychic');
      expect(warlock.total()).toBe(4);
      expect(warlock.sheet().rollLog.at(-1)?.detail).toContain('Psychic');

      const cleric = await play('cleric', 2);
      const spark = cleric.row('divine-spark');
      cleric.flow.damageRoll(spark, rowButtons(cleric.sheet(), spark).damage[0]);
      cleric.flow.cancel();
      expect(cleric.flow.pending()).toBeNull();
      expect(cleric.sheet().rollLog).toHaveLength(0);
    });

    it('prints what a damage button adds to its dice', async () => {
      const cleric = await play('cleric', 2, null, scores({ WIS: 16 }));
      expect(cleric.label('divine-spark')).toBe('1d8+3');

      const barbarian = await play('barbarian', 1, null, (character) => ({
        ...scores({ STR: 16 })(character),
        items: [{ item: srd('greataxe'), quantity: 1, equipped: true, attuned: false }],
      }));
      expect(barbarian.label('greataxe')).toBe('1d12+3');
      barbarian.use('rage');
      barbarian.flow.cancel();
      expect(barbarian.label('greataxe')).toBe('1d12+5');
      lands([6, 12]);
      expect(barbarian.damage('greataxe')).toBe(11);
    });

    it('gives the healing of Divine Spark to someone else', async () => {
      const { use, sheet, total, spent } = await play('cleric', 2, null, scores({ WIS: 16 }));
      const before = sheet().character.hp.current;
      lands([5, 8]);
      use('divine-spark-healing');
      expect(total()).toBe(8);
      expect(sheet().character.hp.current).toBe(before);
      expect(spent('channel-divinity')).toBe(1);
    });

    it('heals the largest Hit Point Die with Lifedrinker', async () => {
      const { use, total, sheet } = await play('warlock', 9, null, (character) => ({
        ...scores({ CON: 14 })(character),
        ...invocations('pact-of-the-blade', 'lifedrinker')(character),
      }));
      const before = sheet().character.hp.current;
      lands([5, 8]);
      use('lifedrinker-healing');
      expect(total()).toBe(7);
      expect(sheet().character.hp.current).toBe(before + 7);
    });
  });

  describe('at 0 hit points', () => {
    const drop: Change = (character) => ({ hp: { ...character.hp, current: 0 } });

    it('raises the Relentless Rage DC by 5 with each use', async () => {
      const { store, sheet, row, use, prompt, flow, spent } = await play(
        'barbarian',
        11,
        null,
        scores({ CON: 10 }),
      );
      expect(actionReady(sheet(), row('relentless-rage'))).toBe(false);
      use('rage');
      flow.cancel();
      const down = () =>
        store.update((past) => ({ ...past, character: { ...past.character, ...drop(past.character) } }));
      down();
      lands([10, 20]);
      use('relentless-rage');
      expect(prompt('result').card.label).toContain('DC 10');
      flow.cancel();
      expect(sheet().character.hp.current).toBe(22);
      expect(spent('relentless-rage')).toBe(1);

      down();
      lands([1, 20]);
      use('relentless-rage');
      expect(prompt('result').card.label).toContain('DC 15');
      expect(sheet().character.hp.current).toBe(0);
      expect(spent('relentless-rage')).toBe(2);
    });

    it('stands an Orc up at 1 hit point once', async () => {
      const { sheet, row, use, store } = await play('fighter', 1, null, drop, 'orc');
      use('orc-relentless-endurance');
      expect(sheet().character.hp.current).toBe(1);
      store.update((past) => ({ ...past, character: { ...past.character, ...drop(past.character) } }));
      expect(actionReady(sheet(), row('orc-relentless-endurance'))).toBe(false);
    });
  });

  describe('a cost paid only when it works', () => {
    it.each([
      [true, 1],
      [false, 0],
    ])('spends Second Wind on Tactical Mind: worked %s', async (worked, uses) => {
      const { use, total, prompt, spent } = await play('fighter', 2);
      lands([7, 10]);
      use('tactical-mind');
      expect(total()).toBe(7);
      prompt('worked').choose(worked);
      expect(spent('second-wind')).toBe(uses);
    });

    it('rolls the Bardic Inspiration die of the level', async () => {
      const { row } = await play('bard', 15, 'college-of-lore');
      expect(row('cutting-words').steps[0].dice).toBe('1d12');
      expect(row('peerless-skill').steps[0].dice).toBe('1d12');
    });
  });

  describe('initiative and rests', () => {
    it.each([
      ['bard', 18, 'bardic-inspiration', 2],
      ['monk', 15, 'focus-points', 4],
      ['druid', 20, 'wild-shape', 1],
    ])('gives a %s uses back on Initiative', async (classSlug, level, pool, left) => {
      const { store, sheet, flow } = await play(classSlug, level, null, scores({ CHA: 20 }));
      const find = () => sheet().resources.find((entry) => entry.ref === srd(pool));
      const drain = (keep: number) =>
        store.update((past) => ({
          ...past,
          resources: past.resources.map((entry) => ({
            ...entry,
            spent: (resourceMax(past, entry) ?? 0) - keep,
          })),
        }));
      const kept = () => {
        const entry = find();
        if (entry === undefined) throw new Error(`no ${pool}`);
        return (resourceMax(sheet(), entry) ?? 0) - entry.spent;
      };
      drain(0);
      flow.initiative();
      flow.cancel();
      expect(kept()).toBe(left);
      drain(left + 1);
      flow.initiative();
      expect(kept()).toBe(left + 1);
    });

    it('inspires a Human after a long rest', async () => {
      const human = await play('fighter', 1, null, () => ({}), 'human');
      human.flow.longRest();
      expect(human.sheet().character.inspiration).toBe(true);
      const dwarf = await play('fighter', 1);
      dwarf.flow.longRest();
      expect(dwarf.sheet().character.inspiration).toBeFalsy();
    });
  });

  describe('Warlock invocations', () => {
    const blade = (...more: string[]): Change => (character) => ({
      ...scores({ STR: 8, DEX: 10, CHA: 18 })(character),
      ...invocations('pact-of-the-blade', ...more)(character),
      items: [
        { item: srd('longsword'), quantity: 1, equipped: true, attuned: false },
        { item: srd('longbow'), quantity: 1, equipped: true, attuned: false },
      ],
    });

    it('attacks with Charisma and the extra attacks with the pact weapon', async () => {
      const { sheet, store } = await play('warlock', 12, null, blade('thirsting-blade', 'devouring-blade'));
      const sword = () => sheet().actions.find((action) => action.owner === srd('longsword'));
      expect(sword()?.attacks ?? 1).toBe(1);
      await store.updateGear((past) => togglePact(past, srd('longsword')));
      expect(sheet().character.items.find((item) => item.item === srd('longsword'))?.pact).toBe(true);
      const pact = sword();
      if (pact === undefined) throw new Error('no longsword');
      expect(rowButtons(sheet(), pact).hit).toBe(4 + 4);
      expect(sword()?.attacks).toBe(3);
    });

    it('casts for free, with False Life at its highest', async () => {
      const { sheet, prompt, flow } = await play('warlock', 2, null, invocations('fiendish-vigor'));
      const cast = sheet().actions.find((action) => action.ref.includes('false-life'));
      if (cast === undefined) throw new Error('no False Life');
      expect(cast.costs).toEqual([]);
      const press = rowPress(sheet(), cast, null);
      if (press === null) throw new Error('no press');
      if ('ask' in press) flow.cast(press.ask);
      else flow.start(press.play);
      if (flow.pending()?.kind === 'onSelf') prompt('onSelf').choose(true);
      expect(sheet().character.hp.temp).toBe(12);
    });

    it("gives Devil's Sight, Witch Sight and the depths their reach", async () => {
      const { sheet } = await play(
        'warlock',
        15,
        null,
        invocations('devils-sight', 'witch-sight', 'gift-of-the-depths'),
      );
      const derived = deriveSheet(sheet());
      expect(derived.senses).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ kind: 'magical_darkness', rangeFeet: 120 }),
          expect.objectContaining({ kind: 'truesight', rangeFeet: 30 }),
        ]),
      );
      expect(derived.speeds).toEqual(
        expect.arrayContaining([expect.objectContaining({ kind: 'swim' })]),
      );
    });

    it('restores every pact slot with Magical Cunning at level 20', async () => {
      const budget = async (level: number) =>
        (await play('warlock', level)).sheet().actions
          .filter((action) => action.slotRestore != null)
          .map((action) => action.slotRestore?.budgetKind);
      expect(await budget(19)).toEqual(['half_max']);
      expect(await budget(20)).toEqual(['all']);
    });
  });

  describe('windows', () => {
    const immunities = (sheet: SheetData) =>
      liveEffects(sheet)
        .flatMap((effect) => effect.conditionModifiers)
        .filter((modifier) => modifier.relation === 'immune')
        .map((modifier) => modifier.condition);

    it('ends Frightened when a level 6 Berserker rages', async () => {
      const { store, sheet, use } = await play('barbarian', 6, 'path-of-the-berserker');
      store.update((past) => ({
        ...past,
        conditions: [
          { condition: 'frightened' } as unknown as SheetData['conditions'][number],
        ],
      }));
      expect(immunities(sheet())).toEqual([]);
      use('rage');
      expect(sheet().conditions).toEqual([]);
      expect(immunities(sheet())).toEqual(['charmed', 'frightened']);
    });

    it('opens Large Form from character level 5', async () => {
      const young = await play('fighter', 4, null, () => ({}), 'goliath');
      expect(young.find('goliath-large-form')).toBeUndefined();
      const grown = await play('fighter', 5, null, () => ({}), 'goliath');
      const walk = () =>
        speedWithEffects(grown.sheet().speed, liveEffects(grown.sheet())) ?? 0;
      const before = walk();
      grown.use('goliath-large-form');
      expect(walk()).toBe(before + 10);
    });

    it('resists and hits harder from the press on Rage', async () => {
      const { use, sheet } = await play('barbarian', 1);
      const resisted = () =>
        liveEffects(sheet()).flatMap((effect) =>
          effect.damageModifiers.map((modifier) => modifier.damageType),
        );
      expect(resisted()).not.toContain('slashing');
      use('rage');
      expect(resisted()).toContain('slashing');
    });

    it('gives an Orc temporary hit points on Adrenaline Rush', async () => {
      const { use, sheet } = await play('fighter', 5, null, () => ({}), 'orc');
      use('orc-adrenaline-rush');
      expect(sheet().character.hp.temp).toBe(3);
    });
  });

  it('keeps the slot when Spell Recall rolls its level', async () => {
    const recall: Change = (character) => ({
      ...scores({ WIS: 16 })(character),
      spells: [{ spell: srd('cure-wounds'), class: srd('cleric'), prepared: true, inSpellbook: false }],
      epicBoons: [{ feat: srd('boon-of-spell-recall'), thresholdXp: null }],
    });
    const { sheet, flow, prompt } = await play('cleric', 19, null, recall);
    const cure = sheet().actions.find((action) => action.ref.includes('cure-wounds'));
    if (cure === undefined) throw new Error('no cure wounds');
    const cast = (die: number) => {
      const press = rowPress(sheet(), cure, null);
      if (press === null) throw new Error('no press');
      if ('ask' in press) flow.cast(press.ask);
      else flow.start(press.play);
      lands([1, 8], [1, 8], [die, 4]);
      prompt('onSelf').choose(true);
      flow.cancel();
      return sheet().spellSlots.find((slot) => slot.slotLevel === 1)?.spent ?? 0;
    };
    expect(cast(1)).toBe(0);
    expect(cast(2)).toBe(1);
  });
});
