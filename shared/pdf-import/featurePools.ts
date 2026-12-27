import type { PackFeature } from '../models/ContentPack';
import type { PackAbilityAction, PackAbilityCost, PackResource } from '../models/Sheet';
import { plainText } from './featureUses';
import { squeeze } from './prose';

/** What a feature does to uses kept elsewhere: it spends them, brings its own
 *  back with them, or fills them again. */

export interface FeaturePools {
  actions: PackAbilityAction[];
  /** Its single use is the action's own, so it needs no pool. */
  ownsUse: boolean;
  /** A pool of an earlier feature that now fills on a Short Rest too. */
  shortRest?: string;
  /** Of the sentences left open, those this read. */
  read: string[];
}

/** More than any pool holds. */
const ALL = 99;

export function readPools(feature: PackFeature, own: PackResource | undefined, open: string[], pools: PackResource[]): FeaturePools {
  const others = pools.filter((pool) => pool.key !== own?.key);
  const found: FeaturePools = { actions: [], ownsUse: false, read: [] };
  for (const sentence of open) {
    if (own && /restoreyouruse/.test(sentence)) {
      const cost = costOf(sentence, others);
      if (cost) {
        found.actions.push(restore(feature, own, cost));
        found.read.push(sentence);
      }
      continue;
    }
    const pool = others.find((one) => new RegExp(`regainall(your)?expended(usesof(your)?)?${letters(one)}s?`).test(sentence));
    if (pool && /^whenyourollinitiative,you(can)?regainall/.test(sentence) && isOncePerRest(own)) {
      found.actions.push({
        key: feature.key, name: feature.name, activation: 'free', oncePer: 'long_rest',
        steps: [{ kind: 'regain', resource: pool.key, amount: ALL }],
      });
      found.ownsUse = true;
      found.read.push(sentence);
    } else if (pool && /whenyoufinishashortorlongrest$/.test(sentence)) {
      found.shortRest = pool.key;
      found.read.push(sentence);
    }
  }
  if (found.actions.length === 0) {
    found.actions.push(...spending(feature, others));
  }
  return found;
}

function letters({ name }: PackResource): string {
  return squeeze(name).replace(/’/g, "'").replace(/s$/, '');
}

function isOncePerRest(own: PackResource | undefined): boolean {
  return own !== undefined && own.max[0]?.kind === 'constant' && own.max[0].amount === 1
    && own.recovery.length === 1 && own.recovery[0]!.event === 'long_rest';
}

function restore({ key, name }: PackFeature, own: PackResource, cost: PackAbilityCost): PackAbilityAction {
  return {
    key: `${key}-restore`, name: `Restore ${name}`, activation: 'free', costs: [cost],
    steps: [{ kind: 'regain', resource: own.key, amount: 1 }],
  };
}

function costOf(sentence: string, pools: PackResource[]): PackAbilityCost | undefined {
  const slot = /expending?alevel(\d)spellslot/.exec(sentence);
  if (slot) {
    return { kind: 'spell_slot', level: Number(slot[1]) };
  }
  for (const pool of pools) {
    const found = new RegExp(`(?:expend|spend)(a|one|\\d+)(?:usesof|useof)?(?:your|thisclass's)?${letters(pool)}`).exec(sentence);
    if (found) {
      return { kind: 'resource', resource: pool.key, amount: Number(found[1]!.replace(/^(a|one)$/, '1')) };
    }
  }
  return undefined;
}

/** The one thing a feature spends a use on. Where it has several, the player
 *  spends the pool by hand. */
function spending(feature: PackFeature, pools: PackResource[]): PackAbilityAction[] {
  const spends = plainText(feature).split('.').flatMap((sentence) => {
    const cost = costOf(sentence, pools);
    if (!cost || cost.kind !== 'resource') {
      return [];
    }
    return [{ sentence, cost }];
  });
  const [only, ...more] = spends;
  if (!only || more.length > 0) {
    return [];
  }
  return [{ key: feature.key, name: feature.name, activation: activation(only.sentence), costs: [only.cost] }];
}

const ACTIVATIONS: [RegExp, PackAbilityAction['activation']][] = [
  [/asabonusaction/, 'bonus_action'], [/asa(magic|n)action/, 'action'], [/(asa|takea|your)reaction/, 'reaction'],
];

function activation(sentence: string): PackAbilityAction['activation'] {
  return ACTIVATIONS.find(([says]) => says.test(sentence))?.[1] ?? 'free';
}
