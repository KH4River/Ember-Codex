import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

import { _electron as electron, expect, test } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';

import type { Character } from '../shared/models/Character';
import { buildE2eCharacters } from './characters';

/** The 2024 rest rules as a player meets them in the running app: hit dice are
 *  a pool per die size, and a rest cannot start at 0 hit points. */

const APP_URL = 'http://localhost:4200';
const SRD = 'srd-5.2.1';

let app: ElectronApplication;
let page: Page;
let userData: string;
let multiclass: Character;
let downed: Character;

test.beforeAll(async () => {
  const built = await buildE2eCharacters({ fighter: randomUUID(), wizard: randomUUID() });
  multiclass = {
    ...built.fighter,
    uuid: randomUUID(),
    name: 'E2E Multiclass',
    classes: [
      { class: `${SRD}/fighter`, level: 3, subclass: null },
      { class: `${SRD}/wizard`, level: 2, subclass: null },
    ],
  };
  downed = {
    ...built.fighter,
    uuid: randomUUID(),
    name: 'E2E Downed',
    hp: { ...built.fighter.hp, current: 0 },
  };

  userData = await mkdtemp(join(tmpdir(), 'ember-codex-e2e-'));
  const args = ['.', `--user-data-dir=${userData}`, '--lang=en-US'];
  if (process.env['CI'] !== undefined) args.push('--no-sandbox');
  app = await electron.launch({ args, cwd: process.cwd() });
  page = await app.firstWindow();
  await page.waitForURL(`${APP_URL}/**`);
  await expect(page.getByRole('heading', { name: 'Ember Codex', exact: true })).toBeVisible();

  await page.evaluate(async (rows: Character[]) => {
    const bridge = (
      window as unknown as {
        electronAPI: { database: { saveCharacter(character: Character): Promise<string> } };
      }
    ).electronAPI;
    for (const row of rows) await bridge.database.saveCharacter(row);
  }, [multiclass, downed]);
});

test.afterAll(async () => {
  await app?.close();
  if (userData !== undefined) await rm(userData, { recursive: true, force: true });
});

async function openRest(character: Character): Promise<void> {
  await page.goto(`${APP_URL}/#/characters/${character.uuid}/sheet?view=overview`);
  await page.reload();
  await expect(page.getByRole('heading', { name: character.name, exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Short rest' }).first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
}

test('a Fighter 3 / Wizard 2 short rest offers a pool of d10 and d6 hit dice only', async () => {
  await openRest(multiclass);
  const dialog = page.getByRole('dialog');

  await expect(dialog.getByText(/Hit dice d10/)).toContainText('3');
  await expect(dialog.getByText(/Hit dice d6/)).toContainText('2');
  await expect(dialog.getByText(/Hit dice d8/)).toHaveCount(0);
  await expect(dialog.getByText(/Hit dice d12/)).toHaveCount(0);
});

test('a rest cannot start at 0 hit points', async () => {
  await openRest(downed);
  const dialog = page.getByRole('dialog');

  await expect(dialog.getByText('A rest cannot start at 0 hit points.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Roll and rest' })).toBeDisabled();
});
