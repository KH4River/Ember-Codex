import { randomUUID } from 'node:crypto';

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

import { APP_URL, closeApp, launchApp, openSheet, saveCharacters } from './app';
import type { RunningApp } from './app';
import { buildCharacterOf } from './characters';
import type { Character } from '../shared/models/Character';

/** The experience card of the sheet and the XP field of the rules tab. The
 *  table is the 2024 Character Advancement table: 300 XP is level 2. */

let running: RunningApp;
let page: Page;
let rookie: Character;
let ready: Character;
let milestone: Character;

test.beforeAll(async () => {
  running = await launchApp();
  page = running.page;
  const base = await buildCharacterOf({
    uuid: randomUUID(),
    name: 'E2E Rookie',
    classSlug: 'fighter',
    speciesSlug: 'human',
  });
  rookie = { ...base, experiencePoints: 100 };
  ready = { ...base, uuid: randomUUID(), name: 'E2E Ready', experiencePoints: 300 };
  milestone = { ...base, uuid: randomUUID(), name: 'E2E Milestone', experiencePoints: null };
  await saveCharacters(page, [rookie, ready, milestone]);
});

test.afterAll(async () => {
  await closeApp(running);
});

test('the sheet says how much XP is missing for the next level', async () => {
  await openSheet(page, rookie, 'features');
  await expect(page.getByText('200 XP to level 2.')).toBeVisible();
  await expect(page.getByText('Enough XP for level 2')).toHaveCount(0);
});

test('XP is added and removed on the sheet, and stays after a reload', async () => {
  await openSheet(page, rookie, 'features');
  const amount = page.getByLabel('Experience points to add or remove');
  await amount.fill('250');
  await page.getByRole('button', { name: 'Add XP' }).click();
  await expect(page.getByText('Enough XP for level 2', { exact: false })).toBeVisible();
  await page.screenshot({ path: 'test-results/xp-card.png', fullPage: true });

  await amount.fill('100');
  await page.getByRole('button', { name: 'Remove XP' }).click();
  await expect(page.getByText('50 XP to level 2.')).toBeVisible();
  await expect(amount).toHaveValue('');

  await openSheet(page, rookie, 'spells');
  await openSheet(page, rookie, 'features');
  await expect(page.getByText('50 XP to level 2.')).toBeVisible();

  await amount.fill('150');
  await page.getByRole('button', { name: 'Remove XP' }).click();
  await expect(page.getByText('200 XP to level 2.')).toBeVisible();
  // Leave the sheet inside the app, so its last change is written.
  await page.getByRole('link', { name: 'Edit', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/character/${rookie.uuid}`));
});

test('the sheet says when the XP reaches the next level and still offers Level up', async () => {
  await openSheet(page, ready, 'features');
  await expect(
    page.getByText('Enough XP for level 2. Level up when your table does.'),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Level up' })).toBeVisible();
});

test('milestone levelling shows no XP notice and Level up stays available', async () => {
  await openSheet(page, milestone, 'features');
  await expect(page.getByText('Milestone levelling')).toBeVisible();
  await expect(page.getByText(/XP to level|Enough XP/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add XP' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Level up' })).toBeVisible();
});

test('the rules tab names the level an entered XP total implies', async () => {
  await page.goto(`${APP_URL}/#/character/${rookie.uuid}`);
  await page.reload();
  await page.getByRole('button', { name: /Rules/ }).first().click();
  const field = page.getByLabel('Experience points');
  await expect(field).toHaveValue('100');
  await field.fill('2700');
  await field.press('Tab');
  await expect(page.getByText('This total is level 4. 3800 XP to level 5.')).toBeVisible();
});
