import type {
  CharacterFeatureChoice,
  FeatureChoiceDetail,
  FeatureDetail,
} from '../models/Character';
import type { Ref } from '../models/ContentPack';

/** Some invocations open picks of their own: a cantrip, a feat, the spells of
 *  a book. The choice sits on the feature that offers the invocations, and it
 *  opens once for each time its invocation is taken. The first copy of an
 *  invocation owns the first picks, the second copy the next ones. */

/** The feature with the choices its owner's invocations open, after its own. */
export function withOpenedChoices(
  feature: FeatureDetail,
  picks: readonly CharacterFeatureChoice[],
): FeatureDetail {
  const choices = feature.choices ?? [];
  if (choices.every((choice) => choice.invocation === undefined)) return feature;
  const opened = choices.flatMap((choice) => {
    if (choice.invocation === undefined) return [];
    const times = invocationPicks(picks, choice.invocation).length;
    if (times === 0) return [];
    return [timesOver(choice, times)];
  });
  return {
    ...feature,
    choices: [...choices.filter((choice) => choice.invocation === undefined), ...opened],
  };
}

/** The choice of something taken this many times. */
export function timesOver(choice: FeatureChoiceDetail, times: number): FeatureChoiceDetail {
  return {
    ...choice,
    choose: choice.choose * times,
    counts: choice.counts.map((entry) => ({ ...entry, count: entry.count * times })),
  };
}

/** Each time the character took the invocation, in order. */
export function invocationPicks(
  picks: readonly CharacterFeatureChoice[],
  invocation: Ref,
): CharacterFeatureChoice[] {
  return picks
    .filter((pick) => 'invocation' in pick.payload && pick.payload.invocation === invocation)
    .sort((left, right) => left.pickNo - right.pickNo);
}

/** The picks one copy of an invocation owns. Copies count from 1. */
export function picksOfCopy(
  picks: readonly CharacterFeatureChoice[],
  feature: Ref,
  choice: { key: string; choose: number },
  copy: number,
): CharacterFeatureChoice[] {
  return picks.filter(
    (pick) =>
      pick.feature === feature &&
      pick.choiceKey === choice.key &&
      copyOf(pick, choice.choose) === copy,
  );
}

/** The picks without one invocation and what that copy of it opened. The picks
 *  of the later copies move down to take its numbers. */
export function withoutInvocation(
  picks: readonly CharacterFeatureChoice[],
  held: CharacterFeatureChoice & { payload: { invocation: Ref } },
  opens: readonly FeatureChoiceDetail[],
): CharacterFeatureChoice[] {
  const { invocation } = held.payload;
  const copy = invocationPicks(picks, invocation).indexOf(held) + 1;
  let left = picks.filter((pick) => pick !== held);
  for (const choice of opens.filter((entry) => entry.invocation === invocation)) {
    const lost = picksOfCopy(left, held.feature, choice, copy);
    left = left
      .filter((pick) => !lost.includes(pick))
      .map((pick) => {
        if (pick.feature !== held.feature || pick.choiceKey !== choice.key) return pick;
        if (copyOf(pick, choice.choose) < copy) return pick;
        return { ...pick, pickNo: pick.pickNo - choice.choose };
      });
  }
  return left;
}

function copyOf(pick: CharacterFeatureChoice, choose: number): number {
  return Math.ceil(pick.pickNo / choose);
}
