import type {
  CharacterItem,
  CharacterPurchase,
  CreationContent,
  ItemDetail,
  StartingEquipmentDetail,
  StartingEquipmentEntry,
} from '../models/Character';
import type { Ref } from '../models/ContentPack';
import type { EquipmentState } from './creationChanges';
import type { Translate } from './creationSources';
import {
  choiceEntries,
  choiceKey,
  goldAfterPurchases,
  mergeItems,
  packageMoney,
  packageSelection,
  purchaseTotal,
} from './equipment';
import type { ItemType } from '../models/Authoring';
import { groupByType } from './homebrewList';
import { codeText } from '../authoring/context';
import { matchesName } from './listRows';
import { join } from './sheetText';

/** 2024: a creature can be attuned to at most three items at a time, unless a
 *  feature says more. */
export const ATTUNEMENT_CAP = 3;

/** Nested picks by package entry. The character stores only the items. */
export type PackagePicks = Readonly<Record<string, readonly Ref[]>>;

export interface EquipmentInputs extends EquipmentState {
  content: CreationContent;
  classPackages: readonly StartingEquipmentDetail[];
  backgroundPackages: readonly StartingEquipmentDetail[];
  allowCustomEquipment: boolean;
  /** The magic items the character can attune to. */
  attunementCap: number;
  /** The picks made while the step is open. */
  picks: PackagePicks;
}

export type EquipmentResult =
  | { change: EquipmentState; picks: PackagePicks }
  | { warning: string }
  | null;

/** What the step remembers between presses. */
export interface EquipmentMemory {
  picks: PackagePicks;
  warning: string | null;
}

export interface PackageRow {
  ref: Ref;
  name: string;
  contents: string;
  money: string;
  selected: boolean;
}

export interface PackageChoice {
  key: string;
  pkg: Ref;
  packageName: string;
  entryNo: number;
  quantity: number;
  options: { ref: Ref; name: string; checked: boolean }[];
}

export interface ItemRow {
  ref: Ref;
  name: string;
  price: string;
  /** The price, and a weapon's damage beside it. */
  detail: string;
  /** What the packages give; `quantity` adds what was bought. */
  floor: number;
  quantity: number;
  /** Whether one fewer is allowed. */
  removable: boolean;
}

export interface ItemGroup {
  type: ItemType;
  label: string;
  rows: ItemRow[];
}

export interface CarriedRow {
  ref: Ref;
  name: string;
  quantity: number;
  equipped: boolean;
  attuned: boolean;
  attunable: boolean;
}

export interface EquipmentView {
  /** No package for the class or the background: items are added by hand. */
  manualFallback: boolean;
  customAllowed: boolean;
  classPackages: PackageRow[];
  backgroundPackages: PackageRow[];
  /** What to tell the player when only one of class and background has
   *  packages: the other adds its items by hand. Empty otherwise. */
  notices: string[];
  choices: PackageChoice[];
  /** Empty when every declared package is chosen. */
  missingLabel: string;
  gold: string;
  /** A search is on, so its groups are shown open. */
  searching: boolean;
  /** Every type; only those with a match while searching. */
  groups: ItemGroup[];
  carried: CarriedRow[];
  attunedCount: number;
}

/** The picks the character already shows: for each choice of a chosen package,
 *  the pick made here, else the carried copies of its options, handed out entry
 *  by entry after what the packages give outright and what was bought. A
 *  package not chosen gets no record, so it takes its defaults. */
export function recordedPicks(inputs: EquipmentInputs): PackagePicks {
  const selected = selectedPackages(inputs);
  const spare = new Map<Ref, number>();
  for (const item of inputs.items) spare.set(item.item, item.quantity);
  const take = (ref: Ref, quantity: number) => spare.set(ref, (spare.get(ref) ?? 0) - quantity);
  for (const pkg of selected) {
    for (const entry of pkg.entries) {
      if (entry.kind === 'item' && entry.item !== null) take(entry.item, entry.quantity ?? 1);
    }
  }
  for (const purchase of inputs.purchases) take(purchase.item, purchase.quantity);

  // Every pick made here is taken before any is inferred from what is left.
  const open: { key: string; entry: StartingEquipmentEntry }[] = [];
  for (const pkg of selected) {
    for (const entry of choiceEntries(pkg)) {
      const key = choiceKey(pkg, entry);
      const made = inputs.picks[key];
      if (made === undefined) open.push({ key, entry });
      else for (const ref of made) take(ref, 1);
    }
  }
  const picks: Record<string, readonly Ref[]> = { ...inputs.picks };
  for (const { key, entry } of open) {
    const chosen = entry.from
      .map((option) => option.ref)
      .filter((ref) => (spare.get(ref) ?? 0) > 0)
      .slice(0, entry.quantity ?? 0);
    picks[key] = chosen;
    for (const ref of chosen) take(ref, 1);
  }
  return picks;
}

export function equipmentView(
  inputs: EquipmentInputs,
  filter: string,
  t: Translate
): EquipmentView {
  const picks = recordedPicks(inputs);
  const selected = selectedPackages(inputs);
  const row = (pkg: StartingEquipmentDetail) => packageRow(inputs, pkg, t);
  return {
    manualFallback: isManual(inputs),
    customAllowed: isCustomAllowed(inputs),
    classPackages: inputs.classPackages.map(row),
    backgroundPackages: inputs.backgroundPackages.map(row),
    notices: noPackageNotices(inputs, t),
    choices: selected.flatMap((pkg) =>
      choiceEntries(pkg).map((entry) => packageChoice(pkg, entry, picks))
    ),
    missingLabel: missingLabel(inputs, selected, t),
    gold: formatCopper(inputs.goldCp, t),
    searching: isSearching(filter),
    groups: shopGroups(inputs, filter, picks, t),
    carried: carriedRows(inputs),
    attunedCount: attunedCount(inputs),
  };
}

export function selectPackage(
  inputs: EquipmentInputs,
  kind: StartingEquipmentDetail['ownerKind'],
  ref: Ref
): EquipmentResult {
  let pool = inputs.backgroundPackages;
  if (kind === 'class') pool = inputs.classPackages;
  const options = inputs.startingOptions.filter(
    (option) => !pool.some((pkg) => pkg.ref === option)
  );
  options.push(ref);
  const recorded = recordedPicks(inputs);
  return {
    change: publish(inputs, options, inputs.purchases, recorded),
    picks: rememberReplaced(inputs, pool, ref, recorded),
  };
}

export function togglePackageChoice(
  inputs: EquipmentInputs,
  pkgRef: Ref,
  entryNo: number,
  ref: Ref,
  checked: boolean,
  t: Translate
): EquipmentResult {
  const pkg = selectedPackages(inputs).find((entry) => entry.ref === pkgRef);
  const entry = pkg?.entries.find((candidate) => candidate.entryNo === entryNo);
  if (pkg === undefined || entry === undefined) return null;
  const recorded = recordedPicks(inputs);
  const key = choiceKey(pkg, entry);
  const next = new Set(recorded[key]);
  if (checked) next.add(ref);
  else next.delete(ref);
  const quantity = entry.quantity ?? 0;
  if (next.size > quantity) {
    const values = { package: pkg.name, quantity };
    return { warning: t({ key: 'creation.equipment.packageQuantity', values }) };
  }
  const chosen = [...next];
  const picks = { ...recorded, [key]: chosen };
  return {
    change: publish(inputs, inputs.startingOptions, inputs.purchases, picks),
    picks: { ...inputs.picks, [key]: chosen },
  };
}

/** Package items are free, so a quantity below the package amount is not a
 *  sale; dropping gear belongs to the sheet. Above it, the difference is a
 *  purchase recorded in the ledger. */
export function setItemQuantity(
  inputs: EquipmentInputs,
  ref: Ref,
  value: string,
  t: Translate
): EquipmentResult {
  const quantity = Number(value);
  if (!Number.isInteger(quantity) || quantity < 0) return null;
  if (isManual(inputs)) return unchangedPicks(inputs, manualQuantity(inputs, ref, quantity));
  const recorded = recordedPicks(inputs);
  const selected = selectedPackages(inputs);
  const floor = quantityOf(packageSelection(selected, inputs.content, recorded).items, ref);
  if (quantity < floor) return { warning: t({ key: 'creation.equipment.packageFloor' }) };
  if (!isCustomAllowed(inputs)) return { warning: t({ key: 'creation.equipment.customOff' }) };
  const added = quantity - floor;
  const cost = added * (detailFor(inputs, ref)?.costCp ?? 0);
  const purchases = inputs.purchases.filter((entry) => entry.item !== ref);
  const gold = selected.reduce((sum, pkg) => sum + packageMoney(pkg), 0);
  const remaining = Math.max(0, gold - purchaseTotal(purchases));
  if (cost > remaining) {
    const values = { cost: formatCopper(cost, t), remaining: formatCopper(remaining, t) };
    return { warning: t({ key: 'creation.equipment.cost', values }) };
  }
  if (added > 0) purchases.push({ item: ref, quantity: added, costCp: cost });
  return unchangedPicks(inputs, publish(inputs, inputs.startingOptions, purchases, recorded));
}

/** One more or one fewer of an item. */
export function stepItem(
  inputs: EquipmentInputs,
  ref: Ref,
  delta: number,
  t: Translate
): EquipmentResult {
  const granted = packageSelection(selectedPackages(inputs), inputs.content, recordedPicks(inputs));
  const quantity = shownQuantity(inputs, ref, quantityOf(granted.items, ref));
  return setItemQuantity(inputs, ref, String(quantity + delta), t);
}

/** A refusal is shown; a change clears it and remembers its picks. */
export function applyEquipment(
  memory: EquipmentMemory,
  result: EquipmentResult
): { memory: EquipmentMemory; change: EquipmentState | null } {
  if (result === null) return { memory, change: null };
  if ('warning' in result) {
    return { memory: { ...memory, warning: result.warning }, change: null };
  }
  return { memory: { picks: result.picks, warning: null }, change: result.change };
}

export function setEquipped(inputs: EquipmentInputs, ref: Ref, equipped: boolean): EquipmentResult {
  return unchangedPicks(inputs, withItem(inputs, ref, { equipped }));
}

/** An attunement past the cap is refused here as well as by the view, so a caller
 *  cannot get past the cap. */
export function setAttuned(
  inputs: EquipmentInputs,
  ref: Ref,
  attuned: boolean,
  t: Translate
): EquipmentResult {
  const existing = inputs.items.find((entry) => entry.item === ref);
  if (existing === undefined) return null;
  if (attuned && !existing.attuned && attunedCount(inputs) >= inputs.attunementCap) {
    const values = { cap: inputs.attunementCap };
    return { warning: t({ key: 'creation.equipment.attunementCap', values }) };
  }
  return unchangedPicks(inputs, withItem(inputs, ref, { attuned }));
}

/** Coins are stored in copper; gold shows when it divides evenly. */
export function formatCopper(copper: number, t: Translate): string {
  if (copper % 100 === 0) {
    return t({ key: 'creation.currency.gp', values: { amount: copper / 100 } });
  }
  return t({ key: 'creation.currency.cp', values: { amount: copper } });
}

function unchangedPicks(inputs: EquipmentInputs, change: EquipmentState): EquipmentResult {
  return { change, picks: inputs.picks };
}

/** So choosing a replaced package again restores what it held. */
function rememberReplaced(
  inputs: EquipmentInputs,
  pool: readonly StartingEquipmentDetail[],
  chosen: Ref,
  recorded: PackagePicks
): PackagePicks {
  const picks: Record<string, readonly Ref[]> = { ...inputs.picks };
  for (const pkg of pool) {
    if (pkg.ref === chosen) continue;
    for (const entry of choiceEntries(pkg)) {
      const key = choiceKey(pkg, entry);
      if (recorded[key] !== undefined) picks[key] = recorded[key];
    }
  }
  return picks;
}

function allPackages(inputs: EquipmentInputs): StartingEquipmentDetail[] {
  return [...inputs.classPackages, ...inputs.backgroundPackages];
}

function packagesFor(inputs: EquipmentInputs, refs: readonly Ref[]): StartingEquipmentDetail[] {
  const pools = allPackages(inputs);
  return refs
    .map((ref) => pools.find((pkg) => pkg.ref === ref))
    .filter((pkg): pkg is StartingEquipmentDetail => pkg !== undefined);
}

function selectedPackages(inputs: EquipmentInputs): StartingEquipmentDetail[] {
  return packagesFor(inputs, inputs.startingOptions);
}

/** With no package at all the step is a manual list, so a homebrew class and
 *  background are not blocked. When only one of them has packages, those are
 *  offered and the other is filled by hand. */
function isManual(inputs: EquipmentInputs): boolean {
  return inputs.classPackages.length === 0 && inputs.backgroundPackages.length === 0;
}

function isCustomAllowed(inputs: EquipmentInputs): boolean {
  const missingOne = inputs.classPackages.length === 0 || inputs.backgroundPackages.length === 0;
  return inputs.allowCustomEquipment || missingOne;
}

function noPackageNotices(inputs: EquipmentInputs, t: Translate): string[] {
  if (isManual(inputs)) return [];
  const notices: string[] = [];
  if (inputs.classPackages.length === 0) {
    notices.push(t({ key: 'creation.equipment.noClassPackage' }));
  }
  if (inputs.backgroundPackages.length === 0) {
    notices.push(t({ key: 'creation.equipment.noBackgroundPackage' }));
  }
  return notices;
}

function packageRow(
  inputs: EquipmentInputs,
  pkg: StartingEquipmentDetail,
  t: Translate
): PackageRow {
  const money = packageMoney(pkg);
  let label = t({ key: 'creation.equipment.noGold' });
  if (money !== 0) label = formatCopper(money, t);
  return {
    ref: pkg.ref,
    name: pkg.name,
    contents: contentsLabel(pkg, t),
    money: label,
    selected: inputs.startingOptions.includes(pkg.ref),
  };
}

function contentsLabel(pkg: StartingEquipmentDetail, t: Translate): string {
  const parts: string[] = [];
  for (const entry of pkg.entries) {
    if (entry.kind === 'item' && entry.name !== null) {
      const values = { name: entry.name, quantity: entry.quantity ?? 1 };
      parts.push(t({ key: 'creation.equipment.itemCount', values }));
    }
    if (entry.kind === 'choice') {
      const values = { quantity: entry.quantity ?? 0 };
      parts.push(t({ key: 'creation.equipment.chooseCount', values }));
    }
  }
  if (parts.length === 0) return t({ key: 'creation.equipment.noItem' });
  return parts.join(', ');
}

function packageChoice(
  pkg: StartingEquipmentDetail,
  entry: StartingEquipmentEntry,
  picks: PackagePicks
): PackageChoice {
  const key = choiceKey(pkg, entry);
  return {
    key,
    pkg: pkg.ref,
    packageName: pkg.name,
    entryNo: entry.entryNo,
    quantity: entry.quantity ?? 0,
    options: entry.from.map((option) => ({
      ref: option.ref,
      name: option.name,
      checked: picks[key]?.includes(option.ref) === true,
    })),
  };
}

/** A declared package is not a blocker by default, but the step says which
 *  choice is still open. */
function missingLabel(
  inputs: EquipmentInputs,
  selected: readonly StartingEquipmentDetail[],
  t: Translate
): string {
  const missing: string[] = [];
  const has = (kind: StartingEquipmentDetail['ownerKind']) =>
    selected.some((pkg) => pkg.ownerKind === kind);
  if (inputs.classPackages.length > 0 && !has('class')) {
    missing.push(t({ key: 'creation.equipment.missingClass' }));
  }
  if (inputs.backgroundPackages.length > 0 && !has('background')) {
    missing.push(t({ key: 'creation.equipment.missingBackground' }));
  }
  if (missing.length === 2) return t({ key: 'creation.equipment.missingBoth' });
  return missing[0] ?? '';
}

function isSearching(filter: string): boolean {
  return filter.trim() !== '';
}

function shopGroups(
  inputs: EquipmentInputs,
  filter: string,
  picks: PackagePicks,
  t: Translate
): ItemGroup[] {
  const granted = packageSelection(selectedPackages(inputs), inputs.content, picks).items;
  const found = inputs.content.items.filter((item) => matchesName(item.name, filter));
  const groups = groupByType(found).map(({ type, label, items }) => ({
    type,
    label: t({ key: label }),
    rows: items.map((item) => itemRow(inputs, item, quantityOf(granted, item.ref), t)),
  }));
  if (!isSearching(filter)) return groups;
  return groups.filter((group) => group.rows.length > 0);
}

function itemRow(inputs: EquipmentInputs, item: ItemDetail, floor: number, t: Translate): ItemRow {
  const price = priceLabel(item, t);
  const quantity = shownQuantity(inputs, item.ref, floor);
  return {
    ref: item.ref,
    name: item.name,
    price,
    detail: join(price, damageLabel(item, t)),
    floor,
    quantity,
    removable: quantity > lowestQuantity(inputs, floor),
  };
}

function damageLabel({ weapon }: ItemDetail, t: Translate): string {
  if (weapon === null) return '';
  return `${weapon.damageDice} ${codeText(weapon.damageType, t)}`;
}

/** By hand there is no package amount to keep. */
function lowestQuantity(inputs: EquipmentInputs, floor: number): number {
  if (isManual(inputs)) return 0;
  return floor;
}

/** By hand, the carried copies; otherwise what the packages give and what was
 *  bought. */
function shownQuantity(inputs: EquipmentInputs, ref: Ref, floor: number): number {
  if (isManual(inputs)) return quantityOf(inputs.items, ref);
  return floor + quantityOf(inputs.purchases, ref);
}

function carriedRows(inputs: EquipmentInputs): CarriedRow[] {
  return inputs.items.map((item) => {
    const detail = detailFor(inputs, item.item);
    return {
      ref: item.item,
      name: detail?.name ?? item.item,
      quantity: item.quantity,
      equipped: item.equipped,
      attuned: item.attuned,
      attunable: detail?.requiresAttunement === true,
    };
  });
}

function priceLabel(item: ItemDetail, t: Translate): string {
  if (item.costCp === 0) return t({ key: 'creation.equipment.free' });
  const values = { cost: formatCopper(item.costCp, t) };
  return t({ key: 'creation.equipment.each', values });
}

/** Package rows, purchased rows and anything carried outside both: an imported
 *  item is kept, never dropped. */
function publish(
  inputs: EquipmentInputs,
  startingOptions: readonly Ref[],
  purchases: readonly CharacterPurchase[],
  picks: PackagePicks
): EquipmentState {
  const selection = packageSelection(packagesFor(inputs, startingOptions), inputs.content, picks);
  const managed = packageRefs(allPackages(inputs));
  for (const purchase of inputs.purchases) managed.add(purchase.item);
  const kept = inputs.items.filter((item) => !managed.has(item.item));
  const bought = purchases.map((purchase) => ({
    item: purchase.item,
    quantity: purchase.quantity,
    equipped: isWorn(detailFor(inputs, purchase.item)),
    attuned: false,
  }));
  const items = mergeItems([...selection.items, ...bought, ...kept]).map((item) => {
    const existing = inputs.items.find((entry) => entry.item === item.item);
    if (existing === undefined) return item;
    return { ...item, equipped: existing.equipped, attuned: existing.attuned };
  });
  return {
    items,
    goldCp: goldAfterPurchases(selection.goldCp, purchases),
    startingOptions: [...startingOptions],
    purchases: [...purchases],
  };
}

/** Every package the pools know about, so a switch removes the old one's
 *  items. */
function packageRefs(packages: readonly StartingEquipmentDetail[]): Set<Ref> {
  const refs = new Set<Ref>();
  for (const pkg of packages) {
    for (const entry of pkg.entries) {
      if (entry.kind === 'item' && entry.item !== null) refs.add(entry.item);
      if (entry.kind !== 'choice') continue;
      for (const option of entry.from) refs.add(option.ref);
    }
  }
  return refs;
}

/** With no package there is no gold to spend, so the manual list adds free. */
function manualQuantity(inputs: EquipmentInputs, ref: Ref, quantity: number): EquipmentState {
  const items = inputs.items.filter((entry) => entry.item !== ref);
  if (quantity > 0) {
    const existing = inputs.items.find((entry) => entry.item === ref);
    items.push({
      item: ref,
      quantity,
      equipped: existing?.equipped === true || isWorn(detailFor(inputs, ref)),
      attuned: existing?.attuned === true,
    });
  }
  return { ...stateOf(inputs), items };
}

function withItem(
  inputs: EquipmentInputs,
  ref: Ref,
  change: Partial<CharacterItem>
): EquipmentState {
  const items = inputs.items.map((entry) => {
    if (entry.item !== ref) return entry;
    return { ...entry, ...change };
  });
  return { ...stateOf(inputs), items };
}

function stateOf(inputs: EquipmentInputs): EquipmentState {
  return {
    items: [...inputs.items],
    goldCp: inputs.goldCp,
    startingOptions: [...inputs.startingOptions],
    purchases: [...inputs.purchases],
  };
}

function isWorn(detail: ItemDetail | undefined): boolean {
  return detail !== undefined && (detail.armour !== null || detail.weapon !== null);
}

function detailFor(inputs: EquipmentInputs, ref: Ref): ItemDetail | undefined {
  return inputs.content.items.find((entry) => entry.ref === ref);
}

function quantityOf(rows: readonly { item: Ref; quantity: number }[], ref: Ref): number {
  return rows.filter((entry) => entry.item === ref).reduce((sum, entry) => sum + entry.quantity, 0);
}

function attunedCount(inputs: EquipmentInputs): number {
  return inputs.items.filter((entry) => entry.attuned).length;
}
