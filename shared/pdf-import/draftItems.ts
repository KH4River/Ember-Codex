import type {
  ArmourType, MasteryProperty, PackArmour, PackItem, PackWeapon, WeaponCategory, WeaponProperty,
} from '../models/ContentPack';
import { bookLines } from './bookLines';
import { coinsToCopper } from './equipment';
import { grade } from './grade';
import { NO_READINGS, type Readings } from './readings';
import { bodySize, joinLines, slug, squeeze, titleCase, toParagraphs } from './prose';
import { tableRows } from './tableRows';
import type { DraftEntry, DraftNote, Line, PdfBook, PdfPage } from './types';

const COST = '([\\d,]+ [CSEGP]P)';
const WEIGHT = '(—|[\\d¼½¾/ lI]+ ?lb\\.)(?: \\(full\\))?';
const WEAPON = new RegExp(
  `^(.+?) (\\d+d\\d+|\\d+) (Bludgeoning|Piercing|Slashing) (.*?) (Cleave|Graze|Nick|Push|Sap|Slow|Topple|Vex) ${WEIGHT} ${COST}`);
const ARMOUR = new RegExp(
  `^(.+?) \\+?(\\d+)( \\+ Dex modifier)?(?: \\(max (\\d+)\\))? (?:Str (\\d+)|—) (Disadvantage|—) ${WEIGHT} ${COST}`);
const AMMUNITION = new RegExp(`^(.+?) \\d+ (?:Case|Pouch|Quiver) ${WEIGHT} ${COST}$`);
/** The saddles are listed by kind under a heading of their own. */
const SADDLE = /^(Exotic|Military|Riding)$/;
/** Two columns of the table may stand on one line. */
const GEAR = new RegExp(`(\\S.*?) ${WEIGHT} ${COST}(?= |$)`, 'g');
const PRICED = new RegExp(`^(.+?) \\(${COST}\\)$`);
const PROPERTY_ONLY = /^(Two-Handed|Loading|Light|Heavy|Reach|Finesse)$/;

/** The items of the weapon, armour, gear and tool pages. */
export function draftItems(
  book: PdfBook, readings: Readings = NO_READINGS, lines = bookLines(book.pages),
): DraftEntry<PackItem>[] {
  const found = new Map<string, DraftEntry<PackItem>>();
  const add = (item: DraftEntry<PackItem>) => {
    if (!found.has(item.entry.key)) {
      found.set(item.entry.key, item);
    }
  };
  for (const page of book.pages) {
    tableItems(page, readings.itemRows.get(page.number)).forEach(add);
  }
  gear(lines).forEach(add);
  priced(lines).forEach((entry) => describe(found, entry, add));
  variants(lines).forEach(add);
  return withLostTexts([...found.values()]);
}

/** Where a page's gear is described, an item with no text has lost its own. */
function withLostTexts(items: DraftEntry<PackItem>[]): DraftEntry<PackItem>[] {
  const described = new Set(items.filter(({ entry }) => entry.description).map((one) => one.page));
  return items.map((one) => {
    const { description, weapon, armour: worn, ammunition } = one.entry;
    if (description || weapon || worn || ammunition || !described.has(one.page)) {
      return one;
    }
    const notes: DraftNote[] = [...one.notes, { kind: 'unread-text', field: 'description' }];
    return { ...one, notes, status: grade(notes) };
  });
}

/** The items of the same pages as the model alone read them. */
export function modelItems(book: PdfBook, readings: Readings, lines: Line[]): DraftEntry<PackItem>[] {
  const tables = [...readings.itemRows].flatMap(([page, rows]) => [...weapons(rows, page), ...armour(rows, page)]);
  return [...tables, ...draftItems({ ...book, pages: [] }, NO_READINGS, lines)];
}

/** A page's weapons and armour. Where the model read the page too, a row the
 *  two do not agree on is taken from the model and marked. */
function tableItems(page: PdfPage, seen: string[] | undefined): DraftEntry<PackItem>[] {
  const read = (rows: string[]) => [...weapons(rows, page.number), ...armour(rows, page.number)];
  const script = read(tableRows(page));
  if (!seen) {
    return script;
  }
  const own = new Map(script.map((one) => [one.entry.key, one]));
  const teamed = read(seen).map((model): DraftEntry<PackItem> => {
    const known = own.get(model.entry.key);
    own.delete(model.entry.key);
    if (!known) {
      return doubted(model, 'model-filled');
    }
    if (JSON.stringify(known.entry) === JSON.stringify(model.entry)) {
      return model;
    }
    return doubted(model, 'readers-differ');
  });
  return [...teamed, ...[...own.values()].map((one) => doubted(one, 'readers-differ'))];
}

function doubted(item: DraftEntry<PackItem>, kind: 'model-filled' | 'readers-differ'): DraftEntry<PackItem> {
  const notes: DraftNote[] = [...item.notes, { kind, field: 'item' }];
  return { ...item, notes, status: grade(notes) };
}

function weapons(rows: string[], page: number): DraftEntry<PackItem>[] {
  let category: WeaponCategory | null = null;
  return rows.flatMap((row, index) => {
    const header = /^(Simple|Martial) (Melee|Ranged) Weapons$/.exec(row);
    if (header) {
      category = `${header[1]!.toLowerCase()}_${header[2]!.toLowerCase()}` as WeaponCategory;
    }
    const match = WEAPON.exec(row);
    if (!match || !category) {
      return [];
    }
    const [, name, dice, type, properties, mastery, weight, cost] = match;
    const wrapped = PROPERTY_ONLY.exec(rows[index + 1] ?? '')?.[1] ?? '';
    const weapon = readWeapon(name!, category, `${properties} ${wrapped}`);
    weapon.damageDice = dice!;
    weapon.damageType = type!.toLowerCase();
    weapon.masteryProperty = mastery!.toLowerCase() as MasteryProperty;
    return [item(name!, weight!, cost!, page, { weapon })];
  });
}

function readWeapon(name: string, category: WeaponCategory, written: string): PackWeapon {
  const weapon: PackWeapon = { category, damageDice: '' };
  const properties: WeaponProperty[] = (['ammunition', 'finesse', 'heavy', 'light', 'loading', 'reach', 'thrown',
    'two_handed', 'versatile'] as const)
    .filter((property) => new RegExp(`\\b${property.replace('_', '-')}\\b`, 'i').test(written));
  if (properties.length > 0) {
    weapon.properties = properties;
  }
  const versatile = /versatile \((\d+d\d+)\)/i.exec(written)?.[1];
  if (versatile) {
    weapon.versatileDice = versatile;
  }
  const range = /range (\d+)\/(\d+)/i.exec(written);
  const pair = range && { normal: Number(range[1]), long: Number(range[2]) };
  if (pair && properties.includes('thrown')) {
    weapon.thrownRange = pair;
  }
  // The sheet adds Reach from the property; a thrown weapon that is ranged
  // prints only its thrown distances.
  weapon.range = { normal: 5 };
  if (pair && category.endsWith('ranged')) {
    weapon.range = pair;
  }
  if (properties.includes('ammunition')) {
    weapon.ammunition = `srd-5.2.1/${ammunitionFor(name, written)}`;
  }
  return weapon;
}

function ammunitionFor(weapon: string, written: string): string {
  const kind = /; (\w+)\)/.exec(written)?.[1]?.toLowerCase() ?? '';
  if (kind !== 'bullet') {
    return `${kind}s`;
  }
  if (weapon === 'Sling') {
    return 'bullets-sling';
  }
  return 'bullets-firearm';
}

function armour(rows: string[], page: number): DraftEntry<PackItem>[] {
  let armourType: ArmourType | null = null;
  return rows.flatMap((row) => {
    const header = /^(Light|Medium|Heavy) Armor \(|^(Shield) \(/.exec(row);
    if (header) {
      armourType = (header[1] ?? header[2])!.toLowerCase() as ArmourType;
    }
    const match = ARMOUR.exec(row);
    if (!match || !armourType) {
      return [];
    }
    const [, name, baseAc, dex, max, strength, stealth, weight, cost] = match;
    const worn: PackArmour = { armourType, baseAc: Number(baseAc), stealthDisadvantage: stealth !== '—' };
    if (max) {
      worn.maxDexBonus = Number(max);
    } else if (!dex) {
      worn.maxDexBonus = 0;
    }
    if (strength) {
      worn.strength = Number(strength);
    }
    return [item(name!, weight!, cost!, page, { armour: worn })];
  });
}

function gear(lines: Line[]): DraftEntry<PackItem>[] {
  const pages = new Set(lines.filter((line) => line.text.startsWith('Item Weight Cost') || /^Type Amount/.test(line.text))
    .map((line) => line.page));
  return lines.filter((line) => pages.has(line.page)).flatMap(({ text, page }) => {
    const ammunition = AMMUNITION.exec(text);
    if (ammunition) {
      return [item(ammunition[1]!, ammunition[2]!, ammunition[3]!, page, { ammunition: true })];
    }
    if (WEAPON.test(text) || ARMOUR.test(text)) {
      return [];
    }
    return [...text.matchAll(GEAR)]
      // Any other number in a row makes it one of another table, such as of ships.
      .filter(([, name]) => !/\d/.test(name!.replace(/\(.*?\)/g, '')))
      .map(([, name, weight, cost]) => item(name!.replace(SADDLE, 'Saddle, $1'), weight!, cost!, page, {}));
  });
}

interface Priced { name: string; cost: string; line: Line; body: Line[] }

/** "Acid (25 GP)" and the text under it. */
function priced(lines: Line[]): Priced[] {
  const text = bodySize(lines);
  const entries: Priced[] = [];
  let open = false;
  for (const line of lines) {
    const match = PRICED.exec(line.text);
    if (line.size > text + 0.5) {
      open = Boolean(match);
      if (match) {
        entries.push({ name: match[1]!, cost: match[2]!, line, body: [] });
      }
    } else if (open) {
      entries.at(-1)!.body.push(line);
    }
  }
  return entries;
}

/** A priced entry describes the item a table listed, or is a tool of its own. */
function describe(
  found: Map<string, DraftEntry<PackItem>>, { name, cost, line, body }: Priced,
  add: (item: DraftEntry<PackItem>) => void,
): void {
  const weighed = body.map((one) => /Weight: ([^A-Z]*lb\.)/.exec(one.text)?.[1]).find(Boolean);
  const description = toParagraphs(body, /^•/);
  const listed = found.get(slug(name));
  if (listed) {
    listed.entry.description = description;
  } else if (weighed) {
    const tool = item(name, weighed, cost, line.page, {});
    tool.entry.description = description;
    add(tool);
  }
}

function item(
  name: string, weight: string, cost: string, page: number, more: Partial<PackItem>,
): DraftEntry<PackItem> {
  const notes: DraftNote[] = [];
  if (weight !== '—' && pounds(weight) === 0) {
    notes.push({ kind: 'unexpected-value', field: 'weight' });
  }
  // "Amulet (worn or held)": the bracket is a remark, not part of the name.
  const plain = name.replace(/\s*\([^)]*\)/g, '').trim();
  return {
    entry: {
      key: slug(plain),
      name: plain,
      weight: pounds(weight),
      costCp: coinsToCopper(cost)!,
      requiresAttunement: false,
      ...more,
    },
    page,
    status: grade(notes),
    notes,
  };
}

/** "Variants: Dice (1 SP), lute (35 GP, 2 lb.)": each one is an item. */
function variants(lines: Line[]): DraftEntry<PackItem>[] {
  const starts = [...lines.keys()].filter((index) => lines[index]!.text.startsWith('Variants:'));
  return starts.flatMap((start) => {
    let written = lines[start]!.text.slice('Variants:'.length);
    for (let next = start + 1; next < lines.length && lines[next]!.indent; next++) {
      written = joinLines([{ ...lines[start]!, text: written }, lines[next]!]);
    }
    const listed = written.matchAll(/([\p{L}’' -]+?) \(([\d,]+ [CSEGP]P)(?:, ([^)]*lb\.))?\)/gu);
    return [...listed].map(([, name, cost, weight]) =>
      item(titleCase(name!.replace(/^[ ,]+/, '')), weight ?? '—', cost!, lines[start]!.page, {}));
  });
}

function pounds(written: string): number {
  const fractions: Record<string, number> = { '¼': 0.25, '½': 0.5, '¾': 0.75, '1/4': 0.25, '1/2': 0.5 };
  const read = squeeze(written).replace(/^[li](?=lb|½|¼|¾)/, '1');
  const [, whole, fraction] = /^(\d*?) ?(1\/4|1\/2|¼|½|¾)? ?lb/.exec(read) ?? [];
  return Number(whole ?? 0) + (fractions[fraction ?? ''] ?? 0);
}
