import type { PackFeatureChoice, PackInvocationSpell, PackMetamagic } from '../models/ContentPack';
import type { PackResource } from '../models/Sheet';
import type { ReviewKind } from '../packs/review';
import type { SpellName } from './classParts';
import type { Drafted } from './draftAll';
import { grade } from './grade';
import { clashes, effectsOf, mergeable } from './mergeParts';
import { judge } from './selfCheck';
import type { DraftNote } from './types';
import type { Part } from './wordings';

export type ProseKind = Extract<ReviewKind, 'feats' | 'invocations' | 'metamagics'>;

type Read = Part & { sentence: string };
type Field = keyof Part;
type Entry = Drafted['entry'] & { description?: string; cost?: number };

/** What each kind of entry has somewhere to keep. */
export const HOLDS: Record<ProseKind, Field[]> = {
  feats: ['effect', 'choice', 'swaps'],
  invocations: ['effect', 'free', 'dice', 'pool'],
  metamagics: ['cast', 'points'],
};

/** An entry with what its text lets the sheet keep, and every sentence that
 *  could not be read, or has nowhere to go, named. */
export function withRules<T extends Drafted>(kind: ProseKind, drafted: T, spells: SpellName[]): T {
  const { key, name, description = '', cost } = drafted.entry as Entry;
  const { parts, unread } = judge({ species: '', spells, prose: true, feature: { key, name, description, level: null } });
  const fits = parts.filter((part) => fields(part).every((field) => HOLDS[kind].includes(field))
    && (part.points === undefined || part.points === cost));
  const { made, lost } = build({ key, name }, fits);
  const left = [...unread, ...[...parts.filter((part) => !fits.includes(part)), ...lost].map((part) => part.sentence)];
  const notes = [...drafted.notes, ...left.map((sentence): DraftNote =>
    ({ kind: 'unmapped-mechanic', field: 'description', detail: sentence, sentence }))];
  const casts = fits.flatMap((part) => part.free?.spell ?? []);
  const named = spells.filter(({ ref }) => casts.includes(ref));
  return {
    ...drafted, entry: { ...drafted.entry, ...made }, notes, status: grade(notes),
    ...(named.length > 0 && { spells: named }),
  };
}

function fields({ sentence: _, ...part }: Read): Field[] {
  return Object.keys(part) as Field[];
}

/** Parts that clash are all left out and named. */
function build(entry: { key: string; name: string }, parts: Read[]): { made: object; lost: Read[] } {
  const picks = parts.filter((part) => part.choice);
  const adds = parts.filter((part) => part.effect);
  const casts = parts.filter((part) => part.cast);
  const frees = parts.filter((part) => part.free);
  const dice = parts.filter((part) => part.dice);
  const swaps = parts.filter((part) => part.swaps);
  const choices = clashes(picks.map((part) => part.choice!.key)) ? [] : picks;
  const swap = swaps.filter((part) => choices.some((one) => swappable(one.choice!, part.swaps!)));
  const picked = choices.map((part) => (swap.some((one) => swappable(part.choice!, one.swaps!))
    ? { ...part, choice: { ...part.choice!, change: 'level_up' as const } } : part));
  const added = mergeable(adds.map((part) => part.effect!)) ? adds : [];
  const cast = casts.length > 1 ? [] : casts;
  const free = frees.length > 1 ? [] : frees;
  // Highest dice say how one free cast is rolled, so they need that cast.
  const rolled = free.length === 1 ? dice : [];
  const kept = [...choices, ...swap, ...added, ...cast, ...free, ...rolled];
  const lost = [...picks, ...swaps, ...adds, ...casts, ...frees, ...dice].filter((part) => !kept.includes(part));
  return {
    made: {
      ...effectsOf(entry, added.map((part) => part.effect!)),
      ...(picked.length > 0 && { choices: picked.map((part) => part.choice!) }),
      ...(cast.length > 0 && { effect: cast[0]!.cast as PackMetamagic['effect'] }),
      ...freeCast(entry, free[0], rolled.length > 0),
    },
    lost,
  };
}

function swappable(choice: PackFeatureChoice, list: string): boolean {
  return choice.spellClass === `srd-5.2.1/${list}`;
}

/** A spell cast without a slot, with the pool that counts a limited one. */
export function freeCast(
  { key, name }: { key: string; name: string }, part: Part | undefined, maximumDice: boolean,
): { freeSpells?: PackInvocationSpell[]; resources?: PackResource[] } {
  if (!part) {
    return {};
  }
  const spell: PackInvocationSpell = { ...part.free!, ...(maximumDice && { maximumDice }) };
  if (!part.pool) {
    return { freeSpells: [spell] };
  }
  const pool: PackResource = { key, name, max: [{ kind: 'constant', amount: 1 }], recovery: [{ event: 'long_rest' }] };
  return { freeSpells: [{ ...spell, resource: key }], resources: [pool] };
}
