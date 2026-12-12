import type { ActiveEffect } from '../models/Sheet';

/** An effect that needed concentration ends with it. */
export function withoutConcentration(
  effects: readonly ActiveEffect[],
  concentration: { name: string } | null,
): ActiveEffect[] {
  if (concentration === null) return [...effects];
  return effects.filter(
    (effect) => !(effect.concentration && effect.name === concentration.name),
  );
}
