import type { SheetCombatSave, SheetData } from '../models/Sheet';

/** The part of the sheet that is stored: what the player changed. Content and
 *  derived numbers are read again on the next load. */
export function toCombatSave(sheet: SheetData): SheetCombatSave {
  return {
    hp: sheet.character.hp,
    experiencePoints: sheet.character.experiencePoints,
    inspiration: sheet.character.inspiration,
    rests: sheet.character.rests,
    items: sheet.character.items,
    goldCp: sheet.character.goldCp,
    coins: sheet.character.coins,
    resources: sheet.resources.map((resource) => ({
      resource: resource.ref,
      spent: resource.spent,
      maxOverride: resource.maxOverride,
      shortRestGeneration: resource.shortRestGeneration,
      longRestGeneration: resource.longRestGeneration,
      ...(resource.restsLeft == null ? {} : { restsLeft: resource.restsLeft }),
    })),
    activeEffects: sheet.activeEffects,
    concentration: sheet.concentration,
    combat: sheet.combat,
    conditions: sheet.conditions,
    uses: sheet.uses,
    actionUses: sheet.actionUses,
    spellSlots: sheet.spellSlots,
    rollLog: sheet.rollLog,
    armourClassOverride: sheet.character.rules.armourClassOverride,
    speedOverride: sheet.character.rules.speedOverride,
    rollPreferences: sheet.character.rules.rollPreferences,
    shortcuts: sheet.character.rules.shortcuts,
  };
}
