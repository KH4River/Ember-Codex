import { StyleSheet, Text } from 'react-native';

import { damageForStep } from '../../../shared/characters/sheetOutcomes';
import { join } from '../../../shared/characters/sheetText';
import type { ActionDetail, ActionStep } from '../../../shared/models/Sheet';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import type { RollFlow } from '../../../shared/characters/rollFlow';

/** Which of an action's damage rolls to throw, such as one hand or two. */
export function DamageSheet({
  action,
  steps,
  flow,
  close,
}: {
  action: ActionDetail;
  steps: ActionStep[];
  flow: RollFlow;
  close: () => void;
}) {
  const { palette, t, render } = useAppearance();

  /** A damage roll carried by the attack itself has only "Attack" for a name. */
  function named(step: ActionStep, index: number): string {
    if (index === 0 && step.kind === 'attack') return damageForStep(step);
    return join(render(step.label), damageForStep(step));
  }

  function roll(step: ActionStep) {
    close();
    flow.damageRoll(action, step);
  }

  return (
    <>
      <Text accessibilityRole="header" style={[styles.name, { color: palette.text }]}>
        {render(action.name)}
      </Text>
      {steps.map((step, index) => (
        <Button key={index} tone="outlined" text={named(step, index)} onPress={() => roll(step)} />
      ))}
      <Button text={t('sheet.cancel')} onPress={close} />
    </>
  );
}

const styles = StyleSheet.create({
  name: { fontSize: 18, fontWeight: '500' },
});
