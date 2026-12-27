import type {
  AbilityCode,
  MasteryProperty,
  PackBackground,
  PackClass,
  PackFeat,
  PackInvocation,
  PackItem,
  PackMetamagic,
  PackSpecies,
  PackSpell,
  PackSubclassEntry,
  Ref,
  WeaponCategory,
  WeaponProperty,
} from './ContentPack';

/** Everything a player can write, by the table that holds it. */
export interface ContentEntries {
  item: PackItem;
  spell: PackSpell;
  feat: PackFeat;
  background: PackBackground;
  species: PackSpecies;
  subclass: PackSubclassEntry;
  class: PackClass;
  invocation: PackInvocation;
  metamagic: PackMetamagic;
}

export type ContentKind = keyof ContentEntries;

export const CONTENT_KINDS: readonly ContentKind[] = [
  'item',
  'spell',
  'feat',
  'background',
  'species',
  'subclass',
  'class',
  'invocation',
  'metamagic',
];

export type ContentEntry<K extends ContentKind = ContentKind> = ContentEntries[K];

/** One installed entry, as a list shows it. */
export interface PackEntrySummary {
  kind: ContentKind;
  ref: Ref;
  name: string;
  /** The slug of the pack that holds it. */
  pack: string;
  /** The class a subclass belongs to. */
  className: string | null;
  /** The subheading an item is listed under. */
  itemType: ItemType | null;
}

export type ItemType = 'weapon' | 'armour' | 'ammunition' | 'other';

/** What the player says about a pack of their own. */
export interface PackDetails {
  name: string;
  version: string;
  license: string | null;
  attribution: string | null;
}

/** Where a new entry goes: a pack of the player's, or one made with it. */
export type SaveTarget = { pack: string } | { newPack: PackDetails };

export interface SaveEntryRequest<K extends ContentKind = ContentKind> {
  target: SaveTarget;
  kind: K;
  /** Its key says which entry of the pack it replaces, if any. */
  entry: ContentEntries[K];
}

export type SaveEntryResult = { ok: true; ref: Ref } | { ok: false; problems: string[] };

export type SavePackResult = { ok: true; slug: string } | { ok: false; problems: string[] };

export type DeleteEntryResult = { ok: true } | { ok: false; problems: string[] };

/** The tables a form lists, so a player picks a row instead of typing a key. */
export const OPTION_TABLES = [
  'class',
  'subclass',
  'feature',
  'feat',
  'spell',
  'item',
  'skill',
  'tool',
  'language',
  'condition',
  'effect',
  'resource',
  'invocation',
  'metamagic',
] as const;

export type OptionTable = (typeof OPTION_TABLES)[number];

/** An installed row a form can name. */
export interface RowOption {
  ref: Ref;
  name: string;
  /** What tells it from a row of the same name: its owner, or its pack. */
  detail: string | null;
}

export interface SpellOption extends RowOption {
  level: number;
  school: string;
}

/** What the forms offer: the closed vocabulary, and the installed rows. */
export interface AuthoringOptions {
  abilities: AbilityCode[];
  categories: WeaponCategory[];
  damageTypes: string[];
  masteries: MasteryProperty[];
  properties: WeaponProperty[];
  rollScopes: string[];
  grantKinds: string[];
  /** Every installed item marked as ammunition. */
  ammunition: RowOption[];
  rows: Record<Exclude<OptionTable, 'spell'>, RowOption[]> & { spell: SpellOption[] };
}
