import type {
  Character,
  CharacterAbility,
  CharacterBackgroundAsi,
  CharacterBaseData,
  CharacterFeatureChoice,
  CharacterOriginFeat,
} from '../models/Character';
import type { Ref } from '../models/ContentPack';
import { xpAfterLevelChange } from './experience';
import { ATTUNEMENT_CAP, recordedPicks } from './creationEquipment';
import { classChoiceFor, totalLevel, type CreationContext } from './creationSources';
import { projectChoices, recalculateHp, syncAll } from './creationSync';
import { withoutBackgroundProficiencies } from './stepProficiencies';
import { backgroundPackages, classPackages, packageSelection } from './equipment';
import type { GrantSelection } from './grants';
import type { SpellSelection } from './spells';

/** What one press does to the character being built. */
export type CreationEdit = (character: Character, context: CreationContext) => Character;

export type EquipmentState = Pick<Character, 'items' | 'goldCp' | 'startingOptions' | 'purchases'>;

export function setBaseData(data: CharacterBaseData): CreationEdit {
  return (character) => ({
    ...character,
    name: data.name,
    image: { src: data.imgSrc, altText: data.imgAltText },
  });
}

export function setName(name: string): CreationEdit {
  return (character, context) =>
    setBaseData({
      name,
      imgSrc: character.image.src ?? '',
      imgAltText: character.image.altText ?? '',
    })(character, context);
}

/** The picture the player chose, or null to take it away. */
export function setPortrait(src: string | null): CreationEdit {
  return (character) => ({ ...character, image: { ...character.image, src } });
}

export function setAbilities(abilities: CharacterAbility[]): CreationEdit {
  return (character, context) => recalculateHp({ ...character, abilities }, context);
}

/** Only the two fields: the traits have to arrive before the picks can sync. */
export function setSpecies(species: string, variant: string | null): CreationEdit {
  return (character) => ({ ...character, species, variant });
}

export function setBackground(ref: string): CreationEdit {
  return (character, context) => {
    let next: Character = { ...character, background: ref };
    if (character.background !== ref) {
      next = { ...withoutBackgroundProficiencies(context, character), background: ref };
      // The pools belong to the background, so a stale pick would name an
      // ability or feat the new background does not offer.
      next = {
        ...next,
        backgroundAsi: [],
        originFeats: character.originFeats.filter((entry) => entry.origin !== 'background'),
      };
    }
    return recalculateHp(syncAll(next, context), context);
  };
}

export function addClass(): CreationEdit {
  return (character, context) => {
    if (totalLevel(character) >= 20) return character;
    const chosen = new Set(character.classes.map((entry) => entry.class));
    const next = context.classes.find((entry) => !chosen.has(entry.ref));
    if (next === undefined) return character;
    return appendClass(character, next.ref, context);
  };
}

/** The first class has no row yet, so picking it is the only way in. */
export function chooseFirstClass(ref: string): CreationEdit {
  return (character, context) => {
    if (character.classes.length > 0) return character;
    return appendClass(character, ref, context);
  };
}

export function setClass(index: number, ref: string | null): CreationEdit {
  if (ref === null) return removeClass(index);
  return (character, context) => {
    const current = character.classes[index];
    if (current === undefined || current.class === ref) return character;
    const taken = character.classes.some((entry, at) => at !== index && entry.class === ref);
    if (taken) return character;

    const classes = character.classes.map((entry, at) => {
      if (at !== index) return entry;
      return { class: ref, level: entry.level, subclass: null };
    });
    const next = withoutClassRows({ ...character, classes }, current.class);
    return recalculateHp(syncAll(withStartingKit(next, character, context), context), context);
  };
}

export function removeClass(index: number): CreationEdit {
  return (character, context) => {
    const current = character.classes[index];
    if (current === undefined) return character;
    const classes = character.classes.filter((_, at) => at !== index);
    const next = withoutClassRows({ ...character, classes }, current.class);
    const synced = syncAll(withStartingKit(next, character, context), context);
    return withFollowingXp(character, recalculateHp(synced, context));
  };
}

export function setSubclass(index: number, ref: string | null): CreationEdit {
  return (character, context) => {
    const current = character.classes[index];
    if (current === undefined) return character;
    const choice = classChoiceFor(context, current.class);
    const picked = choice?.subclasses.find((entry) => entry.ref === ref);
    if (picked !== undefined && picked.unlockLevel > current.level) return character;

    const classes = character.classes.map((entry, at) => {
      if (at !== index) return entry;
      return { ...entry, subclass: ref };
    });
    // A subclass can bring proficiencies, its own spell progression and hit
    // points for each level.
    return recalculateHp(syncAll({ ...character, classes }, context), context);
  };
}

export function setClassLevel(index: number, level: number): CreationEdit {
  return (character, context) => {
    const current = character.classes[index];
    if (current === undefined) return character;
    if (!Number.isInteger(level) || level < 1 || level > 20) return character;
    if (totalLevel(character) - current.level + level > 20) return character;

    const choice = classChoiceFor(context, current.class);
    const picked = choice?.subclasses.find((entry) => entry.ref === current.subclass);
    let subclass: string | null = null;
    if (picked !== undefined && picked.unlockLevel <= level) subclass = picked.ref;

    const classes = character.classes.map((entry, at) => {
      if (at !== index) return entry;
      return { ...entry, level, subclass };
    });
    const next = recalculateHp(syncAll({ ...character, classes }, context), context);
    return withFollowingXp(character, next);
  };
}

/** Under XP levelling the total follows the level the player picks; the
 *  player can still type any total afterwards. Milestone has none. */
function withFollowingXp(before: Character, after: Character): Character {
  if (after.experiencePoints === null) return after;
  const experiencePoints = xpAfterLevelChange(
    after.experiencePoints,
    totalLevel(before),
    totalLevel(after),
  );
  return { ...after, experiencePoints };
}

export function setGrants(selection: GrantSelection): CreationEdit {
  // A feat that left its slot takes what it brought, so everything syncs.
  return (character, context) =>
    recalculateHp(syncAll({ ...character, ...selection }, context), context);
}

export function setSpells(selection: SpellSelection): CreationEdit {
  return (character, context) =>
    projectChoices({ ...character, ...selection }, character.featureChoices, context);
}

export function setBackgroundAsi(backgroundAsi: CharacterBackgroundAsi[]): CreationEdit {
  return (character, context) => recalculateHp({ ...character, backgroundAsi }, context);
}

/** The background step owns only the background's feat. */
export function setOriginFeats(rows: CharacterOriginFeat[]): CreationEdit {
  return (character, context) => {
    const originFeats = [
      ...character.originFeats.filter((entry) => entry.origin !== 'background'),
      ...rows,
    ];
    return syncAll({ ...character, originFeats }, context);
  };
}

export function setFeatureChoices(featureChoices: CharacterFeatureChoice[]): CreationEdit {
  return (character, context) =>
    projectChoices({ ...character, featureChoices }, character.featureChoices, context);
}

export function setEquipment(state: EquipmentState): CreationEdit {
  return (character) => ({
    ...character,
    items: state.items,
    goldCp: state.goldCp,
    startingOptions: state.startingOptions,
    purchases: state.purchases,
  });
}

/** An item the player wrote joins the carried list. */
export function addCreatedItem(ref: Ref): CreationEdit {
  return (character) => {
    if (character.items.some((entry) => entry.item === ref)) return character;
    return {
      ...character,
      items: [...character.items, { item: ref, quantity: 1, equipped: false, attuned: false }],
      purchases: [...character.purchases, { item: ref, quantity: 1, costCp: 0 }],
    };
  };
}

export function setDetails(
  patch: Partial<Pick<Character, 'skills' | 'tools' | 'languages' | 'identity' | 'conditions'>>
): CreationEdit {
  return (character) => ({ ...character, ...patch });
}

function appendClass(character: Character, ref: string, context: CreationContext): Character {
  const classes = [...character.classes, { class: ref, level: 1, subclass: null }];
  const next = recalculateHp(syncAll({ ...character, classes }, context), context);
  return withFollowingXp(character, next);
}

/** Only the first class brings a starting package, so what it gave leaves with
 *  it. Taken off what is carried, so nothing gained elsewhere is touched. */
function withStartingKit(
  next: Character,
  previous: Character,
  context: CreationContext
): Character {
  if (next.classes[0]?.class === previous.classes[0]?.class) return next;
  const owned = classPackages(context.content, previous);
  const chosen = owned.filter((pkg) => previous.startingOptions.includes(pkg.ref));
  if (chosen.length === 0) return next;
  const picks = recordedPicks({
    ...previous,
    content: context.content,
    classPackages: owned,
    backgroundPackages: backgroundPackages(context.content, previous),
    allowCustomEquipment: previous.rules.allowCustomEquipment,
    attunementCap: ATTUNEMENT_CAP,
    picks: {},
  });
  const gave = packageSelection(chosen, context.content, picks);
  const items = next.items.map((entry) => {
    const given = gave.items.find((row) => row.item === entry.item)?.quantity ?? 0;
    return { ...entry, quantity: entry.quantity - given };
  });
  return {
    ...next,
    items: items.filter((entry) => entry.quantity > 0),
    goldCp: Math.max(0, next.goldCp - gave.goldCp),
    startingOptions: next.startingOptions.filter((ref) => !gave.startingOptions.includes(ref)),
  };
}

/** Nothing keyed to a class that is gone can survive it. */
function withoutClassRows(character: Character, ref: string): Character {
  return {
    ...character,
    grantPicks: character.grantPicks.filter((entry) => entry.class !== ref),
    asiBonuses: character.asiBonuses.filter((entry) => entry.class !== ref),
    spells: character.spells.filter((entry) => entry.class !== ref),
    cantrips: character.cantrips.filter((entry) => entry.class !== ref),
  };
}
