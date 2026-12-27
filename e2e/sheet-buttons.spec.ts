import { randomUUID } from 'node:crypto';

import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

import { closeApp, launchApp, openSheet, saveCharacters } from './app';
import type { RunningApp } from './app';
import { buildCharacterOf } from './characters';

/** 2024 rules that need the player to say when, and the sheet to roll and pay. */

const srd = (slug: string): string => `srd-5.2.1/${slug}`;

let running: RunningApp;
let page: Page;

test.beforeAll(async () => {
  running = await launchApp();
  page = running.page;
});

test.afterAll(async () => {
  await closeApp(running);
});

const row = (name: string): Locator =>
  page.locator('tr.action-row').filter({ has: page.getByText(name, { exact: true }) });

const use = (name: string): Locator => row(name).getByRole('button', { name: 'Use', exact: true });

/** The roll layer covers the page until it is put away. */
async function closeRoll(): Promise<void> {
  await expect(page.locator('.roll-layer')).toBeVisible();
  await expect(page.locator('.roll-layer.rolling')).toHaveCount(0);
  await page.mouse.click(5, 5);
  await expect(page.locator('.roll-layer')).toHaveCount(0);
}

test('a Fighter pays for Tactical Mind only when it works', async () => {
  const built = await buildCharacterOf({
    uuid: randomUUID(),
    name: 'E2E tactical mind',
    classSlug: 'fighter',
    speciesSlug: 'orc',
  });
  const fighter = {
    ...built,
    classes: [{ ...built.classes[0], level: 2 }],
  };
  await saveCharacters(page, [fighter]);
  await openSheet(page, fighter, 'actions');
  const spent = row('Tactical Mind').locator('.use-pip.used');
  await expect(spent).toHaveCount(0);

  await use('Tactical Mind').click();
  await page.screenshot({ path: 'test-results/tactical-mind-roll.png' });
  await closeRoll();
  await expect(page.getByRole('dialog', { name: 'Did it work?' })).toBeVisible();
  await page.screenshot({ path: 'test-results/worked-prompt.png' });
  await page.getByRole('button', { name: 'Still failed' }).click();
  await expect(spent).toHaveCount(0);

  await use('Tactical Mind').click();
  await closeRoll();
  await page.getByRole('button', { name: 'It worked' }).click();
  await expect(spent).toHaveCount(1);
});

test('an Orc stands up at 1 hit point, once', async () => {
  const built = await buildCharacterOf({
    uuid: randomUUID(),
    name: 'E2E endurance',
    classSlug: 'fighter',
    speciesSlug: 'orc',
  });
  const orc = { ...built, hp: { ...built.hp, current: 0 } };
  await saveCharacters(page, [orc]);
  await openSheet(page, orc, 'actions');
  await expect(use('Second Wind')).toBeDisabled();
  await page.screenshot({ path: 'test-results/down-buttons.png', fullPage: true });
  await use('Relentless Endurance').click();
  await closeRoll();
  await expect(use('Second Wind')).toBeEnabled();
  await expect(use('Relentless Endurance')).toBeDisabled();
});

test('a Berserker opens Frenzy with a Rage', async () => {
  const built = await buildCharacterOf({
    uuid: randomUUID(),
    name: 'E2E frenzy',
    classSlug: 'barbarian',
    speciesSlug: 'dwarf',
  });
  const barbarian = {
    ...built,
    classes: [{ ...built.classes[0], level: 3, subclass: srd('path-of-the-berserker') }],
  };
  await saveCharacters(page, [barbarian]);
  await openSheet(page, barbarian, 'actions');
  const frenzy = row('Frenzy').getByRole('button', { name: '2d6' });
  await expect(frenzy).toBeDisabled();
  await expect(row('Frenzy')).toContainText('only with Rage active');
  await use('Rage').click();
  await expect(frenzy).toBeEnabled();
  await expect(page.getByText('Applied: Rage')).toBeVisible();
  await page.screenshot({ path: 'test-results/barbarian-buttons.png', fullPage: true });
});

test('a Cleric picks what Divine Spark deals and heals someone else', async () => {
  const cleric = await buildCharacterOf({
    uuid: randomUUID(),
    name: 'E2E divine spark',
    classSlug: 'cleric',
    speciesSlug: 'human',
    level: 2,
  });
  const hurt = { ...cleric, hp: { max: 20, current: 5, temp: 0 } };
  await saveCharacters(page, [hurt]);
  await openSheet(page, hurt, 'actions');
  await row('Divine Spark').getByRole('button', { name: /^1d8\+/ }).click();
  await expect(page.getByRole('dialog', { name: 'Damage type' })).toBeVisible();
  await page.screenshot({ path: 'test-results/damage-type.png' });
  await page.getByRole('button', { name: 'Necrotic', exact: true }).click();
  await closeRoll();

  await use('Divine Spark (healing)').click();
  await closeRoll();
  await expect(page.locator('.hp-value').first()).toHaveText('5');
});

test('a Warlock binds a pact weapon and attacks with Charisma', async () => {
  const built = await buildCharacterOf({
    uuid: randomUUID(),
    name: 'E2E pact weapon',
    classSlug: 'warlock',
    speciesSlug: 'human',
  });
  const base = { STR: 8, DEX: 10, CON: 12, INT: 10, WIS: 10, CHA: 18 };
  const warlock = {
    ...built,
    classes: [{ ...built.classes[0], level: 5 }],
    abilities: built.abilities.map((entry) => ({ ...entry, base: base[entry.ability] })),
    backgroundAsi: [],
    invocations: [srd('pact-of-the-blade'), srd('thirsting-blade'), srd('eldritch-smite')],
    items: [{ item: srd('longsword'), quantity: 1, equipped: true, attuned: false }],
  };
  await saveCharacters(page, [warlock]);
  await openSheet(page, warlock, 'actions');
  await expect(row('Longsword').locator('.hit-cell')).toContainText('-1');

  await page.locator('.view-switch').getByText('Inventory').click();
  await page.getByRole('button', { name: 'Bind pact' }).click();
  await expect(page.getByRole('button', { name: 'End pact' })).toBeVisible();
  await page.screenshot({ path: 'test-results/pact-inventory.png', fullPage: true });

  await page.locator('.view-switch').getByText('Actions').click();
  await expect(row('Longsword').locator('.hit-cell')).toContainText('+7');
  await expect(row('Longsword')).toContainText('Attacks per action: 2');
  await expect(use('Eldritch Smite')).toBeEnabled();
  await page.screenshot({ path: 'test-results/pact-actions.png', fullPage: true });
});
