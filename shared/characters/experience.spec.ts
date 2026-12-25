import { describe, expect, it } from 'vitest';

import { proficiencyBonusFor } from './derive';
import {
  hasXpForNextLevel,
  levelForXp,
  xpAfterLevelChange,
  xpMinimumForLevel,
  xpToNextLevel,
  XP_FOR_LEVEL,
} from './experience';

describe('experience table', () => {
  it('holds the 2024 Character Advancement column', () => {
    expect(XP_FOR_LEVEL).toEqual([
      0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000,
      165000, 195000, 225000, 265000, 305000, 355000,
    ]);
  });

  it('maps each threshold to its level and the XP just below to the one before', () => {
    for (let level = 1; level <= 20; level += 1) {
      expect(levelForXp(xpMinimumForLevel(level))).toBe(level);
      if (level > 1) expect(levelForXp(xpMinimumForLevel(level) - 1)).toBe(level - 1);
    }
    expect(levelForXp(999999)).toBe(20);
  });

  it('matches the table proficiency bonus column', () => {
    const column = [2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6];
    column.forEach((bonus, index) => expect(proficiencyBonusFor(index + 1)).toBe(bonus));
  });

  it('counts the XP still missing, and none at level 20', () => {
    expect(xpToNextLevel(0, 1)).toBe(300);
    expect(xpToNextLevel(250, 1)).toBe(50);
    expect(xpToNextLevel(400, 1)).toBe(0);
    expect(xpToNextLevel(355000, 20)).toBeNull();
  });

  it('says when the XP reaches a level above the character', () => {
    expect(hasXpForNextLevel(299, 1)).toBe(false);
    expect(hasXpForNextLevel(300, 1)).toBe(true);
    expect(hasXpForNextLevel(300, 2)).toBe(false);
    expect(hasXpForNextLevel(400000, 20)).toBe(false);
  });

  it('moves a minimum total with the level and keeps a typed one above it', () => {
    expect(xpAfterLevelChange(0, 1, 3)).toBe(900);
    expect(xpAfterLevelChange(900, 3, 1)).toBe(0);
    expect(xpAfterLevelChange(1000, 3, 1)).toBe(1000);
    expect(xpAfterLevelChange(100, 1, 3)).toBe(900);
  });
});
