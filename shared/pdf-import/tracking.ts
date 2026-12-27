import type { PackFeature } from '../models/ContentPack';
import type { PackResource } from '../models/Sheet';
import { isHeld, picksTable } from './classMechanics';
import { listed } from './classParts';
import type { TableColumn } from './classTable';
import { readOptions, withoutTraining } from './featureOptions';
import { readPools } from './featurePools';
import { readSpellbook, readTraits, type TraitContext } from './featureTraits';
import { readUses, type FeatureUses } from './featureUses';
import { grade } from './grade';
import type { DraftClass, DraftNote } from './types';

/** What the class around a feature holds for it. */
interface Around extends TraitContext { usesOf: Map<PackFeature, FeatureUses>; pools: PackResource[] }
interface Tracked { feature: PackFeature; unread: boolean; shortRest?: string }

/** A class with what its features' text lets the sheet keep: uses, rests,
 *  lasting changes and picks. Read last, from the text both readings left. */
export function withTracking(draft: DraftClass, skills: string[], seenColumns: TableColumn[] | undefined, scanned: boolean): DraftClass {
  const { key, name, skillChoice } = draft.class;
  const own = ownKeys(draft.class.features ?? []);
  const theirs = (draft.class.subclasses ?? []).map((subclass) => ({ ...subclass, features: ownKeys(subclass.features ?? []) }));
  const usesOf = new Map([own, ...theirs.map((subclass) => subclass.features)].flat()
    .filter((feature) => !isHeld(feature.name))
    .map((feature) => [feature, readUses(feature, { key, name }, draft.columns)]));
  const poolsOf = (features: PackFeature[]) => features.flatMap((feature) => usesOf.get(feature)?.resource ?? []);
  const around: Around = { skills, classSkills: skillChoice?.from ?? [], columns: draft.columns, usesOf, pools: poolsOf(own) };
  const features = own.map((feature) => track(feature, around));
  const subclasses = theirs.map((subclass) => {
    const inside = subclass.features;
    const pools = [...around.pools, ...poolsOf(inside)];
    return { subclass, features: inside.map((feature) => track(feature, { ...around, pools })) };
  });
  const inside = subclasses.flatMap((one) => one.features);
  const unread = (tracked: Tracked[]) => tracked.filter((one) => one.unread).map((one) => one.feature.name);
  const notes = [
    ...draft.notes,
    ...listed('unmapped-mechanic', 'features', unread(features)),
    ...listed('unmapped-mechanic', 'subclasses', unread(inside)),
  ];
  if (scanned) {
    const seen = (feature: PackFeature) => readUses(feature, { key, name }, seenColumns ?? []).resource;
    notes.push(...own.flatMap((feature) => columnNotes(feature, usesOf.get(feature), seen)));
  }
  return {
    ...draft,
    class: {
      ...draft.class,
      features: withShortRests(features),
      subclasses: subclasses.map((one) => ({ ...one.subclass, features: withShortRests(one.features) })),
    },
    notes,
    status: grade(notes),
  };
}

/** A name that comes back at a later level is another feature. */
function ownKeys(features: PackFeature[]): PackFeature[] {
  return features.map((feature) => {
    if (features.filter(({ key }) => key === feature.key).length === 1) {
      return feature;
    }
    return { ...feature, key: `${feature.key}-${feature.level}` };
  });
}

function track(feature: PackFeature, around: Around): Tracked {
  if (isHeld(feature.name)) {
    const { unread, ...spellbook } = readSpellbook(feature);
    return { feature: { ...feature, ...spellbook }, unread };
  }
  const options = readOptions(feature);
  if (options.length > 0) {
    return withOptions(feature, options, around);
  }
  const uses = around.usesOf.get(feature)!;
  const { actions, ownsUse, read, shortRest } = readPools(feature, uses.resource, uses.open, around.pools);
  const { unread, ...traits } = readTraits(feature, around);
  return {
    feature: {
      ...feature, ...traits,
      ...(uses.resource && !ownsUse && { resources: [uses.resource] }),
      ...(actions.length > 0 && { actions }),
    },
    unread: unread || picksTable(feature) || uses.open.some((sentence) => !read.includes(sentence)),
    ...(shortRest !== undefined && { shortRest }),
  };
}

/** Each option is read as a feature of its own. */
function withOptions(feature: PackFeature, options: PackFeature[], around: Around): Tracked {
  const read = options.map((option) => {
    const { unread, ...traits } = readTraits({ ...option, description: withoutTraining(option.description) }, around);
    return { option: { ...option, ...traits }, unread };
  });
  return {
    feature: {
      ...feature,
      choices: [{ key: 'option', kind: 'feature_option', choose: 1, options: options.map(({ key }) => ({ feature: key })) }],
      options: read.map((one) => one.option),
    },
    unread: read.some((one) => one.unread),
  };
}

/** A later feature may have an earlier one's uses return on a Short Rest. */
function withShortRests(tracked: Tracked[]): PackFeature[] {
  return tracked.map(({ feature }) => {
    const later = tracked.find((one) => one.shortRest !== undefined && one.shortRest === feature.resources?.[0]?.key);
    if (!later) {
      return feature;
    }
    const resources = feature.resources!.map((resource) => ({
      ...resource, recovery: [...resource.recovery, { event: 'short_rest' as const, fromLevel: later.feature.level! }],
    }));
    return { ...feature, resources };
  });
}

/** Uses counted from a scan's level table need both readings of the table. */
function columnNotes(
  feature: PackFeature, uses: FeatureUses | undefined, seenBy: (feature: PackFeature) => PackResource | undefined,
): DraftNote[] {
  if (uses?.column === undefined) {
    return [];
  }
  const seen = seenBy(feature);
  if (!seen) {
    return [{ kind: 'read-once', field: 'features', detail: feature.name }];
  }
  const [was, now] = [JSON.stringify(uses.resource), JSON.stringify(seen)];
  if (was === now) {
    return [];
  }
  return [{ kind: 'feature-differs', field: 'features', detail: `${feature.name}: ${was} / ${now}` }];
}
