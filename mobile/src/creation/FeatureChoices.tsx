import { StyleSheet, Text, View } from 'react-native';

import {
  featureChoiceGroups,
  toggleFeatureChoice,
  type ChoiceInputs,
  type ChoiceRow,
} from '../../../shared/characters/creationFeatureChoices';
import type { CharacterFeatureChoice } from '../../../shared/models/Character';
import { useAppearance } from '../ui/appearance';
import { Heading, Hint, TickRow } from './parts';

/** Every pick the features declare, one group per choice. */
export function FeatureChoices({
  inputs,
  describe = true,
  change,
}: {
  inputs: ChoiceInputs;
  /** Off where the rules text is already on screen beside the picks. */
  describe?: boolean;
  change: (choices: CharacterFeatureChoice[]) => void;
}) {
  const { palette, t, translate } = useAppearance();

  /** A text-only option has nothing to tick. */
  function pressOf(feature: string, key: string, row: ChoiceRow) {
    if (row.ref === '') {
      return undefined;
    }
    return () => {
      const next = toggleFeatureChoice(
        inputs,
        feature,
        key,
        row.kind,
        row.ref,
        !row.checked,
        row.pickNo,
      );
      if (next !== null) {
        change(next);
      }
    };
  }

  function noteOf(row: ChoiceRow): string | null {
    if (row.cost === null) {
      return row.note;
    }
    return t('creation.featureChoices.cost', { cost: row.cost });
  }

  return (
    <>
      {featureChoiceGroups(inputs, translate).map(({ feature, groups }) => (
        <View key={feature.ref} style={styles.feature}>
          <Heading text={feature.name} />
          {describe && <Hint text={feature.description ?? ''} />}
          {groups.map((group) => (
            <View key={group.key}>
              <Text style={[styles.title, { color: palette.text }]}>
                {group.title} ·{' '}
                {t('creation.featureChoices.count', {
                  actual: group.picked.length,
                  expected: group.expected,
                })}
              </Text>
              {group.picked.length > 0 && (
                <Hint
                  text={`${t('creation.featureChoices.chosen')}: ${group.picked
                    .map((pick) => pick.name)
                    .join(', ')}`}
                />
              )}
              {group.rows.map((row) => (
                <TickRow
                  key={row.target}
                  label={row.name}
                  note={noteOf(row)}
                  text={row.text}
                  checked={row.checked}
                  disabled={row.disabled}
                  press={pressOf(feature.ref, group.key, row)}
                />
              ))}
              {group.emptyMessage !== null && <Hint text={group.emptyMessage} />}
            </View>
          ))}
        </View>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  feature: { gap: 8 },
  title: { fontSize: 14, fontWeight: '500', paddingTop: 4 },
});
