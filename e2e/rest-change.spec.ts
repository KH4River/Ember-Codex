import { randomUUID } from 'node:crypto';

import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

import { closeApp, launchApp, openSheet, saveCharacters } from './app';
import type { RunningApp } from './app';
import { buildCharacterOf } from './characters';
import type { Character } from '../shared/models/Character';

/** 2024 rules: after a Long Rest a Cleric, Druid or Wizard changes any of its
 *  prepared spells, a Paladin or Ranger one, and a Bard, Sorcerer or Warlock
 *  none. Weapon Mastery and the High Elf cantrip change after one too. */

let running: RunningApp;
let page: Page;
const casters: Record<string, Character> = {};

test.beforeAll(async () => {
  running = await launchApp();
  page = running.page;
  for (const classSlug of ['cleric', 'paladin', 'wizard', 'bard']) {
    casters[classSlug] = await buildCharacterOf({
      uuid: randomUUID(),
      name: `E2E ${classSlug}`,
      classSlug,
      speciesSlug: 'human',
    });
  }
  casters['fighter'] = await buildCharacterOf({
    uuid: randomUUID(),
    name: 'E2E fighter',
    classSlug: 'fighter',
    speciesSlug: 'elf',
    variantSlug: 'elven-lineage-high-elf',
  });
  await saveCharacters(page, Object.values(casters));
});

test.afterAll(async () => {
  await closeApp(running);
});

/** The prepared list, which the page draws after the cantrips. */
const PREPARED = 'app-character-creator-spells .spell-level-title ~ .checklist';
const checked = (): Locator =>
  page.locator(`${PREPARED} input[type=checkbox]:checked:not(:disabled)`);
const free = (): Locator =>
  page.locator(`${PREPARED} input[type=checkbox]:not(:checked):not(:disabled)`);

async function openChange(classSlug: string): Promise<void> {
  await openSheet(page, casters[classSlug]!, 'spells');
  await page.getByRole('link', { name: 'Changes after a rest' }).click();
  await expect(page.getByRole('heading', { name: 'Changes after a rest' })).toBeVisible();
  await expect(checked().first()).toBeVisible();
}

/** The prepared count beside the list. It redraws after every pick, and a
 *  second pick in the same frame would start from the count before it. */
const counter = (): Locator => page.locator('app-character-creator-spells .count').last();

async function uncheckFirst(): Promise<string> {
  const row = checked().first();
  const name = (await row.getAttribute('aria-label')) ?? '';
  expect(name).not.toBe('');
  const before = await counter().innerText();
  await row.uncheck({ force: true });
  await expect(counter()).not.toHaveText(before);
  return name;
}

/** Prepares the first spell on offer that was not just given up. */
async function checkAnother(given: string[]): Promise<string> {
  const names = await free().evaluateAll((rows) =>
    rows.map((row) => row.getAttribute('aria-label') ?? ''),
  );
  const next = names.find((name) => name !== '' && !given.includes(name)) ?? '';
  expect(next).not.toBe('');
  await page.getByRole('checkbox', { name: next, exact: true }).check({ force: true });
  return next;
}

test('a Cleric changes more than one prepared spell', async () => {
  await openChange('cleric');
  const save = page.getByRole('button', { name: 'Save changes' });
  await expect(save).toBeDisabled();
  const first = await uncheckFirst();
  const second = await uncheckFirst();
  const next = await checkAnother([first, second]);
  await save.click();

  await expect(page).toHaveURL(/\/sheet\?view=spells/);
  await expect(page.getByText(next, { exact: true }).first()).toBeVisible();
  for (const name of [first, second]) {
    await expect(page.getByText(name, { exact: true })).toHaveCount(0);
  }
});

test('a Paladin changes one, and can take it back', async () => {
  await openChange('paladin');
  await expect(page.getByText(/can replace one prepared spell/)).toBeVisible();
  const before = await checked().count();
  expect(before).toBeGreaterThan(1);
  const given = await uncheckFirst();
  await expect(checked()).toHaveCount(0);
  await page.getByRole('checkbox', { name: given, exact: true }).check({ force: true });
  await expect(checked()).toHaveCount(before);
});

test('a Wizard prepares from the spellbook and keeps the book', async () => {
  await openChange('wizard');
  const given = await uncheckFirst();
  await page.screenshot({ path: 'test-results/rest-change-wizard.png' });
  await checkAnother([given]);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL(/\/sheet\?view=spells/);

  await openChange('wizard');
  const old = page.getByRole('checkbox', { name: given, exact: true });
  await expect(old).not.toBeChecked();
  await expect(old).toBeVisible();
});

test('a sheet change made just before is still there after the spells are saved', async () => {
  await openSheet(page, casters['cleric']!, 'features');
  await page.getByLabel('Experience points to add or remove').fill('120');
  await page.getByRole('button', { name: 'Add XP' }).click();
  await page.getByRole('button', { name: /^Spells/ }).first().click();
  await page.getByRole('link', { name: 'Changes after a rest' }).click();
  await expect(checked().first()).toBeVisible();
  await uncheckFirst();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL(/\/sheet\?view=spells/);
  await openSheet(page, casters['cleric']!, 'features');
  await expect(page.getByText('180 XP to level 2.')).toBeVisible();
});

test('a Bard changes a spell only on gaining a level', async () => {
  await openSheet(page, casters['bard']!, 'spells');
  await expect(page.getByRole('link', { name: 'Changes after a rest' })).toHaveCount(0);
});

test('a High Elf Fighter changes one mastery and the cantrip after the rest', async () => {
  await openSheet(page, casters['fighter']!, 'features');
  await page.getByRole('button', { name: 'Long rest' }).click();
  await expect(page.getByText('After this rest you can change some of your choices.')).toBeVisible();
  await page.getByRole('button', { name: 'Take the long rest' }).click();
  await page.screenshot({ path: 'test-results/rest-change-notice.png' });
  await page.locator('.notice').getByRole('link', { name: 'Changes after a rest' }).click();

  const masteries = page.locator('app-character-creator-grants select');
  await expect(masteries).toHaveCount(3);
  const options = await masteries.first().locator('option').evaluateAll((rows) =>
    rows.map((row) => (row as HTMLOptionElement).value),
  );
  const held = await masteries.evaluateAll((rows) =>
    rows.map((row) => (row as HTMLSelectElement).value),
  );
  expect(held).not.toContain('');
  const next = options.find((ref) => ref !== '' && !held.includes(ref))!;
  await masteries.first().selectOption(next);
  await expect(masteries.nth(1)).toBeDisabled();
  await expect(masteries.first()).toBeEnabled();
  await expect(masteries.nth(1)).toHaveValue(held[1]!);

  await page.getByRole('combobox', { name: 'Cantrip' }).click();
  await page.getByRole('option', { name: 'Fire Bolt' }).click();
  await expect(page.getByRole('option', { name: 'Fire Bolt' })).toHaveCount(0);
  await page.screenshot({ path: 'test-results/rest-change-fighter.png' });
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL(/\/sheet/);
  await openSheet(page, casters['fighter']!, 'spells');
  await expect(page.getByText('Fire Bolt', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Prestidigitation', { exact: true })).toHaveCount(0);
});
