import type {
  PackEffect, PackFeature, PackFeatureChoice, PackInvocationSpell, PackMetamagicEffect,
} from '../models/ContentPack';
import type { PackAbilityAction, PackResource } from '../models/Sheet';
import { ACTIVATION_LABELS, RELATION_LABELS, SENSE_LABELS, SPEED_LABELS, TRAIT_LABELS } from '../characters/sheetText';
import { abilityLabel, skillLabel } from '../i18n/vocabulary';
import type { Translate } from './diagnostics';
import type { ReviewEntry, ReviewKind } from './review';
import { applied } from '../pdf-import/proposals';
import type { DraftNote } from '../pdf-import/types';

/** What an entry will do on the sheet, in lines to hold against its text. */

interface Mechanics {
  name?: string;
  features?: PackFeature[];
  options?: PackFeature[];
  effects?: PackEffect[];
  choices?: PackFeatureChoice[];
  resources?: PackResource[];
  actions?: PackAbilityAction[];
  freeSpells?: PackInvocationSpell[];
  effect?: PackMetamagicEffect;
}

/** What accepting a note's proposal would add, shown on an entry of its own. */
export function proposalLines(entry: ReviewEntry, { proposal }: DraftNote, t: Translate): string[] {
  const made = applied({ key: entry.entry.key, name: entry.entry.name }, proposal ?? {});
  let kind: ReviewKind = 'feats';
  if (proposal?.cast) {
    kind = 'metamagics';
  }
  const lines = made ? mechanicLines({ ...entry, kind, effects: [], entry: made as unknown as ReviewEntry['entry'] }, t) : [];
  if (lines.length > 0) {
    return lines;
  }
  return [t({ key: 'review.noEffect' })];
}

export function mechanicLines(entry: ReviewEntry, t: Translate): string[] {
  const held = entry.entry as Mechanics;
  if (entry.kind === 'species') {
    return (held.features ?? []).flatMap((feature) =>
      linesOf(feature as Mechanics, entry, t).map((line) => `${feature.name}: ${line}`));
  }
  if (entry.kind === 'metamagics') {
    return castLines(held.effect, t);
  }
  if (entry.kind === 'feats' || entry.kind === 'invocations') {
    return linesOf(held, entry, t);
  }
  return [];
}

function linesOf(held: Mechanics, entry: ReviewEntry, t: Translate): string[] {
  const opened = (entry.effects ?? []).filter(({ key }) => held.actions?.some((action) => action.key === key));
  return [
    ...[...(held.effects ?? []), ...opened].flatMap((effect) => effectLines(effect, t)),
    ...(held.choices ?? []).map((choice) => choiceLine(choice, t)),
    ...(held.resources ?? []).map((resource) => t({ key: 'review.read.uses', values: { name: resource.name } })),
    ...(held.actions ?? []).map((action) =>
      t({ key: 'review.read.action', values: { activation: t({ key: ACTIVATION_LABELS[action.activation] }) } })),
    ...(held.freeSpells ?? []).map((spell) => spellLine(spell, entry, t)),
  ];
}

function effectLines(effect: PackEffect, t: Translate): string[] {
  const ability = (code: string) => abilityLabel(code, code, t);
  return [
    ...(effect.speeds ?? []).map(({ kind = 'walk', speedDelta }) => {
      if (speedDelta === 0) {
        return t({ key: 'sheet.effect.speedEqual', values: { kind: t({ key: SPEED_LABELS[kind] }) } });
      }
      return t({ key: 'sheet.effect.speed', values: { amount: `+${speedDelta}` } });
    }),
    ...(effect.senses ?? []).map((sense) => t({
      key: 'sheet.effect.sense', values: { kind: t({ key: SENSE_LABELS[sense.kind] }), range: sense.rangeFeet },
    })),
    ...(effect.damageModifiers ?? []).flatMap((one) => ('damageType' in one
      ? [t({ key: 'sheet.effect.damageModifier', values: {
        relation: t({ key: RELATION_LABELS[one.relation] }), type: t({ key: `damage.${one.damageType}` as 'damage.acid' }),
      } })] : [])),
    ...(effect.hpMaxPerLevel ? [t({ key: 'review.read.hpPerLevel', values: { amount: effect.hpMaxPerLevel } })] : []),
    ...(effect.armourClass ? [armourLine(effect.armourClass, t)] : []),
    ...(effect.weaponStyle?.twoHandedMinimum
      ? [t({ key: 'review.read.twoHanded', values: { amount: effect.weaponStyle.twoHandedMinimum } })] : []),
    ...(effect.weaponStyle?.offHandModifier ? [t({ key: 'review.read.offHand' })] : []),
    ...(effect.rollModifiers ?? []).map((roll) => {
      if (roll.scope === 'save' && roll.ability) {
        return t({ key: 'review.read.saveAdvantage', values: { ability: ability(roll.ability) } });
      }
      if (roll.scope === 'initiative') {
        return t({ key: 'review.read.initiative' });
      }
      if (roll.scope === 'weapon_attack') {
        return t({ key: 'review.read.rangedAttack', values: { amount: Number(roll.amount) } });
      }
      return t({ key: 'review.read.rerollDamage' });
    }),
    ...(effect.traits ?? []).map((trait) => t({ key: TRAIT_LABELS[trait.kind], values: { amount: trait.amount ?? '' } })),
  ];
}

function armourLine({ base, requiresArmour }: NonNullable<PackEffect['armourClass']>, t: Translate): string {
  const line = t({ key: 'review.read.armourBonus', values: { amount: base } });
  if (requiresArmour) {
    return `${line} ${t({ key: 'review.read.armourWorn' })}`;
  }
  return line;
}

function choiceLine(choice: PackFeatureChoice, t: Translate): string {
  const options = choice.options ?? [];
  const named = options.flatMap((one) => {
    if ('ability' in one) {
      return [abilityLabel(one.ability, one.ability, t)];
    }
    if ('skill' in one) {
      return [skillLabel(one.skill, one.skill, t)];
    }
    return [];
  });
  const list = named.join(t({ key: 'review.read.or' }));
  if (choice.kind === 'ability' && choice.abilityBonus) {
    return t({ key: 'review.read.abilityIncrease', values: { list, amount: choice.abilityBonus, max: choice.abilityMax ?? 20 } });
  }
  if (choice.spellClass && choice.maxSpellLevel === 0) {
    const list = choice.spellClass.split('/').at(-1)!;
    return t({ key: 'review.read.cantrips', values: { count: choice.choose ?? 1, list } });
  }
  const what = t({ key: `review.read.pick.${choice.kind}` as 'review.read.pick.skill' });
  const line = t({ key: 'review.read.choose', values: { count: choice.choose ?? 1, what } });
  return list ? `${line} (${list})` : line;
}

function spellLine({ spell, interval, maximumDice }: PackInvocationSpell, { spells }: ReviewEntry, t: Translate): string {
  const name = spells?.find(({ ref }) => ref === spell)?.name ?? spell;
  let key: 'review.read.spellAtWill' | 'review.read.spellOnce' = 'review.read.spellAtWill';
  if (interval === 'long_rest') {
    key = 'review.read.spellOnce';
  }
  const line = t({ key, values: { spell: name } });
  return maximumDice ? `${line}; ${t({ key: 'review.read.maximumDice' })}` : line;
}

function castLines(cast: PackMetamagicEffect | undefined, t: Translate): string[] {
  if (!cast) {
    return [];
  }
  const types = (cast.damageTypes ?? []).map((type) => t({ key: `damage.${type}` as 'damage.acid' })).join(', ');
  return [
    ...(cast.activation ? [t({ key: 'review.read.castBonusAction' })] : []),
    ...(cast.components ? [t({ key: 'review.read.castNoComponents' })] : []),
    ...(cast.saveMode ? [t({ key: 'review.read.castDisadvantage' })] : []),
    ...(cast.rangeMultiplier ? [t({ key: 'review.read.castRange', values: { times: cast.rangeMultiplier } })] : []),
    ...(cast.durationMultiplier ? [t({ key: 'review.read.castDuration', values: { times: cast.durationMultiplier } })] : []),
    ...(cast.targets ? [t({ key: 'review.read.castTargets' })] : []),
    ...(types ? [t({ key: 'review.read.castDamageTypes', values: { types } })] : []),
  ];
}
