import { randomUUID } from 'node:crypto';

import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

import { APP_URL, closeApp, launchApp, openSheet, saveCharacters } from './app';
import type { RunningApp } from './app';
import { buildCharacterOf } from './characters';

/** 2024 rules: Agonizing Blast asks for a cantrip and can be taken again for
 *  another; Pact of the Tome asks for three cantrips and two rituals, chosen
 *  again after a Short or Long Rest. */

const WARLOCK = 'srd-5.2.1/warlock';

let running: RunningApp;
let page: Page;

test.beforeAll(async () => {
  running = await launchApp();
  page = running.page;
});

test.afterAll(async () => {
  await closeApp(running);
});

const picker = (): Locator => page.locator('app-character-creator-feature-choices');

const group = (title: string): Locator =>
  picker().locator('section.choice').filter({ has: page.getByRole('heading', { name: title }) });

async function take(title: string, name: string): Promise<void> {
  await turn(title, name, false);
}

async function drop(title: string, name: string): Promise<void> {
  await turn(title, name, true);
}

/** Presses the row and waits for the count: a second press in the same frame
 *  would start from the picks before it. */
async function turn(title: string, name: string, checked: boolean): Promise<void> {
  const box = group(title)
    .getByRole('checkbox', { name, exact: true, checked })
    .first();
  const count = group(title).locator('.count');
  const before = await count.innerText();
  await box.click({ force: true });
  await expect(count).not.toHaveText(before);
}

test('a Warlock names what its invocations are for and changes its book on a rest', async () => {
  const built = await buildCharacterOf({
    uuid: randomUUID(),
    name: 'E2E invocations',
    classSlug: 'warlock',
    speciesSlug: 'human',
  });
  const cantrips = ['eldritch-blast', 'chill-touch'];
  const warlock = {
    ...built,
    cantrips: cantrips.map((slug) => ({ spell: `srd-5.2.1/${slug}`, class: WARLOCK })),
  };
  await saveCharacters(page, [warlock]);
  await page.goto(`${APP_URL}/#/characters/${warlock.uuid}/level-up`);
  await page.reload();
  const steps = page.locator('.step-list');
  await steps.getByRole('button', { name: 'Feature choices' }).first().click();

  const invocations = 'Invocation';
  const held = await group(invocations).locator('input:checked').first().getAttribute('aria-label');
  await drop(invocations, held!);
  await take(invocations, 'Agonizing Blast');
  await take('Agonizing Blast · Cantrip', 'Eldritch Blast');
  await take(invocations, 'Agonizing Blast');
  await take('Agonizing Blast · Cantrip', 'Chill Touch');
  await take(invocations, 'Pact of the Tome');
  await expect(
    group(invocations).getByRole('checkbox', { name: 'Agonizing Blast (Chill Touch)' }),
  ).toBeChecked();
  for (const name of ['Guidance', 'Fire Bolt', 'Druidcraft']) {
    await take('Pact of the Tome · Cantrip', name);
  }
  for (const name of ['Detect Magic', 'Alarm']) {
    await take('Pact of the Tome · Level 1 ritual', name);
  }
  await page.screenshot({ path: 'test-results/invocations-picked.png', fullPage: true });

  await steps.getByRole('button', { name: 'Spells' }).first().click();
  await expect(page.getByRole('heading', { name: 'Prepared spells' })).toBeVisible();
  await page
    .locator('app-character-creator-spells input[type=checkbox]:not(:checked):not(:disabled)')
    .last()
    .check({ force: true });
  const review = page.getByRole('button', { name: 'Review level up' });
  await expect(review).toBeEnabled();
  await review.click();
  await expect(
    page.getByText('Pact of the Tome · Level 1 ritual').filter({ visible: true }).first(),
  ).toBeVisible();
  await page.screenshot({ path: 'test-results/invocations-review.png', fullPage: true });
  await page.getByRole('button', { name: 'Confirm level up' }).click();
  await expect(page).toHaveURL(new RegExp(`${warlock.uuid}(?!.*level-up)`));

  await openSheet(page, warlock, 'features');
  await expect(page.getByText('Agonizing Blast (Eldritch Blast)')).toBeVisible();
  await page.screenshot({ path: 'test-results/invocations-sheet.png' });

  await openSheet(page, warlock, 'spells');
  await page.getByRole('link', { name: 'Changes after a rest' }).click();
  await drop('Pact of the Tome · Level 1 ritual', 'Alarm');
  await take('Pact of the Tome · Level 1 ritual', 'Identify');
  await page.screenshot({ path: 'test-results/invocations-rest.png', fullPage: true });
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Identify').first()).toBeVisible();
  await expect(page.getByText('Alarm', { exact: true })).toHaveCount(0);
});
