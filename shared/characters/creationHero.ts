import type { ClassChoice } from '../models/Character';

export interface HeroStartNotice {
  name: string;
  level: number;
}

/** The notice for a subclass that is usually taken from a higher level than
 *  the character has: its name and that level. It is only a notice; nothing
 *  stops the pick. */
export function heroStartNotice(
  classes: readonly ClassChoice[],
  selected: string | null,
  subclass: string | null,
  characterLevel: number,
): HeroStartNotice | null {
  if (selected === null || subclass === null) return null;
  const choice = classes
    .find((entry) => entry.ref === selected)
    ?.subclasses.find((entry) => entry.ref === subclass);
  const recommended = choice?.recommendedLevel;
  if (choice === undefined || recommended === undefined) return null;
  if (characterLevel >= recommended) return null;
  return { name: choice.name, level: recommended };
}
