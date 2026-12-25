/** D&D Beyond Basic Rules (2024), "Creating a Character", Character Advancement:
 *  "When your XP total equals or exceeds a number in the Experience Points
 *  column, you reach the corresponding level." Index 0 is level 1. */
export const XP_FOR_LEVEL: readonly number[] = [
  0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000,
  165000, 195000, 225000, 265000, 305000, 355000,
];

export const MAX_LEVEL = XP_FOR_LEVEL.length;

/** The XP a character needs to be at the given level (clamped to 1..20). */
export function xpMinimumForLevel(level: number): number {
  const clamped = Math.min(MAX_LEVEL, Math.max(1, Math.floor(level)));
  return XP_FOR_LEVEL[clamped - 1];
}

/** The level an XP total reaches. */
export function levelForXp(xp: number): number {
  let level = 1;
  while (level < MAX_LEVEL && xp >= XP_FOR_LEVEL[level]) level += 1;
  return level;
}

/** XP still missing for the next level, or null at level 20. */
export function xpToNextLevel(xp: number, level: number): number | null {
  if (level >= MAX_LEVEL) return null;
  return Math.max(0, xpMinimumForLevel(level + 1) - xp);
}

/** True when the XP total reaches a level above the character's. Only
 *  informs: milestone tables level without XP, and the player decides. */
export function hasXpForNextLevel(xp: number, level: number): boolean {
  return level < MAX_LEVEL && xp >= xpMinimumForLevel(level + 1);
}

/** XP after the character's level changes while it is being built. A total
 *  that sat on the old level's minimum moves to the new level's minimum; a
 *  total the player typed stays, unless it is now below the minimum. */
export function xpAfterLevelChange(xp: number, from: number, to: number): number {
  if (xp === xpMinimumForLevel(from)) return xpMinimumForLevel(to);
  return Math.max(xp, xpMinimumForLevel(to));
}
