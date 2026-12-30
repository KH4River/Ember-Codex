import { randomUUID } from 'node:crypto';

import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

import { APP_URL, closeApp, launchApp, openSheet, saveCharacters } from './app';
import type { RunningApp } from './app';
import { buildE2eCharacters } from './characters';

/** Writing content in the app: a pack made in the form that fills it, records
 *  inside records, copies of installed entries, and what can be deleted. */

let running: RunningApp;
let page: Page;

test.beforeAll(async () => {
  running = await launchApp();
  page = running.page;
});

test.afterAll(async () => {
  await closeApp(running);
});

test.beforeEach(async () => {
  await page.goto(`${APP_URL}/#/creation`);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Create content', level: 1 })).toBeVisible();
});

const form = (): Locator => page.locator('app-entry-form');

async function startNew(kind: string): Promise<void> {
  await page.locator('.library').getByRole('button', { name: 'New' }).click();
  await page.getByRole('menuitem', { name: kind, exact: true }).click();
  await expect(form().getByRole('button', { name: 'Save' })).toBeEnabled();
}

async function addPart(name: string, within: Locator = form()): Promise<void> {
  await within.getByRole('button', { name: 'What does it do?' }).first().click();
  await page.getByRole('menuitem', { name, exact: true }).click();
}

async function pick(field: Locator, option: string): Promise<void> {
  await field.click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

async function openPack(name: string): Promise<void> {
  await pick(page.getByRole('combobox', { name: 'Show' }), name);
}

test('saves a spell into a pack named in the same form', async () => {
  await startNew('Spell');
  await pick(form().getByRole('combobox', { name: 'Save in' }), 'New pack…');
  await form().getByLabel('Pack name').fill('My campaign');
  await form().getByLabel('Name', { exact: true }).fill('Ember Bolt');
  await addPart('Damage');
  await form().getByLabel('Dice', { exact: true }).fill('2d6');
  await form().getByRole('button', { name: 'Save' }).click();
  await expect(form().getByRole('alert')).toContainText('Damage');

  // An empty field's label lies over its input, so the press lands on the label.
  await form().locator('mat-label', { hasText: 'Damage type' }).click();
  await page.getByRole('option', { name: 'Fire', exact: true }).click();
  await form().getByRole('button', { name: 'Save' }).click();

  await expect(form().getByRole('status')).toHaveText('Saved in My campaign.');
  await expect(form().getByRole('heading', { name: 'Edit Ember Bolt' })).toBeVisible();
  await expect(page.locator('.rows').getByRole('button', { name: 'Ember Bolt' })).toBeVisible();
});

test('writes a feature inside a class, and Esc closes the innermost', async () => {
  await startNew('Class');
  await form().getByLabel('Name', { exact: true }).fill('Emberwright');
  await addPart('Features');
  await expect(form().locator('.path')).toContainText('Unnamed');
  await form().getByLabel('Name', { exact: true }).last().fill('Kindle');
  const feature = form().locator('.record-body').first();
  await addPart('Effects', feature);
  await expect(form().locator('.path')).toContainText('Unnamed');
  await feature.getByLabel('Name', { exact: true }).last().fill('Burning');

  await expect(form().locator('.path')).toContainText('Kindle');
  await expect(form().locator('.path')).toContainText('Burning');
  await page.keyboard.press('Escape');
  await expect(form().locator('.path')).not.toContainText('Burning');
  await form().getByRole('button', { name: 'Save' }).click();
  await expect(form().getByRole('status')).toContainText('Saved in');
});

test('copies an installed class whole and fills a table from another', async () => {
  await openPack('System Reference Document 5.2.1');
  await page.getByRole('button', { name: /^Classes/ }).click();
  await page.locator('.rows').getByRole('button', { name: 'Wizard' }).click();
  await expect(page.getByText('Read only. Copy it to make changes.')).toBeVisible();
  await page.locator('.preview').getByRole('button', { name: 'Copy' }).click();

  await expect(form().getByRole('heading', { name: 'Copy of Wizard' })).toBeVisible();
  await form().getByLabel('Name', { exact: true }).first().fill('Ash Wizard');
  await expect(form().getByLabel('Level 5, 3', { exact: true })).toHaveValue('2');
  await pick(form().getByRole('combobox', { name: 'Same as…' }), 'Bard');
  await form().getByRole('button', { name: 'Replace' }).click();
  await form().getByRole('button', { name: 'Save' }).click();

  await expect(form().getByRole('status')).toContainText('Saved in');
});

test('asks before typed work is lost, and deletes what nobody uses', async () => {
  await startNew('Metamagic');
  await form().getByLabel('Name', { exact: true }).fill('Smouldering Spell');
  await page.locator('.library').getByRole('button', { name: 'New' }).click();
  await page.getByRole('menuitem', { name: 'Feat', exact: true }).click();
  await expect(form().getByText('Leave without saving?')).toBeVisible();
  await form().getByRole('button', { name: 'Keep editing' }).click();
  await form().getByRole('button', { name: 'Save' }).click();
  await expect(form().getByRole('status')).toContainText('Saved in');

  await page.locator('.preview').getByRole('button', { name: 'Delete' }).click();
  await page.locator('.preview .ask').getByRole('button', { name: 'Delete' }).click();

  await expect(page.locator('.notice')).toHaveText('Deleted “Smouldering Spell”.');
  await expect(form()).toHaveCount(0);
});

test('makes a pack in the library and edits its details', async () => {
  await page.goto(`${APP_URL}/#/packs`);
  await page.getByRole('button', { name: 'New pack' }).click();
  await page.getByLabel('Pack name').fill('Second pack');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.pack-row', { hasText: 'Second pack' })).toBeVisible();

  await page.locator('.pack-row', { hasText: 'Second pack' }).click();
  await page.getByRole('button', { name: 'Edit details' }).click();
  await page.getByLabel('Version').fill('1.1.0');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.pack-row', { hasText: 'Second pack' })).toContainText('1.1.0');
});

test('makes an item from the sheet, and keeps it while a character has it', async () => {
  const { fighter } = await buildE2eCharacters({ fighter: randomUUID(), wizard: randomUUID() });
  await saveCharacters(page, [fighter]);
  await openSheet(page, fighter, 'inventory');
  await page.getByRole('button', { name: '+ New item' }).click();
  await form().getByLabel('Name', { exact: true }).fill('Ember Lantern');
  await form().getByRole('button', { name: 'Save' }).click();
  await expect(form()).toHaveCount(0);
  await expect(page.getByText('Ember Lantern').first()).toBeVisible();

  await page.goto(`${APP_URL}/#/creation`);
  await page.getByRole('button', { name: /^Items/ }).click();
  await page.locator('.rows').getByRole('button', { name: 'Ember Lantern' }).click();
  await page.locator('.preview').getByRole('button', { name: 'Delete' }).click();
  await page.locator('.preview .ask').getByRole('button', { name: 'Delete' }).click();

  await expect(page.locator('.preview .ask')).toContainText(fighter.name);
  await expect(page.locator('.rows').getByRole('button', { name: 'Ember Lantern' })).toBeVisible();
});

test('brings what was opened into view on a narrow window', async () => {
  await running.app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]!;
    window.unmaximize();
    window.setContentSize(940, 800);
  });
  await page.goto(`${APP_URL}/#/creation`);
  await page.reload();
  await page.getByRole('combobox', { name: 'Show' }).click();
  await page.getByRole('option', { name: 'System Reference Document 5.2.1' }).click();
  await page.getByRole('button', { name: /^Classes/ }).click();
  await page.locator('.rows').getByRole('button', { name: 'Wizard' }).click();
  const copy = page.locator('.preview').getByRole('button', { name: 'Copy' });
  await expect(copy).toBeInViewport();

  await copy.click();
  await expect(page.locator('app-entry-form').getByLabel('Name', { exact: true })).toBeInViewport();
  const top = await page.locator('.middle').evaluate((form) => form.getBoundingClientRect().top);
  expect(top).toBeLessThan(400);
});
