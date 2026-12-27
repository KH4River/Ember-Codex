import type { PackFeature, PackGrantedSpell, PackSubclass, PackTool } from '../models/ContentPack';
import type { ClassBlock, FeatureBlock, SubclassBlock } from './classEntries';
import type { ItemName } from './equipment';
import { joinLines, slug, titleCase, toParagraphs } from './prose';
import type { SpellTable } from './spellTables';
import type { DraftNote } from './types';

/** A class's features and subclasses, as the pack writes them. */

/** A spell by its name, and how the pack refers to it. */
export interface SpellName { name: string; ref: string }
export interface ClassVocabulary { skills: string[]; items?: ItemName[]; tools?: PackTool[]; spells?: SpellName[] }

const BULLET = /^•/;
/** These name the class's level table, which is read by itself. */
const CASTING = /^(spellcasting|pact magic)/i;
/** A feature that leans on a table, other than the class's own two. */
const NAMES_TABLE = /(?<!features |traits )\btables?\b|the listed spells/i;

export function packFeature(owner: string, feature: FeatureBlock, { spells = [] }: ClassVocabulary): PackFeature {
  const grantedSpells = grantedBy(feature, spells);
  return {
    key: `${owner}-${slug(feature.name)}`,
    name: feature.name,
    level: feature.level,
    description: [toParagraphs(feature.body, BULLET), ...feature.tables.map(tableText)].filter(Boolean).join('\n\n'),
    ...(grantedSpells.length > 0 && { grantedSpells }),
  };
}

export function packSubclass(subclass: SubclassBlock, packed: (owner: string, feature: FeatureBlock) => PackFeature): PackSubclass {
  const key = slug(subclass.name);
  return {
    key,
    name: subclass.name,
    unlockLevel: subclass.features[0]?.level ?? 3,
    features: subclass.features.map((feature) => packed(key, feature)),
  };
}

/** A table's rows as lines of text, under its caption where it is not the
 *  feature's only one. */
function tableText({ name, rows }: SpellTable): string {
  return [titleCase(name), ...rows.map(({ level, spells }) => `Level ${level}: ${spells.join(', ')}`)].join('\n');
}

/** One table's spells are always prepared. Of several, the player picks one. */
function grantedBy({ tables }: FeatureBlock, spells: SpellName[]): PackGrantedSpell[] {
  const [table, ...others] = tables;
  if (!table || others.length > 0) {
    return [];
  }
  return table.rows.flatMap(({ level, spells: names }) => names.map((name) =>
    ({ spell: spells.find((spell) => spell.name === name)!.ref, grantLevel: level, replaceable: false })));
}

/** What the features hold and the pack does not. */
export function partNotes(block: ClassBlock): DraftNote[] {
  const inside = block.subclasses.flatMap((subclass) => subclass.features);
  const unknown = [...block.features, ...inside].flatMap(({ name, tables }) =>
    tables.flatMap((table) => table.unknown.map((spell) => `${name}: ${spell}`)));
  const lost = (blocks: FeatureBlock[]) => blocks.filter(({ name }) => !CASTING.test(name))
    .filter(({ body, tables }) => NAMES_TABLE.test(joinLines(body)) && !tables.some((table) => table.rows.length > 0))
    .map(({ name }) => name);
  return [
    ...listed('unread-text', 'features', lost(block.features)),
    ...listed('unread-text', 'subclasses', lost(inside)),
    ...unknown.map((detail): DraftNote => ({ kind: 'unexpected-value', field: 'subclasses', detail })),
  ];
}

/** One note for all the features it is true of. */
export function listed(kind: DraftNote['kind'], field: string, names: string[]): DraftNote[] {
  if (names.length === 0) {
    return [];
  }
  return [{ kind, field, detail: names.join(', ') }];
}
