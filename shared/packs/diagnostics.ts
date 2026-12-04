import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { ClosedTable, KeyedTable } from './references';

/**
 * How a pack diagnostic is worded. The importer produces sentences, not keys,
 * so the refusal the player reads is in the language the request named; the
 * default keeps a direct call and the tests English.
 */

/** The catalogue a diagnostic speaks. */
export type Translate = (message: MessageRef) => string;

export const defaultTranslate: Translate = (message) => translate(EN, message);

/** The catalogue's name for a table: "damage_type" -> "damage type". For prose
 *  only, never for SQL. */
export function tableName(table: KeyedTable | ClosedTable, t: Translate): string {
  return t({ key: `pack.table.${table}` });
}
