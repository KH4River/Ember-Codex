import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { randomUUID } from 'node:crypto';

import { _electron as electron, expect, test } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';

import type { Character } from '../shared/models/Character';
import { buildE2eCharacters } from './characters';
import type { E2eCharacters } from './characters';

/** The acceptance rows that belong to a running app: the sheet derives the
 *  standard actions and spell list from the SRD, so a real Electron window is
 *  the only place they can be checked end to end. */

const APP_URL = 'http://localhost:4200';
const repoRoot = process.cwd();

let app: ElectronApplication;
let page: Page;
let userData: string;
let characters: E2eCharacters;

test.beforeAll(async () => {
  characters = await buildE2eCharacters({
    fighter: randomUUID(),
    wizard: randomUUID(),
  });
  userData = await mkdtemp(join(tmpdir(), 'ember-codex-e2e-'));

  const args = ['.', `--user-data-dir=${userData}`];
  if (process.env['CI'] !== undefined) {
    // The CI runner has no usable SUID sandbox; the test app still runs with
    // context isolation and no node integration in the renderer.
    args.push('--no-sandbox');
  }
  app = await electron.launch({ args, cwd: repoRoot });
  page = await app.firstWindow();

  await page.waitForURL(`${APP_URL}/**`);
  await expect(page.getByRole('heading', { name: 'Ember Codex', exact: true })).toBeVisible();

  const actual = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'));
  if (!basename(actual).startsWith('ember-codex-e2e-')) {
    throw new Error(`the test asked for ${userData} but Electron opened ${actual}`);
  }

  await page.evaluate(async (rows: Character[]) => {
    const bridge = (
      window as unknown as {
        electronAPI: { database: { saveCharacter(character: Character): Promise<string> } };
      }
    ).electronAPI;
    for (const row of rows) {
      await bridge.database.saveCharacter(row);
    }
  }, [characters.fighter, characters.wizard]);
});

test.afterAll(async () => {
  await app?.close();
  if (userData !== undefined) {
    await rm(userData, { recursive: true, force: true });
  }
});

test('the character list shows the saved characters and the backup controls', async () => {
  await page.goto(`${APP_URL}/characters`);

  await expect(page.getByRole('heading', { name: 'Characters', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'E2E Fighter', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'E2E Wizard', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back up everything' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Restore a backup' })).toBeVisible();
});

test('a level-1 fighter shows the standard actions and unarmed strike', async () => {
  await page.goto(`${APP_URL}/characters/${characters.fighter.uuid}/sheet`);
  await expect(page.getByRole('heading', { name: 'E2E Fighter', exact: true })).toBeVisible();

  const actions = page.locator('section.card').filter({
    has: page.getByRole('heading', { name: 'Actions', exact: true }),
  });
  await expect(actions.getByRole('heading', { name: 'Standard actions', exact: true })).toBeVisible();
  await expect(actions.getByRole('heading', { name: 'Dash', exact: true })).toBeVisible();
  await expect(actions.getByRole('heading', { name: 'Unarmed Strike', exact: true })).toBeVisible();
});

test('a level-1 wizard shows Fire Bolt and Magic Missile', async () => {
  await page.goto(`${APP_URL}/characters/${characters.wizard.uuid}/sheet`);
  await expect(page.getByRole('heading', { name: 'E2E Wizard', exact: true })).toBeVisible();

  const spells = page.locator('section.card').filter({
    has: page.getByRole('heading', { name: 'Spells', exact: true }),
  });
  await expect(spells.getByText('Fire Bolt', { exact: true })).toBeVisible();
  await expect(spells.getByText('Magic Missile', { exact: true })).toBeVisible();
});

test('the sheet cards render for the wizard', async () => {
  await page.goto(`${APP_URL}/characters/${characters.wizard.uuid}/sheet`);
  await expect(page.getByRole('heading', { name: 'E2E Wizard', exact: true })).toBeVisible();

  for (const title of [
    'Actions',
    'Spells',
    'Inventory',
    'Features',
    'Proficiencies',
    'Identity',
    'Abilities',
  ]) {
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  }
});
