import type { PackEffect } from '../models/ContentPack';

/** How the parts of several sentences become one. */

export function clashes(keys: string[]): boolean {
  return new Set(keys).size !== keys.length;
}

/** What tells two rows of one list apart where they are stored; never their
 *  amounts, so one speed or trait given twice is not two rows. */
function rowKey(field: string, row: unknown): string {
  const { kind, scope, ability, damageType, condition, skill } = row as Record<string, unknown>;
  return JSON.stringify([field, kind, scope, ability, damageType, condition, skill]);
}

/** Whether no value, and no stored row, is set by two sentences. */
export function mergeable(effects: Partial<PackEffect>[]): boolean {
  return !clashes(effects.flatMap((effect) => Object.entries(effect).flatMap(([field, value]) => {
    if (Array.isArray(value)) {
      return value.map((row) => rowKey(field, row));
    }
    return [field];
  })));
}

/** Lists of one kind add up; a lone value stands for itself. */
export function effectsOf(
  { key, name }: { key: string; name: string }, effects: Partial<PackEffect>[],
): { effects?: PackEffect[] } {
  if (effects.length === 0) {
    return {};
  }
  const merged: PackEffect = { key: `${key}-effect`, name, baseValue: 0 };
  for (const effect of effects) {
    for (const [field, value] of Object.entries(effect)) {
      const held = merged[field as keyof PackEffect];
      let next: unknown = value;
      if (Array.isArray(held)) {
        next = [...held, ...(value as unknown[])];
      }
      Object.assign(merged, { [field]: next });
    }
  }
  return { effects: [merged] };
}
