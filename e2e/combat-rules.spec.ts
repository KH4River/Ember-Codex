import { randomUUID } from 'node:crypto';

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

import type { Character } from '../shared/models/Character';
import { closeApp, launchApp, openSheet, patchSheet, saveCharacters } from './app';
import type { RunningApp } from './app';
import { buildCharacterOf } from './characters';

/** The 2024 combat rules as a player meets them on the desktop sheet: rests,
 *  death saves, exhaustion and concentration. Starting states are seeded through
 *  the preload bridge, as the sheet itself would save them. */

const SRD = 'srd-5.2.1';
const EXHAUSTION = { condition: 'exhaustion', remainingRounds: null };
const BLESS = {
  spell: null,
  feature: null,
  item: null,
  name: 'Bless',
  startedRound: 0,
  durationKind: 'time' as const,
  remaining: null,
  note: null,
};

test.describe.configure({ mode: 'serial' });

let running: RunningApp;
let page: Page;
let multiclass: Character;
let fighter: Character;

test.beforeAll(async () => {
  const base = await buildCharacterOf({
    uuid: randomUUID(),
    name: 'E2E Rules Base',
    classSlug: 'fighter',
    speciesSlug: 'human',
  });
  multiclass = {
    ...base,
    uuid: randomUUID(),
    name: 'E2E Multiclass Rest',
    classes: [
      { class: `${SRD}/fighter`, level: 3, subclass: null },
      { class: `${SRD}/wizard`, level: 2, subclass: null },
    ],
    hp: { max: 60, current: 5, temp: 0 },
  };
  fighter = { ...base, name: 'E2E Rules Fighter', hp: { max: 200, current: 200, temp: 0 } };

  running = await launchApp();
  page = running.page;
  await saveCharacters(page, [multiclass, fighter]);
  await patchSheet(page, multiclass.uuid, {
    conditions: [{ ...EXHAUSTION, severity: 2 }],
  });
});

test.afterAll(async () => {
  await closeApp(running);
});

async function currentHp(): Promise<number> {
  return Number(await page.locator('.hp-value').first().innerText());
}

/** A roll covers the sheet until it is dismissed. */
async function dismissRoll(): Promise<void> {
  await expect(page.locator('.roll-layer')).toBeVisible();
  await expect(page.locator('.roll-layer.rolling')).toHaveCount(0);
  await page.mouse.click(5, 5);
  await expect(page.locator('.roll-layer')).toHaveCount(0);
}

async function takeDamage(amount: number): Promise<void> {
  await page.getByLabel('Damage or healing amount').fill(String(amount));
  await page.getByRole('button', { name: 'Take damage' }).click();
}

async function savedSheet(uuid: string) {
  return page.evaluate(async (id: string) => {
    const bridge = (
      window as unknown as {
        electronAPI: {
          database: {
            loadSheet(uuid: string): Promise<{
              combat: { deathSaveSuccesses: number; deathSaveFailures: number };
            } | null>;
          };
        };
      }
    ).electronAPI;
    return (await bridge.database.loadSheet(id))?.combat ?? null;
  }, uuid);
}

/** The sheet saves after a change, a moment later. */
async function expectSavedFailures(uuid: string, failures: number): Promise<void> {
  await expect.poll(async () => (await savedSheet(uuid))?.deathSaveFailures).toBe(failures);
}

async function openDeathSaves(hp: number, failures: number): Promise<Character> {
  const downed: Character = {
    ...fighter,
    uuid: randomUUID(),
    name: 'E2E Downed Fighter',
    hp: { max: 20, current: hp, temp: 0 },
  };
  await saveCharacters(page, [downed]);
  await patchSheet(page, downed.uuid, {
    combat: { round: 0, turn: 0, active: false, deathSaveSuccesses: 0, deathSaveFailures: failures },
  });
  await openSheet(page, downed, 'overview');
  return downed;
}

// 2024 Rules Glossary, Short Rest: "For each Hit Point Die you spend in this way,
// roll the die and add your Constitution modifier to it. You regain Hit Points
// equal to the total (minimum of 1 Hit Point)." Hit Point Dice are tracked by
// size, so a Fighter 3 / Wizard 2 has three d10 and two d6.
test('a short rest spends the chosen d10 and d6 dice, the counts drop and each die heals at least 1', async () => {
  await openSheet(page, multiclass, 'overview');
  expect(await currentHp()).toBe(5);

  await page.getByRole('button', { name: 'Short rest' }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Hit dice d10 (3/3)')).toBeVisible();
  await expect(dialog.getByText('Hit dice d6 (2/2)')).toBeVisible();

  await dialog.getByLabel(/Hit dice d10/).fill('2');
  await dialog.getByLabel(/Hit dice d6/).fill('1');
  await dialog.getByRole('button', { name: 'Roll and rest' }).click();
  await expect(dialog).toBeHidden();
  await dismissRoll();

  const healed = (await currentHp()) - 5;
  expect(healed).toBeGreaterThanOrEqual(3);

  await page.getByRole('button', { name: 'Short rest' }).first().click();
  await expect(dialog.getByText('Hit dice d10 (1/3)')).toBeVisible();
  await expect(dialog.getByText('Hit dice d6 (1/2)')).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
});

// 2024 Rules Glossary, Long Rest: "Regain All HP. You regain all lost Hit Points
// and all spent Hit Point Dice." / "Exhaustion Reduced. If you have the
// Exhaustion condition, its level decreases by 1."
test('a long rest restores every hit die and lowers exhaustion by one level', async () => {
  await openSheet(page, multiclass, 'overview');
  await expect(page.locator('.condition-name', { hasText: 'Exhaustion 2' })).toBeVisible();

  await page.getByRole('button', { name: 'Long rest' }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Take the long rest' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();

  await expect(page.locator('.condition-name', { hasText: 'Exhaustion 1' })).toBeVisible();
  expect(await currentHp()).toBe(60);

  await page.getByRole('button', { name: 'Short rest' }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Hit dice d10 (3/3)')).toBeVisible();
  await expect(dialog.getByText('Hit dice d6 (2/2)')).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
});

// 2024 Rules Glossary, Hit Points: "Damage at 0 Hit Points. If you take any damage
// while you have 0 Hit Points, you suffer a Death Saving Throw failure."
test('damage at 0 hit points is one death save failure', async () => {
  const downed = await openDeathSaves(0, 0);
  const group = page.getByRole('group', { name: /^Death saves:/ });
  await expect(group).toHaveAttribute('aria-label', 'Death saves: 0 successes, 0 failures');

  await takeDamage(3);

  await expect(group).toHaveAttribute('aria-label', 'Death saves: 0 successes, 1 failures');
  await expectSavedFailures(downed.uuid, 1);
});

// 2024 Playing the Game, Damage at 0 Hit Points: "If the damage is from a Critical Hit,
// you suffer two failures instead." The app cannot know a hit was critical, so the
// player adds the second failure by hand with the death save controls.
test('a failed death save can be added and taken back by hand', async () => {
  const downed = await openDeathSaves(0, 0);
  const group = page.getByRole('group', { name: /^Death saves:/ });

  await takeDamage(3);
  await page.getByRole('button', { name: 'Record a death save failure' }).click();
  await expect(group).toHaveAttribute('aria-label', 'Death saves: 0 successes, 2 failures');
  await expectSavedFailures(downed.uuid, 2);

  await page.getByRole('button', { name: 'Remove a death save failure' }).click();
  await expectSavedFailures(downed.uuid, 1);
});

// 2024 Rules Glossary, Hit Points: "If the damage equals or exceeds your Hit Point
// maximum, you die."
test('damage equal to the hit point maximum at 0 hit points kills', async () => {
  const downed = await openDeathSaves(0, 0);

  await takeDamage(20);

  await expect(page.getByRole('group', { name: /^Death saves:/ })).toHaveAttribute(
    'aria-label',
    'Death saves: 0 successes, 3 failures',
  );
  await expect(page.locator('.death-saves .pill')).toHaveText('Dead');
  await expectSavedFailures(downed.uuid, 3);
});

// 2024 Rules Glossary, Hit Points: "The number of both is reset to zero when you
// regain any Hit Points or become Stable."
test('healing from 0 hit points resets the death saves', async () => {
  const downed = await openDeathSaves(0, 2);
  await expect(page.getByRole('group', { name: /^Death saves:/ })).toHaveAttribute(
    'aria-label',
    'Death saves: 0 successes, 2 failures',
  );

  await page.getByLabel('Damage or healing amount').fill('5');
  await page.getByRole('button', { name: 'Heal', exact: true }).click();

  await expect(page.getByRole('group', { name: /^Death saves:/ })).toHaveCount(0);
  expect(await currentHp()).toBe(5);
  await expectSavedFailures(downed.uuid, 0);
});

// 2024 Rules Glossary, Exhaustion: "Your Speed is reduced by a number of feet equal
// to 5 times your Exhaustion level."
test('three levels of exhaustion take 15 feet off a Speed of 30', async () => {
  await patchSheet(page, fighter.uuid, { conditions: [{ ...EXHAUSTION, severity: 3 }] });
  await openSheet(page, fighter, 'overview');

  await expect(page.locator('.condition-name', { hasText: 'Exhaustion 3' })).toBeVisible();
  await expect(page.locator('.stat').filter({ hasText: 'SPEED' })).toContainText('15 ft');
});

// 2024 Rules Glossary, D20 Tests / Exhaustion: "the roll is reduced by 2 times your
// Exhaustion level." Math.random is fixed so the same die lands both times.
test('each level of exhaustion takes 2 off a d20 roll', async () => {
  await page.evaluate(() => {
    Math.random = () => 0.5;
  });
  async function rollInitiative(): Promise<number> {
    await page.getByRole('button', { name: 'Roll initiative' }).click();
    await expect(page.locator('.roll-layer')).toBeVisible();
    const total = Number(await page.locator('.log-total').first().innerText());
    await dismissRoll();
    return total;
  }

  await patchSheet(page, fighter.uuid, { conditions: [] });
  await openSheet(page, fighter, 'overview');
  await page.evaluate(() => {
    Math.random = () => 0.5;
  });
  const clear = await rollInitiative();

  await patchSheet(page, fighter.uuid, { conditions: [{ ...EXHAUSTION, severity: 3 }] });
  await openSheet(page, fighter, 'overview');
  await page.evaluate(() => {
    Math.random = () => 0.5;
  });
  const tired = await rollInitiative();

  expect(clear - tired).toBe(6);
});

// 2024 Rules Glossary, Exhaustion: "You die if your Exhaustion level is 6." Adding
// the sixth level is what records the death (three failures), and the desktop sheet
// cannot add a level, so the row is seeded as the add would leave it.
test('the sixth level of exhaustion is death', async () => {
  const doomed: Character = { ...fighter, uuid: randomUUID(), name: 'E2E Exhausted Fighter' };
  await saveCharacters(page, [doomed]);
  await patchSheet(page, doomed.uuid, {
    conditions: [{ ...EXHAUSTION, severity: 6 }],
    combat: { round: 0, turn: 0, active: false, deathSaveSuccesses: 0, deathSaveFailures: 3 },
  });
  await openSheet(page, doomed, 'overview');

  await expect(page.locator('.condition-name', { hasText: 'Exhaustion 6' })).toBeVisible();
  await expect(page.locator('.death-saves .pill')).toHaveText('Dead');
});

// 2024 Rules Glossary, Concentration: "Incapacitated or Dead. Your Concentration
// ends if you have the Incapacitated condition or you die."
test('a condition that includes Incapacitated ends concentration', async () => {
  const caster: Character = { ...fighter, uuid: randomUUID(), name: 'E2E Stunned Caster' };
  await saveCharacters(page, [caster]);
  await patchSheet(page, caster.uuid, { concentration: BLESS });
  await openSheet(page, caster, 'overview');
  await expect(page.locator('.rail-concentration')).toContainText('Bless');

  await page.getByLabel('Add condition').selectOption({ label: 'Stunned' });
  await page.getByRole('button', { name: 'Add condition' }).click();

  await expect(page.locator('.rail-concentration')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Remove Stunned' })).toBeVisible();
  await page.getByRole('button', { name: 'Remove Stunned' }).click();
  await expect(page.getByRole('button', { name: 'Remove Stunned' })).toHaveCount(0);
});

// 2024 Rules Glossary, Exhaustion: "Each time you receive it, you gain 1 Exhaustion
// level." Each press of Add on Exhaustion is one level; Remove takes one off.
test('adding exhaustion twice gives level 2 and removing it lowers one level', async () => {
  const tired: Character = { ...fighter, uuid: randomUUID(), name: 'E2E Tired Fighter' };
  await saveCharacters(page, [tired]);
  await openSheet(page, tired, 'overview');

  const add = page.getByRole('button', { name: 'Add condition' });
  await page.getByLabel('Add condition').selectOption('exhaustion');
  await add.click();
  await page.getByLabel('Add condition').selectOption('exhaustion');
  await add.click();
  await expect(page.locator('.condition-name', { hasText: 'Exhaustion 2' })).toBeVisible();

  await page.getByRole('button', { name: 'Remove Exhaustion 2' }).click();
  await expect(page.locator('.condition-name', { hasText: 'Exhaustion 1' })).toBeVisible();
});

// The same rule from the other side: dropping to 0 Hit Points leaves the character
// Unconscious, which ends Concentration.
test('dropping to 0 hit points ends concentration', async () => {
  const caster: Character = {
    ...fighter,
    uuid: randomUUID(),
    name: 'E2E Concentrating Fighter',
    hp: { max: 20, current: 8, temp: 0 },
  };
  await saveCharacters(page, [caster]);
  await patchSheet(page, caster.uuid, { concentration: BLESS });
  await openSheet(page, caster, 'overview');
  await expect(page.locator('.rail-concentration')).toContainText('Bless');

  await takeDamage(8);

  await expect(page.locator('.rail-concentration')).toHaveCount(0);
});

// 2024 Rules Glossary, Concentration: "The DC equals 10 or half the damage taken
// (round down), whichever number is higher, up to a maximum DC of 30."
for (const [damage, dc] of [
  [5, 10],
  [30, 15],
  [90, 30],
] as const) {
  test(`${damage} damage while concentrating asks for a DC ${dc} Constitution save`, async () => {
    const caster: Character = { ...fighter, uuid: randomUUID(), name: `E2E Concentrating ${damage}` };
    await saveCharacters(page, [caster]);
    await patchSheet(page, caster.uuid, { concentration: BLESS });
    await openSheet(page, caster, 'overview');

    await takeDamage(damage);

    await expect(page.getByRole('dialog', { name: 'Roll the save' })).toContainText(
      `Make a DC ${dc} Constitution save`,
    );
  });
}

// 2024 Monk, Martial Arts, Dexterous Attacks: "You can use your Dexterity modifier
// instead of your Strength modifier for the attack and damage rolls of your Unarmed
// Strikes and Monk weapons."
test('a Monk strikes unarmed with Dexterity and the Martial Arts die', async () => {
  const monk = await buildCharacterOf({
    uuid: randomUUID(),
    name: 'E2E Monk',
    classSlug: 'monk',
    speciesSlug: 'human',
  });
  const abilities = monk.abilities.map((entry) => {
    if (entry.ability === 'STR') return { ...entry, base: 8 };
    if (entry.ability === 'DEX') return { ...entry, base: 18 };
    return entry;
  });
  await saveCharacters(page, [{ ...monk, abilities, backgroundAsi: [], items: [] }]);
  await openSheet(page, monk, 'actions');

  const unarmed = page.locator('.action-row').filter({ hasText: 'Unarmed Strike' }).first();
  await expect(unarmed).toContainText('+6');
  await expect(unarmed).toContainText(/1d6\s*\+\s*4/);
});

// 2024 Nick: "When you make the extra attack of the Light property, you can make it as
// part of the Attack action instead of as a Bonus Action."
test('the off-hand attack shows the Nick mastery of its weapon', async () => {
  const scimitar = `${SRD}/scimitar`;
  const duelist: Character = {
    ...fighter,
    uuid: randomUUID(),
    name: 'E2E Duelist',
    items: [`${SRD}/shortsword`, scimitar].map((item) => ({
      item,
      quantity: 1,
      equipped: true,
      attuned: false,
    })),
    grantPicks: [
      { class: `${SRD}/fighter`, level: 1, kind: 'weapon_mastery', pickNo: 1, feat: null, item: scimitar },
    ],
  };
  await saveCharacters(page, [duelist]);
  await openSheet(page, duelist, 'actions');

  await page.getByRole('button', { name: 'Scimitar (off-hand)' }).click();
  await expect(page.locator('body')).toContainText('Nick: The extra Light attack');
});
