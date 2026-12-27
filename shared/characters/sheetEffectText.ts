import type { PackEffectTrait } from '../models/ContentPack';
import type {
  ActiveEffect,
  SheetData,
  SheetEffect,
  SheetEffectRollModifier,
} from '../models/Sheet';
import type { Translate } from '../packs/diagnostics';
import { signed } from './derive';
import {
  ABILITY_NAMES,
  INTERVAL_LABELS,
  RELATION_LABELS,
  ROLL_KIND_LABELS,
  SCOPE_LABELS,
  SENSE_LABELS,
  SPEED_LABELS,
  TRAIT_LABELS,
  conditionName,
  damageLabel,
  weaponPropertyLabel,
} from './sheetText';

/** A short sentence a player can read at the table. */
export function effectSummary(sheet: SheetData, effect: SheetEffect, t: Translate): string {
  const parts: string[] = [];
  for (const speed of effect.speeds) {
    if (speed.kind === 'walk' && speed.delta === 0) continue;
    parts.push(speedEffectText(speed, t));
  }
  for (const sense of effect.senses) {
    parts.push(
      t({
        key: 'sheet.effect.sense',
        values: {
          kind: t({ key: SENSE_LABELS[sense.kind] }),
          range: sense.rangeFeet,
        },
      })
    );
  }
  for (const modifier of effect.abilityModifiers) {
    if (modifier.amount === 0) continue;
    parts.push(
      t({
        key: 'sheet.effect.abilityModifier',
        values: {
          ability: t({ key: ABILITY_NAMES[modifier.ability] }),
          amount: signed(modifier.amount),
        },
      })
    );
  }
  for (const roll of effect.rollModifiers) {
    parts.push(rollText(roll, t));
  }
  if (effect.critThreshold !== null) {
    parts.push(
      t({
        key: 'sheet.effect.critical',
        values: { threshold: effect.critThreshold },
      })
    );
  }
  if (effect.weaponProperties.length > 0) {
    parts.push(
      t({
        key: 'sheet.effect.weaponProperties',
        values: {
          list: effect.weaponProperties.map((code) => weaponPropertyLabel(code, t)).join(', '),
        },
      })
    );
  }
  for (const modifier of effect.conditionModifiers) {
    parts.push(
      t({
        key: 'sheet.effect.condition',
        values: {
          relation: t({ key: RELATION_LABELS[modifier.relation] }),
          condition: conditionName(sheet, modifier.condition, t),
        },
      })
    );
  }
  for (const modifier of effect.damageModifiers) {
    parts.push(
      t({
        key: 'sheet.effect.damageModifier',
        values: {
          relation: t({ key: RELATION_LABELS[modifier.relation] }),
          type: damageLabel(modifier.damageType, t),
        },
      })
    );
  }
  if (effect.saveProficiencies.length > 0) {
    parts.push(
      t({
        key: 'sheet.effect.saveProficiency',
        values: {
          list: effect.saveProficiencies
            .map((ability) => t({ key: ABILITY_NAMES[ability] }))
            .join(', '),
        },
      })
    );
  }
  if (effect.extraActions === 1) {
    parts.push(t({ key: 'sheet.effect.extraActionOne' }));
  } else if (effect.extraActions > 1) {
    parts.push(
      t({
        key: 'sheet.effect.extraActions',
        values: { amount: effect.extraActions },
      })
    );
  }
  if (effect.hpMaxBonus > 0) {
    parts.push(t({ key: 'sheet.effect.hpMax', values: { amount: effect.hpMaxBonus } }));
  }
  for (const trait of effect.traits ?? []) parts.push(traitText(trait, t));
  if (effect.recharge !== null) {
    parts.push(
      t({
        key: 'sheet.effect.recharge',
        values: {
          max: effect.recharge.max,
          interval: t({ key: INTERVAL_LABELS[effect.recharge.interval] }),
        },
      })
    );
  }
  if (parts.length === 0) return t({ key: 'sheet.noNumericEffect' });
  return parts.join(' · ');
}

function traitText(trait: PackEffectTrait, t: Translate): string {
  let ability = '';
  if (trait.ability !== undefined) ability = t({ key: ABILITY_NAMES[trait.ability] });
  return t({ key: TRAIT_LABELS[trait.kind], values: { amount: trait.amount ?? 0, ability } });
}

/** A set speed reads as the mode it names: a delta for walk, and "equal to
 *  your Speed" for the modes Roving and Dragon Wings add. */
function speedEffectText(speed: SheetEffect['speeds'][number], t: Translate): string {
  const kind = t({ key: SPEED_LABELS[speed.kind] });
  if (speed.kind === 'walk') {
    return t({
      key: 'sheet.effect.speed',
      values: { amount: signed(speed.delta) },
    });
  }
  if (speed.delta === 0) {
    return t({ key: 'sheet.effect.speedEqual', values: { kind } });
  }
  return t({
    key: 'sheet.effect.speedKind',
    values: { kind, amount: signed(speed.delta) },
  });
}

/** The numbers an open window contributes, read from the effect it names. */
export function activeEffectSummary(sheet: SheetData, effect: ActiveEffect, t: Translate): string {
  if (effect.effect === null) return '';
  const content = sheet.effects.find((entry) => entry.ref === effect.effect);
  if (content === undefined) return '';
  return effectSummary(sheet, content, t);
}

function rollText(roll: SheetEffectRollModifier, t: Translate): string {
  const label = t({ key: SCOPE_LABELS[roll.scope] });
  if (roll.kind === 'flat') return `${label} ${signed(roll.amount)}`;
  if (roll.kind === 'dice') {
    return `${label} ${roll.dice ?? t({ key: 'sheet.rollKind.dice' })}`;
  }
  return `${label} ${t({ key: ROLL_KIND_LABELS[roll.kind] })}`;
}
