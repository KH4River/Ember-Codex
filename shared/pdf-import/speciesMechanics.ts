import type { PackEffect, PackFeature, PackSpecies } from '../models/ContentPack';
import type { PackAbilityAction } from '../models/Sheet';
import { readUses } from './featureUses';
import { grade } from './grade';
import { judge } from './selfCheck';
import type { DraftEntry, DraftNote } from './types';
import type { Part } from './wordings';

type Read = Part & { sentence: string };
interface Translated { feature: PackFeature; opened: PackEffect[]; unread: string[] }

/** A species with what its traits' text lets the sheet keep, and every
 *  sentence that could not be read named. Read last, from the text both
 *  readings left. */
export function withMechanics(drafted: DraftEntry<PackSpecies>): DraftEntry<PackSpecies> {
  const { key, features = [] } = drafted.entry;
  // Traits that share a key would share one set of mechanics, so none is given.
  const twice = features.filter((one, i) => features.findIndex((other) => other.key === one.key) !== i);
  const shared = new Set(twice.map((one) => one.key));
  const read = features.map((feature) => {
    if (shared.has(feature.key)) {
      return { feature, opened: [], unread: [] };
    }
    return translate(feature, key);
  });
  const repeated = [...new Set(twice.map((one) => one.name))]
    .map((name): DraftNote => ({ kind: 'duplicate-key', field: 'features', detail: name }));
  const notes = [...drafted.notes, ...repeated, ...read.flatMap(({ feature, unread }) => unread.map((sentence): DraftNote =>
    ({ kind: 'unmapped-mechanic', field: 'features', detail: `${feature.name}: ${sentence}`, sentence })))];
  const opened = read.flatMap((one) => one.opened);
  return {
    ...drafted,
    entry: { ...drafted.entry, features: read.map((one) => one.feature) },
    ...(opened.length > 0 && { effects: opened }),
    notes,
    status: grade(notes),
  };
}

function translate(feature: PackFeature, species: string): Translated {
  // The size pick is made from the header, not from a trait's prose.
  if (feature.choices?.[0]?.key === 'size') {
    return { feature, opened: [], unread: [] };
  }
  const { parts, unread } = judge({ species, feature });
  const limits = parts.filter((part) => part.uses);
  const acts = parts.filter((part) => part.action);
  const picks = parts.filter((part) => part.choice);
  const adds = parts.filter((part) => part.effect);
  const action = actionOf(feature, acts);
  // One limit and one action stand together, or neither is given.
  const resource = action && limits.length === 1 ? usesOf(feature, species) : undefined;
  const whole = resource ? action : undefined;
  const choices = clashes(picks.map((part) => part.choice!.key)) ? [] : picks.map((part) => part.choice!);
  const effects = clashes(adds.flatMap((part) => lone(part.effect!))) ? [] : adds;
  const lost = [
    ...(resource ? [] : limits), ...(whole ? [] : acts),
    ...(choices.length === picks.length ? [] : picks), ...(effects.length === adds.length ? [] : adds),
  ].map((part) => part.sentence);
  return {
    feature: {
      ...feature,
      ...effectsOf(feature, effects),
      ...(choices.length > 0 && { choices }),
      ...(resource && { resources: [resource] }),
      ...(whole && { actions: [{ ...whole, costs: [{ kind: 'resource', resource: resource!.key, amount: 1 }] }] }),
    },
    opened: openedBy(feature, whole, parts),
    unread: [...unread, ...lost],
  };
}

function clashes(keys: string[]): boolean {
  return new Set(keys).size !== keys.length;
}

/** The fields that hold one value, so two sentences cannot both set them. */
function lone(effect: Partial<PackEffect>): string[] {
  return Object.entries(effect).filter(([, value]) => !Array.isArray(value)).map(([field]) => field);
}

/** The effect an action opens, which the pack lists by the trait's key. */
function openedBy({ key, name }: PackFeature, action: PackAbilityAction | undefined, parts: Read[]): PackEffect[] {
  const granted = parts.flatMap((part) => part.opens ?? []);
  if (!action || granted.length === 0) {
    return [];
  }
  return [Object.assign({ key, name, baseValue: 0 }, ...granted) as PackEffect];
}

/** Lists of one kind add up; a lone number stands for itself. */
function effectsOf({ key, name }: PackFeature, parts: Read[]): Pick<PackFeature, 'effects'> {
  const effects = parts.flatMap((part) => part.effect ?? []);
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

function usesOf(feature: PackFeature, species: string) {
  const { resource, open } = readUses(feature, { key: species, name: feature.name }, []);
  if (open.length > 0) {
    return undefined;
  }
  return resource;
}

/** An action is whole once one sentence each says how it is taken and what it
 *  does. */
function actionOf({ key, name }: PackFeature, acts: Read[]): PackAbilityAction | undefined {
  if (clashes(acts.flatMap((part) => Object.keys(part.action!)))) {
    return undefined;
  }
  const said = Object.assign({}, ...acts.map((part) => part.action)) as Partial<PackAbilityAction>;
  if (!said.activation || !said.steps) {
    return undefined;
  }
  return { ...said, key, name } as PackAbilityAction;
}
