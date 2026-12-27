import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { _electron as electron, expect } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';

import type { Character } from '../shared/models/Character';
import type { SheetCombatSave, SheetData } from '../shared/models/Sheet';

/** One Electron window on a throwaway user-data directory, with the helpers
 *  the specs share: seeding through the preload bridge and opening a route. */

export const APP_URL = 'http://localhost:4200';

export interface RunningApp {
  app: ElectronApplication;
  page: Page;
  userData: string;
}

interface Bridge {
  database: {
    saveCharacter(character: Character): Promise<string>;
    loadSheet(uuid: string): Promise<SheetData | null>;
    saveCombatState(uuid: string, state: SheetCombatSave): Promise<void>;
  };
}

export async function launchApp(): Promise<RunningApp> {
  const userData = await mkdtemp(join(tmpdir(), 'ember-codex-e2e-'));
  const args = ['.', `--user-data-dir=${userData}`, '--lang=en-US'];
  if (process.env['CI'] !== undefined) args.push('--no-sandbox');
  const app = await electron.launch({ args, cwd: process.cwd() });
  const page = await app.firstWindow();
  await widenWindow(app);
  await page.waitForURL(`${APP_URL}/**`);
  await expect(page.getByRole('heading', { name: 'Ember Codex', exact: true })).toBeVisible();

  const actual = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'));
  if (!basename(actual).startsWith('ember-codex-e2e-')) {
    throw new Error(`the test asked for ${userData} but Electron opened ${actual}`);
  }
  return { app, page, userData };
}

/** The specs drive the wide layout. The app only asks to be maximised, which a
 *  screen with no window manager ignores, leaving the narrow one. */
async function widenWindow(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ BrowserWindow }) => {
    const [win] = BrowserWindow.getAllWindows();
    win.unmaximize();
    win.setContentSize(1440, 900);
  });
}

export async function closeApp(running: RunningApp | undefined): Promise<void> {
  await running?.app.close();
  if (running !== undefined) await rm(running.userData, { recursive: true, force: true });
}

export async function saveCharacters(page: Page, rows: Character[]): Promise<void> {
  await page.evaluate(async (characters: Character[]) => {
    const bridge = (window as unknown as { electronAPI: Bridge }).electronAPI;
    for (const character of characters) await bridge.database.saveCharacter(character);
  }, rows);
}

/** Change the state a sheet keeps between visits (conditions, concentration,
 *  death saves, hit points) the way the sheet itself saves it. Call it before
 *  the sheet is opened: an open sheet saves its own copy over this one. */
export async function patchSheet(
  page: Page,
  uuid: string,
  patch: Partial<Pick<SheetCombatSave, 'concentration' | 'conditions' | 'combat' | 'hp'>>,
): Promise<void> {
  await page.evaluate(
    async ({ id, change }) => {
      const bridge = (window as unknown as { electronAPI: Bridge }).electronAPI.database;
      const sheet = await bridge.loadSheet(id);
      if (sheet === null) throw new Error(`no sheet for ${id}`);
      const { character } = sheet;
      await bridge.saveCombatState(id, {
        hp: change.hp ?? character.hp,
        experiencePoints: character.experiencePoints,
        inspiration: character.inspiration,
        rests: character.rests,
        items: character.items,
        goldCp: character.goldCp,
        coins: character.coins,
        resources: sheet.resources.map((resource) => ({
          resource: resource.ref,
          spent: resource.spent,
          maxOverride: resource.maxOverride,
          shortRestGeneration: resource.shortRestGeneration,
          longRestGeneration: resource.longRestGeneration,
        })),
        activeEffects: sheet.activeEffects,
        concentration: change.concentration === undefined ? sheet.concentration : change.concentration,
        combat: change.combat ?? sheet.combat,
        conditions: change.conditions ?? sheet.conditions,
        uses: sheet.uses,
        actionUses: sheet.actionUses,
        spellSlots: sheet.spellSlots,
        rollLog: sheet.rollLog,
        armourClassOverride: character.rules.armourClassOverride,
        speedOverride: character.rules.speedOverride,
      });
    },
    { id: uuid, change: patch },
  );
}

/** The sheet route is reused between characters, so a hash-only change keeps
 *  the previous uuid and view; reload to read both from a fresh document. */
export async function openSheet(page: Page, character: Character, view: string): Promise<void> {
  await page.goto(`${APP_URL}/#/characters/${character.uuid}/sheet?view=${view}`);
  await page.reload();
  await expect(page.getByRole('heading', { name: character.name, exact: true })).toBeVisible();
}
