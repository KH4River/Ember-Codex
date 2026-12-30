import type { ClassTable } from './classTable';
import type { Line, Reread } from './types';

/** The model's reading of the pages the script was unsure of, by page number. */
export interface Readings {
  tables: Map<number, ClassTable>;
  traits: Map<number, Line[]>;
  itemRows: Map<number, string[]>;
  /** Pages of running text: of spells, feats and any name that looks misread. */
  lines: Map<number, Line[]>;
  /** What two readers made of a single entry's own picture, by its key. */
  entries: Map<string, Reread>;
}

export const NO_READINGS: Readings = { tables: new Map(), traits: new Map(), itemRows: new Map(), lines: new Map(), entries: new Map() };
