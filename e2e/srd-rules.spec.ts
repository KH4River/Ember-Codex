import { randomUUID } from 'node:crypto';

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

import { APP_URL, closeApp, launchApp, openSheet, saveCharacters } from './app';
import type { RunningApp } from './app';
import { buildCharacterOf } from './characters';

/** Rules the pack states in fields, seen on the desktop screens. */

let running: RunningApp;
let page: Page;

test.describe.configure({ mode: 'default' });

test.beforeAll(async () => {
  running = await launchApp();
  page = running.page;
});

test.afterAll(async () => {
  await closeApp(running);
});

const srd = (slug: string) => `srd-5.2.1/${slug}`;

// "While you're wearing Light, Medium, or Heavy armor, you gain a +1 bonus to
// Armor Class."
test('a chosen feat is listed on the sheet and Defense adds 1 to Armor Class', async () => {
  const fighter = await buildCharacterOf({
    uuid: randomUUID(),
    name: 'E2E Defense',
    classSlug: 'fighter',
    speciesSlug: 'dwarf',
  });
  fighter.items = [{ item: srd('chain-mail'), quantity: 1, equipped: true, attuned: false }];
  for (const pick of fighter.grantPicks) {
    if (pick.feat !== null) pick.feat = srd('defense');
  }
  await saveCharacters(page, [fighter]);

  await openSheet(page, fighter, 'features');

  await expect(page.getByText('Defense', { exact: true }).first()).toBeVisible();
  await expect(page.locator('body')).toContainText('17');
});

// "Choose one type of land... you have the spells listed for your Druid level
// and lower prepared."
test('a Circle of the Land Druid picks a land in creation and gets its spells', async () => {
  const druid = await buildCharacterOf({
    uuid: randomUUID(),
    name: 'E2E Land',
    classSlug: 'druid',
    speciesSlug: 'dwarf',
  });
  druid.classes = [{ class: srd('druid'), level: 5, subclass: srd('circle-of-the-land') }];
  druid.featureChoices.push({
    feature: srd('circle-of-the-land-circle-of-the-land-spells'),
    choiceKey: 'land',
    pickNo: 1,
    payload: { feature: srd('circle-land-polar') },
  });
  await saveCharacters(page, [druid]);

  await openSheet(page, druid, 'spells');
  await expect(page.getByText('Sleet Storm').first()).toBeVisible();
  await expect(page.getByText('Fireball')).toHaveCount(0);

  await page.goto(`${APP_URL}/#/character/${druid.uuid}`);
  await page.reload();
  await page
    .getByRole('button', { name: /1\. Class/ })
    .first()
    .click();
  await expect(page.getByText('Polar Land').first()).toBeVisible();
  const spellStep = page.locator('app-character-creator-spells .granted');
  await expect(spellStep).toContainText('Sleet Storm');
  await expect(spellStep).not.toContainText('Fireball');
});

// "Two Cantrips... Level 1 Spell... Intelligence, Wisdom, or Charisma is your
// spellcasting ability for this feat's spells."
test('an Acolyte answers the three choices of Magic Initiate (Cleric)', async () => {
  const acolyte = await buildCharacterOf({
    uuid: randomUUID(),
    name: 'E2E Initiate',
    classSlug: 'fighter',
    speciesSlug: 'dwarf',
  });
  acolyte.background = srd('acolyte');
  acolyte.originFeats = [{ feat: srd('magic-initiate-cleric'), origin: 'background' }];
  acolyte.skills = ['insight', 'religion', 'athletics', 'perception'].map((skill) => ({
    skill: srd(skill),
    proficient: true,
    expertise: false,
  }));
  acolyte.tools = [{ tool: srd('calligraphers-supplies'), proficient: true }];
  await saveCharacters(page, [acolyte]);

  await page.goto(`${APP_URL}/#/character/${acolyte.uuid}`);
  await page.reload();
  await page
    .getByRole('button', { name: /1\. Class/ })
    .first()
    .click();
  await expect(page.getByText('Magic Initiate (Cleric)').first()).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Sacred Flame' }).first()).toBeAttached();
});
