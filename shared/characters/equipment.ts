import type {
  Character,
  CharacterItem,
  CharacterPurchase,
  CreationContent,
  ItemDetail,
  StartingEquipmentDetail,
  StartingEquipmentEntry,
} from '../models/Character';
import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { Ref } from '../models/ContentPack';

type Translate = (message: MessageRef) => string;

const defaultTranslate: Translate = (message) => translate(EN, message);

/** Starting equipment is a choice between packages. The character keeps the
 *  package refs, the carried items, the gold and the purchase ledger; this
 *  module turns one into the other and reports what does not add up. */

export interface EquipmentSelection {
  items: CharacterItem[];
  goldCp: number;
  startingOptions: Ref[];
}

/** The packages a class or background declares, in pack order. */
export function packagesForOwner(
  content: CreationContent,
  ownerKind: StartingEquipmentDetail['ownerKind'],
  owner: Ref,
): StartingEquipmentDetail[] {
  return content.startingEquipment.filter(
    (entry) => entry.ownerKind === ownerKind && entry.owner === owner,
  );
}

/** Only the first class grants a starting kit; a second class joins at its
 *  own level and brings nothing. */
export function classPackages(
  content: CreationContent,
  character: Character,
): StartingEquipmentDetail[] {
  const first = character.classes[0];
  if (first === undefined) return [];
  return packagesForOwner(content, 'class', first.class);
}

export function backgroundPackages(
  content: CreationContent,
  character: Character,
): StartingEquipmentDetail[] {
  return packagesForOwner(content, 'background', character.background);
}

/** The money a package carries, summed across its money entries. */
export function packageMoney(pkg: StartingEquipmentDetail): number {
  let total = 0;
  for (const entry of pkg.entries) {
    if (entry.kind === 'money' && entry.moneyCp !== null) total += entry.moneyCp;
  }
  return total;
}

export function choiceEntries(pkg: StartingEquipmentDetail): StartingEquipmentEntry[] {
  return pkg.entries.filter((entry) => entry.kind === 'choice');
}

/** A nested pick is remembered per package entry while the step is open. */
export function choiceKey(
  pkg: StartingEquipmentDetail,
  entry: StartingEquipmentEntry,
): string {
  return `${pkg.ref}#${entry.entryNo}`;
}

/** What a package grants and what gold it carries. A nested choice without a
 *  recorded pick takes the first items of its pool, which is what Quick Build
 *  needs. */
export function packageSelection(
  packages: readonly StartingEquipmentDetail[],
  content: CreationContent,
  picks: Readonly<Record<string, readonly Ref[]>>,
): EquipmentSelection {
  const items: CharacterItem[] = [];
  const startingOptions: Ref[] = [];
  let goldCp = 0;
  for (const pkg of packages) {
    startingOptions.push(pkg.ref);
    goldCp += packageMoney(pkg);
    for (const entry of pkg.entries) {
      if (entry.kind === 'item' && entry.item !== null) {
        items.push(carriedItem(entry.item, entry.quantity ?? 1, content.items));
      }
      if (entry.kind !== 'choice') continue;
      const chosen = picks[choiceKey(pkg, entry)] ?? defaultPicks(entry);
      for (const ref of chosen) items.push(carriedItem(ref, 1, content.items));
    }
  }
  return { items: mergeItems(items), goldCp, startingOptions };
}

function defaultPicks(entry: StartingEquipmentEntry): Ref[] {
  return entry.from.slice(0, entry.quantity ?? 0).map((option) => option.ref);
}

function carriedItem(
  ref: Ref,
  quantity: number,
  items: readonly ItemDetail[],
): CharacterItem {
  const detail = items.find((entry) => entry.ref === ref);
  const equipped =
    detail !== undefined && (detail.armour !== null || detail.weapon !== null);
  return { item: ref, quantity, equipped, attuned: false };
}

/** Two packages may both grant the same item; the character carries one row. */
export function mergeItems(items: readonly CharacterItem[]): CharacterItem[] {
  const rows: CharacterItem[] = [];
  for (const item of items) {
    const existing = rows.find((row) => row.item === item.item);
    if (existing === undefined) {
      rows.push({ ...item });
      continue;
    }
    existing.quantity += item.quantity;
    existing.equipped = existing.equipped || item.equipped;
    existing.attuned = existing.attuned || item.attuned;
  }
  return rows;
}

export function purchaseTotal(purchases: readonly CharacterPurchase[]): number {
  return purchases.reduce((sum, purchase) => sum + purchase.costCp, 0);
}

/** Gold is what the packages pay minus what the player spent. A purchase list
 *  that outruns the packages leaves no gold but is kept for the warning. */
export function goldAfterPurchases(
  packagesGold: number,
  purchases: readonly CharacterPurchase[],
): number {
  return Math.max(0, packagesGold - purchaseTotal(purchases));
}

/** The findings the equipment step reports. They are warnings under the
 *  default rules and blockers only when strict rules are on. */
export function equipmentProblems(
  character: Character,
  content: CreationContent,
  t: Translate = defaultTranslate,
): string[] {
  const problems: string[] = [];
  const selected = chosenPackages(character, content, problems, t);
  const classPool = classPackages(content, character);
  const backgroundPool = backgroundPackages(content, character);
  problems.push(...duplicateProblems(character, selected, t));
  if (classPool.length > 0 && !hasOwnerKind(selected, 'class')) {
    problems.push(t({ key: 'problem.equipment.missingClassPackage' }));
  }
  if (backgroundPool.length > 0 && !hasOwnerKind(selected, 'background')) {
    problems.push(t({ key: 'problem.equipment.missingBackgroundPackage' }));
  }
  problems.push(...choiceProblems(selected, character, t));
  const declared = classPool.length > 0 || backgroundPool.length > 0;
  problems.push(...itemProblems(character, content, selected, declared, t));
  problems.push(...moneyProblems(character, selected, t));
  return problems;
}

function chosenPackages(
  character: Character,
  content: CreationContent,
  problems: string[],
  t: Translate,
): StartingEquipmentDetail[] {
  const selected: StartingEquipmentDetail[] = [];
  for (const ref of character.startingOptions) {
    const pkg = content.startingEquipment.find((entry) => entry.ref === ref);
    if (pkg === undefined) {
      problems.push(t({ key: 'problem.equipment.packageMissing', values: { ref } }));
      continue;
    }
    selected.push(pkg);
  }
  return selected;
}

function hasOwnerKind(
  packages: readonly StartingEquipmentDetail[],
  kind: StartingEquipmentDetail['ownerKind'],
): boolean {
  return packages.some((entry) => entry.ownerKind === kind);
}

function duplicateProblems(
  character: Character,
  selected: readonly StartingEquipmentDetail[],
  t: Translate,
): string[] {
  const problems: string[] = [];
  const classes = selected.filter((entry) => entry.ownerKind === 'class');
  if (classes.length > 1) problems.push(t({ key: 'problem.equipment.oneClass' }));
  const backgrounds = selected.filter((entry) => entry.ownerKind === 'background');
  if (backgrounds.length > 1) {
    problems.push(t({ key: 'problem.equipment.oneBackground' }));
  }
  const firstClass = character.classes[0];
  for (const pkg of classes) {
    if (firstClass !== undefined && pkg.owner !== firstClass.class) {
      problems.push(
        t({ key: 'problem.equipment.wrongClass', values: { name: pkg.name } }),
      );
    }
  }
  return problems;
}

function choiceProblems(
  selected: readonly StartingEquipmentDetail[],
  character: Character,
  t: Translate,
): string[] {
  const problems: string[] = [];
  for (const pkg of selected) {
    for (const entry of choiceEntries(pkg)) {
      const carried = character.items.filter((item) =>
        entry.from.some((option) => option.ref === item.item),
      );
      const wanted = entry.quantity ?? 0;
      if (carried.length < wanted) {
        problems.push(
          t({
            key: 'problem.equipment.ask',
            values: { package: pkg.name, count: wanted },
          }),
        );
      }
    }
  }
  return problems;
}

function itemProblems(
  character: Character,
  content: CreationContent,
  selected: readonly StartingEquipmentDetail[],
  declared: boolean,
  t: Translate,
): string[] {
  if (!declared) return [];
  const pool = packageRefs(selected);
  const problems: string[] = [];
  for (const item of character.items) {
    if (pool.has(item.item)) continue;
    if (character.purchases.some((purchase) => purchase.item === item.item)) continue;
    if (character.rules.allowCustomEquipment) {
      problems.push(
        t({
          key: 'problem.equipment.noPurchase',
          values: { item: itemName(item.item, content) },
        }),
      );
      continue;
    }
    problems.push(
      t({
        key: 'problem.equipment.outside',
        values: { item: itemName(item.item, content) },
      }),
    );
  }
  return problems;
}

function packageRefs(
  selected: readonly StartingEquipmentDetail[],
): Set<Ref> {
  const refs = new Set<Ref>();
  for (const pkg of selected) {
    for (const entry of pkg.entries) {
      if (entry.kind === 'item' && entry.item !== null) refs.add(entry.item);
      if (entry.kind !== 'choice') continue;
      for (const option of entry.from) refs.add(option.ref);
    }
  }
  return refs;
}

function moneyProblems(
  character: Character,
  selected: readonly StartingEquipmentDetail[],
  t: Translate,
): string[] {
  const problems: string[] = [];
  const gold = selected.reduce((sum, pkg) => sum + packageMoney(pkg), 0);
  const spent = purchaseTotal(character.purchases);
  if (spent > gold) problems.push(t({ key: 'problem.equipment.overSpent' }));
  const expected = goldAfterPurchases(gold, character.purchases);
  if (character.goldCp !== expected) {
    problems.push(
      t({
        key: 'problem.equipment.goldMismatch',
        values: { actual: character.goldCp, expected },
      }),
    );
  }
  return problems;
}

function itemName(ref: Ref, content: CreationContent): string {
  const detail = content.items.find((entry) => entry.ref === ref);
  if (detail === undefined) return ref;
  return detail.name;
}
