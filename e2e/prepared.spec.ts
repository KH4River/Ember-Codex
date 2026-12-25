import { randomUUID } from 'node:crypto';

import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

import { closeApp, launchApp, openSheet, saveCharacters } from './app';
import type { RunningApp } from './app';
import { buildCharacterOf } from './characters';
import type { Character } from '../shared/models/Character';

/** 2024 Spell Preparation by Class: a Cleric, Druid or Wizard changes any of
 *  its prepared spells after a Long Rest, a Paladin or Ranger one, and a Bard,
 *  Sorcerer or Warlock one on gaining a level. */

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
  await saveCharacters(page, Object.values(casters));
});

test.afterAll(async () => {
  await closeApp(running);
});

const checked = (): Locator =>
  page.locator('app-character-creator-spells input[type=checkbox]:checked:not(:disabled)');
const free = (): Locator =>
  page.locator('app-character-creator-spells input[type=checkbox]:not(:checked):not(:disabled)');

async function openChange(classSlug: string): Promise<void> {
  await openSheet(page, casters[classSlug]!, 'spells');
  await page.getByRole('link', { name: 'Change prepared spells' }).click();
  await expect(page.getByRole('heading', { name: 'Change prepared spells' })).toBeVisible();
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
  const save = page.getByRole('button', { name: 'Save spells' });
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
  await page.screenshot({ path: 'test-results/prepared-wizard.png' });
  await checkAnother([given]);
  await page.getByRole('button', { name: 'Save spells' }).click();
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
  await page.getByRole('link', { name: 'Change prepared spells' }).click();
  await expect(checked().first()).toBeVisible();
  await uncheckFirst();
  await page.getByRole('button', { name: 'Save spells' }).click();
  await expect(page).toHaveURL(/\/sheet\?view=spells/);
  await openSheet(page, casters['cleric']!, 'features');
  await expect(page.getByText('180 XP to level 2.')).toBeVisible();
});

test('a Bard changes a spell only on gaining a level', async () => {
  await openSheet(page, casters['bard']!, 'spells');
  await expect(page.getByRole('link', { name: 'Change prepared spells' })).toHaveCount(0);
});

test('the Long Rest says prepared spells can change', async () => {
  await openSheet(page, casters['cleric']!, 'spells');
  await page.screenshot({ path: 'test-results/prepared-link.png' });
  await page.getByRole('button', { name: 'Long rest' }).click();
  await expect(page.getByText('After this rest you can change your prepared spells.')).toBeVisible();
});
