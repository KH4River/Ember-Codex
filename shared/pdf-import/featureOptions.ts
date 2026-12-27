import type { ArmourType, PackFeature, WeaponCategory } from '../models/ContentPack';
import { squeeze, slug } from './prose';

/** The named options a feature has the player pick one of. */

/** Said of a pick made once, not each time the feature is used. */
const PICK = /(dedicatedyourselfto|yougain)oneofthefollowing[^.]*ofyourchoice/;
/** "Protector. Trained for battle, …" */
const NAMED = /^\**([A-Z][\p{L}’' -]{2,30})\.\**\s+(.+)$/su;

export function readOptions(feature: PackFeature): PackFeature[] {
  const [intro = '', ...rest] = feature.description.split(/\n\s*/).filter(Boolean);
  if (!PICK.test(squeeze(intro))) {
    return [];
  }
  const options: PackFeature[] = [];
  for (const paragraph of rest) {
    const named = NAMED.exec(paragraph);
    const last = options.at(-1);
    if (named) {
      const key = `${feature.key}-${slug(named[1]!)}`;
      options.push({ key, name: named[1]!, level: feature.level, description: named[2]!, ...training(named[2]!) });
    } else if (last) {
      last.description += `\n\n${paragraph}`;
    } else {
      return [];
    }
  }
  if (options.length < 2) {
    return [];
  }
  return options;
}

const TRAINING = /yougainproficiencywithmartialweaponsandtrainingwith(light|medium|heavy)armor/;

/** The words of an option its fields already hold. */
export function withoutTraining(description: string): string {
  return squeeze(description).replace(TRAINING, '');
}

function training(description: string): { weaponCategories?: WeaponCategory[]; armourTypes?: ArmourType[] } {
  const found = TRAINING.exec(squeeze(description));
  if (!found) {
    return {};
  }
  return { weaponCategories: ['martial_melee', 'martial_ranged'], armourTypes: [found[1] as ArmourType] };
}
