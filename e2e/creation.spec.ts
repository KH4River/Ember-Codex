import { randomUUID } from 'node:crypto';

import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

import { APP_URL, closeApp, launchApp, openSheet, saveCharacters } from './app';
import type { RunningApp } from './app';
import { buildCharacterOf } from './characters';

/** The creation page, the level-up page, the species rows and the settings
 *  credits, driven in a real Electron window on a throwaway data directory.
 *  The desktop creation page has no ticked steps (those live in the phone
 *  step header), so "the Class step is ticked" is checked here through the
 *  footer and the Save button, which say the same thing. */

let running: RunningApp;
let page: Page;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  running = await launchApp();
  page = running.page;
});

test.afterAll(async () => {
  await closeApp(running);
});

async function startQuickBuild(className: string, speciesName: string): Promise<void> {
  await page.goto(`${APP_URL}/#/character/new`);
  await page.reload();
  await page.getByRole('button', { name: 'Quick build', exact: true }).first().click();
  await page.getByLabel('Name').fill(`E2E ${className}`);
  await page.getByRole('button', { name: className, exact: true }).click();
  await page.getByRole('button', { name: speciesName, exact: true }).click();
  await page.getByRole('button', { name: 'Quick build', exact: true }).click();
  await page
    .getByRole('button', { name: /1\. Class/ })
    .first()
    .click();
}

async function setClassLevel(level: number): Promise<void> {
  const input = page.locator('input[type=number][max="20"]').first();
  await input.fill(String(level));
  await input.press('Tab');
  // The page re-applies the quick build's picks for the new level.
  await page.waitForTimeout(500);
}

function expertiseChoice(): Locator {
  return page.locator('section.choice', { hasText: 'Expertise' }).first();
}

function skillChecklist(): Locator {
  return page.locator('app-character-creator-proficiencies section.step', {
    hasText: 'Skill proficiencies',
  });
}

async function expertiseRows(): Promise<string[]> {
  const rows = await expertiseChoice().getByRole('checkbox').all();
  const names: string[] = [];
  for (const row of rows) names.push((await row.getAttribute('aria-label')) ?? '');
  return names;
}

async function tickedSkills(): Promise<string[]> {
  const labels = await skillChecklist().locator('label').all();
  const names: string[] = [];
  for (const label of labels) {
    if (await label.locator('input').isChecked()) names.push((await label.innerText()).trim());
  }
  return names;
}

async function footer(): Promise<string> {
  return (await page.locator('.character-full').innerText()).replace(/\s+/g, ' ');
}

async function hpOnPanel(): Promise<{ current: number; max: number }> {
  const match = /Hit points\s+(\d+) \/ (\d+)/.exec(await footer());
  if (match === null) throw new Error('the panel shows no hit points');
  return { current: Number(match[1]), max: Number(match[2]) };
}

async function hpOnSheet(): Promise<{ current: number; max: number }> {
  await expect(page.locator('.hp-value').first()).toBeVisible();
  const current = Number(await page.locator('.hp-value').first().innerText());
  const max = Number((await page.locator('.hp-max').first().innerText()).replace(/\D/g, ''));
  return { current, max };
}

// 2024 Rogue, Expertise: "You gain Expertise in two of your skill
// proficiencies of your choice." Bard (level 2): "You gain Expertise in two of
// your skill proficiencies of your choice." So a row is a skill the character
// is already proficient in, and no other.
for (const className of ['Rogue', 'Bard']) {
  test(`${className} 2: the Expertise picker offers only proficient skills`, async () => {
    await startQuickBuild(className, 'Dwarf');
    await setClassLevel(2);
    await expect(expertiseChoice()).toContainText('of 2 chosen');
    const proficient = await tickedSkills();
    const rows = await expertiseRows();
    expect(rows.length).toBeGreaterThanOrEqual(2);
    for (const row of rows) expect(proficient).toContain(row);
  });
}

// 2024 Rogue, Expertise (see above): a skill in which the character has
// Expertise cannot be given Expertise again, so the picker lists it once and
// holds its place. Expertise in a skill another feature granted does not
// change how many skills the class itself lets the character choose.
test('Expertise on skills the background gave leaves the class skill choice whole', async () => {
  await startQuickBuild('Rogue', 'Dwarf');
  await setClassLevel(2);
  const granted = await skillChecklist().locator('label.granted').all();
  const grantedSkills: string[] = [];
  for (const label of granted) grantedSkills.push((await label.innerText()).trim());
  expect(grantedSkills.length).toBeGreaterThanOrEqual(2);

  const choice = expertiseChoice();
  await expect(choice).toContainText('2 of 2 chosen');
  const chosen = choice.getByRole('checkbox', { checked: true });
  let left = 2;
  while (left > 0) {
    await chosen.first().click({ force: true });
    left -= 1;
    await expect(choice).toContainText(`${left} of 2 chosen`);
  }
  let count = 0;
  for (const skill of grantedSkills.slice(0, 2)) {
    await choice.getByRole('checkbox', { name: skill, exact: true }).click({ force: true });
    count += 1;
    await expect(choice).toContainText(`${count} of 2 chosen`);
  }

  await expect(skillChecklist()).toContainText('Choose 4 (4/4)');
  await expect(page.locator('.character-full')).toContainText('Everything required is set.');
  await expect(page.getByRole('button', { name: 'Save character', exact: true })).toBeVisible();
});

// 2024 Rogue, Expertise (see above): the choice is part of the class level, so
// while it is open the character is not finished.
test('the Class step is not finished while Expertise is open', async () => {
  await startQuickBuild('Rogue', 'Dwarf');
  await setClassLevel(2);
  await expect(expertiseChoice()).toContainText('2 of 2 chosen');
  await expertiseChoice().getByRole('checkbox', { checked: true }).first().click({ force: true });
  await expect(expertiseChoice()).toContainText('1 of 2 chosen');
  await expect(page.locator('.character-full')).toContainText('Unresolved');
  await expect(
    page.getByRole('button', { name: 'Save with unresolved choices', exact: true }),
  ).toBeVisible();
});

// 2024 Rogue, Core Rogue Traits: the class grants Thieves' Tools proficiency,
// and the background grants its skills. What the character already has cannot
// be unpicked or picked twice, so the lists show it ticked and locked.
test('held skills and tools show ticked and disabled', async () => {
  await startQuickBuild('Rogue', 'Dwarf');
  const held = page.locator('app-character-creator-proficiencies label.granted input');
  await expect(held.first()).toBeVisible();
  expect(await held.count()).toBeGreaterThanOrEqual(3);
  for (const box of await held.all()) {
    await expect(box).toBeChecked();
    await expect(box).toBeDisabled();
  }
  await expect(
    page.locator('app-character-creator-proficiencies label.granted', {
      hasText: "Thieves' Tools",
    }),
  ).toBeVisible();
});

// 2024 Dwarf, Dwarven Toughness: "Your Hit Point maximum increases by 1, and it
// increases by 1 every time you gain a level." Draconic Sorcery, Draconic
// Resilience: "Your Hit Point maximum increases by 3, and it increases by 1
// whenever you gain a level in this class." The hit points on the creation
// panel are the ones the sheet then shows.
test('a Dwarf Draconic Sorcerer shows the same hit points on the panel and the sheet', async () => {
  await startQuickBuild('Sorcerer', 'Dwarf');
  await setClassLevel(3);
  await page.getByRole('combobox', { name: 'Subclass' }).click();
  await page.getByRole('option', { name: /Draconic/ }).click();
  await expect(page.getByRole('combobox', { name: 'Subclass' })).toContainText('Draconic');
  await expect(page.locator('.character-full')).toContainText('Sorcerer 3');
  await expect(page.locator('.character-full')).toContainText(/Unresolved|Everything required/);
  await page.waitForTimeout(500);
  const panel = await hpOnPanel();
  expect(panel.current).toBe(panel.max);

  await page.getByRole('button', { name: /^Save/ }).click();
  await expect(page.locator('.hp-value').first()).toBeVisible();
  const sheet = await hpOnSheet();
  expect(sheet).toEqual(panel);
});

// 2024 Dwarf, Dwarven Toughness (see above).
test('a Dwarf Fighter shows the same hit points on the panel and the sheet', async () => {
  await startQuickBuild('Fighter', 'Dwarf');
  await setClassLevel(2);
  await expect(page.locator('.character-full')).toContainText('Fighter 2');
  await expect(page.locator('.character-full')).toContainText(/Unresolved|Everything required/);
  await page.waitForTimeout(500);
  const panel = await hpOnPanel();
  expect(panel.current).toBe(panel.max);
  await page.getByRole('button', { name: /^Save/ }).click();
  await expect(page.locator('.hp-value').first()).toBeVisible();
  expect(await hpOnSheet()).toEqual(panel);
});

// 2024 Bard, Magical Secrets (level 10): "you always have certain spells
// prepared: ... Choose spells from the Bard, Cleric, Druid, and Wizard spell
// lists." Cantrips stay on the Bard list.
async function openBardLevelUp(species: string): Promise<{ uuid: string }> {
  const uuid = randomUUID();
  const character = await buildCharacterOf({
    uuid,
    name: `E2E ${species} Bard`,
    classSlug: 'bard',
    speciesSlug: species,
    level: 9,
    subclassSlug: 'college-of-lore',
  });
  await saveCharacters(page, [character]);
  await page.goto(`${APP_URL}/#/characters/${uuid}/level-up`);
  await page.reload();
  return { uuid };
}

async function gainFromPanel(): Promise<number> {
  const gain = page.locator('body');
  await expect(gain).toContainText(/Hit points\s*\+\d+/);
  const text = (await gain.innerText()).replace(/\s+/g, ' ');
  return Number(/Hit points \+(\d+)/.exec(text)?.[1]);
}

test('Bard 9 to 10: the spell picker offers Bard cantrips and Bard, Cleric, Druid and Wizard spells', async () => {
  await openBardLevelUp('human');
  for (let step = 0; step < 4; step += 1) await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('checkbox', { name: 'Vicious Mockery', exact: true })).toBeVisible();
  for (const absent of ['Guidance', 'Druidcraft', 'Fire Bolt']) {
    await expect(page.getByRole('checkbox', { name: absent, exact: true })).toHaveCount(0);
  }
  for (const present of ['Bless', 'Entangle', 'Magic Missile']) {
    await expect(page.getByRole('checkbox', { name: present, exact: true })).toBeVisible();
  }
});

test('a Cleric spell chosen at Bard 10 is a Bard spell on the sheet', async () => {
  const { uuid } = await openBardLevelUp('human');
  for (let step = 0; step < 4; step += 1) await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('checkbox', { name: 'Bless', exact: true }).check({ force: true });
  await page.getByRole('button', { name: 'Review level up' }).click();
  await page.getByRole('button', { name: 'Confirm level up' }).click();
  await expect(page).toHaveURL(new RegExp(`/characters/${uuid}/sheet`));
  await page.goto(`${APP_URL}/#/characters/${uuid}/sheet?view=spells`);
  await page.reload();
  await expect(page.getByRole('heading', { name: /E2E human Bard/i })).toBeVisible();
  await expect(page.getByText('Bless', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Bard 10').first()).toBeVisible();
});

// 2024 Bard, Magical Secrets (level 10): "In addition, whenever you replace a
// spell prepared for this class, you can replace it with a spell from those
// lists." Bard, Changing Your Prepared Spells: "Whenever you gain a Bard level,
// you can replace one spell on your list with another Bard spell for which you
// have spell slots."
test('Bard 10 replaces one prepared spell with a Cleric spell, which is then a Bard spell', async () => {
  const { uuid } = await openBardLevelUp('human');
  for (let step = 0; step < 4; step += 1) await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('body')).toContainText('replace one prepared spell');
  const stored = page
    .locator('app-character-creator-spells input[type=checkbox]:checked:not(:disabled)')
    .first();
  const given = (await stored.getAttribute('aria-label')) ?? '';
  expect(given).not.toBe('');
  await stored.uncheck({ force: true });
  await page.getByRole('checkbox', { name: 'Bless', exact: true }).check({ force: true });
  await page.getByRole('button', { name: 'Review level up' }).click();
  await page.getByRole('button', { name: 'Confirm level up' }).click();
  await expect(page).toHaveURL(new RegExp(`/characters/${uuid}/sheet`));
  await page.goto(`${APP_URL}/#/characters/${uuid}/sheet?view=spells`);
  await page.reload();
  await expect(page.getByText('Bless', { exact: true }).first()).toBeVisible();
  await expect(page.getByText(given, { exact: true })).toHaveCount(0);
});

// 2024 Dwarf, Dwarven Toughness (see above): the bonus is 1 per level, so
// the level-up gain of a Dwarf is one more than a Human with the same scores.
test('the level-up hit points include the Dwarf bonus', async () => {
  await openBardLevelUp('human');
  const human = await gainFromPanel();
  await openBardLevelUp('dwarf');
  const dwarf = await gainFromPanel();
  expect(dwarf).toBe(human + 1);
});

// 2024 Tiefling, Otherworldly Presence: "You know the Thaumaturgy cantrip."
test('a Tiefling knows Thaumaturgy', async () => {
  const character = await buildCharacterOf({
    uuid: randomUUID(),
    name: 'E2E Tiefling',
    classSlug: 'fighter',
    speciesSlug: 'tiefling',
    variantSlug: 'fiendish-legacy-abyssal',
    level: 5,
  });
  await saveCharacters(page, [character]);
  await openSheet(page, character, 'spells');
  await expect(page.getByText('Thaumaturgy', { exact: true }).first()).toBeVisible();
});

// 2024 Tiefling, Fiendish Legacy: "Intelligence, Wisdom, or Charisma is your
// spellcasting ability for the spells you gain from this trait (choose when
// you select the legacy)." Poison Spray is a ranged spell attack: its bonus is
// the chosen ability's modifier plus proficiency (+3 at level 5).
for (const ability of ['INT', 'WIS', 'CHA'] as const) {
  test(`the Abyssal legacy spell attack uses the chosen ${ability}`, async () => {
    const base = await buildCharacterOf({
      uuid: randomUUID(),
      name: `E2E Tiefling ${ability}`,
      classSlug: 'fighter',
      speciesSlug: 'tiefling',
      variantSlug: 'fiendish-legacy-abyssal',
      level: 5,
    });
    const character = {
      ...base,
      featureChoices: base.featureChoices.map((choice) => {
        if (choice.choiceKey !== 'casting-ability') return choice;
        return { ...choice, payload: { ability } };
      }),
    };
    const score = character.abilities.find((entry) => entry.ability === ability);
    if (score === undefined) throw new Error(`no ${ability} score`);
    const bonus = character.backgroundAsi
      .filter((entry) => entry.ability === ability)
      .reduce((sum, entry) => sum + entry.bonus, 0);
    const mod = Math.floor((score.base + bonus - 10) / 2);
    const expected = mod + 3;
    const shown = expected >= 0 ? `+${expected}` : `${expected}`;

    await saveCharacters(page, [character]);
    await openSheet(page, character, 'spells');
    const row = page.locator('tr', { hasText: 'Poison Spray' }).first();
    await expect(row).toContainText(shown);
  });
}

// 2024 Elf, Elven Lineage: "Intelligence, Wisdom, or Charisma is your
// spellcasting ability for the spells you cast with this trait (choose when
// you select the lineage)." Drow: Dancing Lights; High Elf: Prestidigitation;
// Wood Elf: Druidcraft.
for (const [lineage, cantrip] of [
  ['elven-lineage-drow', 'Dancing Lights'],
  ['elven-lineage-high-elf', 'Prestidigitation'],
  ['elven-lineage-wood-elf', 'Druidcraft'],
] as const) {
  test(`the ${lineage} lineage grants ${cantrip}`, async () => {
    const character = await buildCharacterOf({
      uuid: randomUUID(),
      name: `E2E ${lineage}`,
      classSlug: 'fighter',
      speciesSlug: 'elf',
      variantSlug: lineage,
      level: 5,
    });
    await saveCharacters(page, [character]);
    await openSheet(page, character, 'spells');
    await expect(page.getByText(cantrip, { exact: true }).first()).toBeVisible();
  });
}

// 2024 Weapon Mastery, Topple: "If you hit a creature with this weapon, you
// can force the creature to make a Constitution saving throw (DC 8 plus the
// ability modifier used to make the attack roll plus your Proficiency Bonus).
// On a failed save, you have the Prone condition." Battleaxe has Topple.
test('Topple shows a DC of 8 + the attack ability modifier + proficiency', async () => {
  const base = await buildCharacterOf({
    uuid: randomUUID(),
    name: 'E2E Topple',
    classSlug: 'fighter',
    speciesSlug: 'human',
    level: 1,
  });
  const character = {
    ...base,
    items: [
      ...base.items,
      { item: 'srd-5.2.1/battleaxe', quantity: 1, equipped: true, attuned: false },
    ],
    grantPicks: base.grantPicks.map((pick, index) => {
      if (index !== base.grantPicks.findIndex((entry) => entry.kind === 'weapon_mastery')) {
        return pick;
      }
      return { ...pick, item: 'srd-5.2.1/battleaxe' };
    }),
  };
  await saveCharacters(page, [character]);
  await openSheet(page, character, 'actions');
  await page.getByRole('button', { name: 'Battleaxe', exact: true }).click();
  const strength = await page.getByRole('button', { name: 'Roll Strength check' }).innerText();
  const mod = Number(/[+-]\d+/.exec(strength)?.[0]);
  await expect(page.locator('body')).toContainText(/Topple: .*DC \d+/);
  const text = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  const match = /Topple: [^.]*?DC (\d+)/.exec(text);
  expect(match).not.toBeNull();
  expect(Number(match?.[1])).toBe(8 + mod + 2);
});

// The licence of each pack on the Settings page: CC-BY-4.0 asks that the
// attribution travel with the content.
test('the Settings page credits the pack with its license and attribution', async () => {
  await page.goto(`${APP_URL}/#/settings`);
  await page.reload();
  const credit = page.locator('section.pack-credit', { hasText: 'System Reference Document' });
  await expect(credit.first()).toBeVisible();
  await expect(credit.first()).toContainText('CC-BY-4.0');
  await expect(credit.first()).toContainText('Wizards of the Coast');
});
