import type { PackStartingEquipment, PackStartingEquipmentEntry } from '../models/ContentPack';
import { slug, squeeze } from './prose';
import type { DraftNote } from './types';

export interface ItemName { key: string; name: string }

const COINS: Record<string, number> = { CP: 1, SP: 10, EP: 50, GP: 100, PP: 1000 };
/** Words that stand for any one of several items. */
const GROUPS: Record<string, string[]> = {
  holysymbol: ['amulet', 'emblem', 'reliquary'],
  gamingset: ['dice', 'dragonchess', 'playing-cards', 'three-dragon-ante'],
  arcanefocus: ['crystal', 'orb', 'rod', 'staff', 'wand'],
};

export function coinsToCopper(written: string): number | null {
  const money = /^([\d,]+) ?([CSEGP]P)$/.exec(written.trim());
  if (!money) {
    return null;
  }
  return Number(money[1]!.replace(/,/g, '')) * COINS[money[2]!]!;
}

/** "Choose A or B: (A) 2 Daggers, Crowbar, 16 GP; or (B) 50 GP". */
export function readEquipment(
  owner: string, written: string, items: ItemName[],
): { packages: PackStartingEquipment[]; notes: DraftNote[] } {
  const known = namesOf(items);
  const notes: DraftNote[] = [];
  const parts = written.split(/\([A-D]\)/).slice(1);
  const packages = parts.map((part, index) => {
    const listed = (/^.*?\d ?[CSEGP]P\b/.exec(part)?.[0] ?? part).replace(/;?\s*(\bor\b)?\s*$/, '').replace(/\.$/, '');
    const entries = splitList(listed).flatMap((one) => {
      const entry = readEntry(one, known);
      if (!entry) {
        notes.push({ kind: 'unknown-words', field: 'startingEquipment', detail: one });
        return [];
      }
      return [entry];
    });
    const letter = 'abcd'[index]!;
    return { key: `${owner}-package-${index + 1}`, name: `Package 1${letter}`, entries };
  });
  if (packages.length === 0) {
    notes.push({ kind: 'not-found', field: 'startingEquipment' });
  }
  return { packages, notes };
}

/** Every way a list writes an item's name, to its key. */
function namesOf(items: ItemName[]): Map<string, string> {
  const known = new Map<string, string>();
  for (const { key, name } of items) {
    const reordered = name.split(', ').reverse().join(' ');
    for (const written of [name, reordered]) {
      const plain = squeeze(written).replace(/’/g, "'");
      known.set(plain, key);
      known.set(plain.replace(/s$/, ''), key);
    }
  }
  return known;
}

/** Commas separate the entries, except those inside brackets or a number. */
function splitList(written: string): string[] {
  return written.split(/,(?!\d{3})(?![^(]*\))/)
    .map((one) => one.trim().replace(/^and /, ''))
    .filter(Boolean);
}

function readEntry(written: string, known: Map<string, string>): PackStartingEquipmentEntry | null {
  const money = coinsToCopper(written);
  if (money !== null) {
    return { moneyCp: money };
  }
  const [, count, name, inside] = /^(\d+)?\s*([^(]+?)\s*(?:\((.*)\))?$/.exec(written) ?? [];
  if (!name) {
    return null;
  }
  const plain = squeeze(name.replace(/ of your choice$/i, '')).replace(/’/g, "'");
  const group = GROUPS[plain];
  const singular = [plain.replace(/s$/, ''), plain.replace(/es$/, '')];
  const key = [plain, ...singular, squeeze(inside ?? '')].map((one) => known.get(one)).find(Boolean);
  const quantity = Number(count ?? /^(\d+) /.exec(inside ?? '')?.[1] ?? 1);
  if (key) {
    return { item: ref(key), quantity };
  }
  if (group) {
    return { choose: 1, from: group.map(ref) };
  }
  return null;
}

function ref(key: string): string {
  return `srd-5.2.1/${slug(key)}`;
}
