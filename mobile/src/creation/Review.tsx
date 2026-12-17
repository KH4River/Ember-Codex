import { Pressable, StyleSheet, Text } from 'react-native';

import { missingRequirements, softFindings } from '../../../shared/characters/creationRequirements';
import {
  CREATION_STEPS,
  STEP_LABELS,
  type CreationStepId,
} from '../../../shared/characters/creationSteps';
import {
  derivedHp,
  draftName,
  footerStatus,
  hasContent,
  identityLine,
} from '../../../shared/characters/creationSummary';
import { useAppearance } from '../ui/appearance';
import { Card, Heading, Hint } from './parts';
import type { StepProps } from './useCreation';

export function Review({
  state,
  edit,
}: Pick<StepProps, 'state'> & { edit: (step: CreationStepId) => void }) {
  const { palette, t, translate } = useAppearance();
  const identity = identityLine(state);
  const hp = derivedHp(state);
  return (
    <>
      <Card>
        <Heading text={draftName(state.character, translate)} />
        {identity !== '' && <Hint text={identity} />}
        {hp !== null && <Hint text={`${t('creation.hp')} ${hp}`} />}
      </Card>
      {CREATION_STEPS.map((step) => (
        <Pressable
          key={step}
          accessibilityRole="button"
          style={[styles.row, { borderColor: palette.line }]}
          onPress={() => edit(step)}
        >
          <Text style={[styles.label, { color: palette.text }]}>{t(STEP_LABELS[step])}</Text>
          <Text style={[styles.edit, { color: palette.primary }]}>{t('sheet.edit')}</Text>
        </Pressable>
      ))}
      {!hasContent(state) && <Hint text={footerStatus(state, translate).text} />}
      {missingRequirements(state, translate).map((problem, index) => (
        <Text key={index} style={{ color: palette.error }}>
          {t('creation.problem.stillNeeded', { problem })}
        </Text>
      ))}
      {softFindings(state, translate).map((finding, index) => (
        <Hint key={index} text={finding} />
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 48, borderBottomWidth: 1 },
  label: { flex: 1, fontSize: 16 },
  edit: { paddingLeft: 12, fontSize: 14, fontWeight: '500' },
});
