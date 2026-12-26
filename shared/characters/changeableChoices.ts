import type {
  Character,
  CharacterFeatureChoice,
  FeatureChoiceDetail,
  FeatureDetail,
} from '../models/Character';
import { changesAt, type ChangeMoment } from './choiceChange';
import { isSamePick, type ChoiceInputs } from './creationFeatureChoices';
import { expectedCount } from './featureChoices';

/** The choices of a section that are open now, or whose picks may be replaced
 *  now, with every other stored pick locked. "One" counts the whole feature: a
 *  Mystic Arcanum feature changes one of its spells. */
export function changeableChoices(
  inputs: ChoiceInputs,
  stored: Character,
  moment: ChangeMoment,
): ChoiceInputs {
  const isShown = (feature: FeatureDetail, choice: FeatureChoiceDetail): boolean => {
    const made = picksOf(stored.featureChoices, feature.ref, choice.key);
    if (made.length > 0 && changesAt(choice.change, moment) !== 'none') return true;
    // Only a level opens picks; a rest replaces the ones already made.
    if (moment !== 'level_up') return false;
    const kept = made.length - missingPicks(made, inputs.choices).length;
    return expectedCount(choice, inputs.level, inputs.proficiencyBonus) > kept;
  };
  const features = inputs.features
    .map((feature) => ({
      ...feature,
      choices: (feature.choices ?? []).filter((choice) => isShown(feature, choice)),
    }))
    .filter((feature) => feature.choices.length > 0);
  const locked = features.flatMap((feature) => lockedPicks(inputs, stored, feature, moment));
  return { ...inputs, features, locked };
}

/** The stored picks of a feature that stay. Once one is given up, the others
 *  of a feature that changes one stay too; the one given up can come back. */
function lockedPicks(
  inputs: ChoiceInputs,
  stored: Character,
  feature: FeatureDetail,
  moment: ChangeMoment,
): CharacterFeatureChoice[] {
  const rows = (feature.choices ?? []).flatMap((choice) =>
    picksOf(stored.featureChoices, feature.ref, choice.key).map((pick) => ({
      pick,
      count: changesAt(choice.change, moment),
    })),
  );
  // An invocation taken again for another cantrip is the one change too.
  const single = rows.filter(({ count }) => count !== 'any').map(({ pick }) => pick);
  const swapped = missingPicks(single, inputs.choices).length > 0;
  return rows
    .filter(({ count }) => count === 'none' || (count === 'one' && swapped))
    .map(({ pick }) => pick);
}

function picksOf(
  picks: readonly CharacterFeatureChoice[],
  feature: string,
  key: string,
): CharacterFeatureChoice[] {
  return picks.filter((pick) => pick.feature === feature && pick.choiceKey === key);
}

/** The new picks, not in the stored character. */
export function newPicks(
  stored: Character,
  picks: readonly CharacterFeatureChoice[],
): CharacterFeatureChoice[] {
  return missingPicks(picks, stored.featureChoices);
}

/** The picks that have no equal of their own among the others: two of the same
 *  invocation need two. */
function missingPicks(
  picks: readonly CharacterFeatureChoice[],
  others: readonly CharacterFeatureChoice[],
): CharacterFeatureChoice[] {
  const free = [...others];
  return picks.filter((pick) => {
    const at = free.findIndex((entry) => isSamePick(entry, pick));
    if (at < 0) return true;
    free.splice(at, 1);
    return false;
  });
}
