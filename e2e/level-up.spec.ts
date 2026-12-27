import { randomUUID } from 'node:crypto';

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

import { APP_URL, closeApp, launchApp, saveCharacters } from './app';
import type { RunningApp } from './app';
import { buildCharacterOf } from './characters';

/** A level asks for the picks its features open, and the sheet keeps them. */

let running: RunningApp;
let page: Page;

test.beforeAll(async () => {
  running = await launchApp();
  page = running.page;
});

test.afterAll(async () => {
  await closeApp(running);
});

test('a Bard gaining level 2 picks Expertise before it can save', async () => {
  const bard = await buildCharacterOf({
    uuid: randomUUID(),
    name: 'E2E level',
    classSlug: 'bard',
    speciesSlug: 'human',
  });
  await saveCharacters(page, [bard]);
  await page.goto(`${APP_URL}/#/characters/${bard.uuid}/level-up`);
  await page.reload();
  await page.locator('.step-list').getByRole('button', { name: 'Feature choices' }).first().click();
  const picker = page.locator('app-character-creator-feature-choices');
  await expect(picker.getByText('0 of 2 chosen')).toBeVisible();
  const review = page.getByRole('button', { name: 'Review level up' });
  await expect(review).toBeDisabled();
  await page.screenshot({ path: 'test-results/level-up-choices.png' });

  const boxes = picker.getByRole('checkbox');
  await boxes.nth(0).check({ force: true });
  await expect(picker.getByText('1 of 2 chosen')).toBeVisible();
  await boxes.nth(1).check({ force: true });
  await expect(picker.getByText('2 of 2 chosen')).toBeVisible();
  await page.screenshot({ path: 'test-results/level-up-picked.png' });

  await page.locator('.step-list').getByRole('button', { name: 'Spells' }).first().click();
  await expect(page.getByRole('heading', { name: 'Prepared spells' })).toBeVisible();
  await page
    .locator('app-character-creator-spells input[type=checkbox]:not(:checked):not(:disabled)')
    .last()
    .check({ force: true });
  await expect(review).toBeEnabled();
});
