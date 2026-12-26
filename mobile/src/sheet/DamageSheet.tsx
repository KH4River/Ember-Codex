import { StyleSheet, Text } from 'react-native';

import { damageChoiceLabel } from '../../../shared/characters/sheetActions';
import type { ActionDetail, ActionStep, SheetData } from '../../../shared/models/Sheet';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import type { RollFlow } from '../../../shared/characters/rollFlow';

/** Which of an action's damage rolls to throw, such as one hand or two. */
export function DamageSheet({
  sheet,
  action,
  steps,
  flow,
  close,
}: {
  sheet: SheetData;
  action: ActionDetail;
  steps: ActionStep[];
  flow: RollFlow;
  close: () => void;
}) {
  const { palette, t, render } = useAppearance();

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
        <Button
          key={index}
          tone="outlined"
          text={damageChoiceLabel(sheet, action, step, index, render)}
          onPress={() => roll(step)}
        />
      ))}
      <Button text={t('sheet.cancel')} onPress={close} />
    </>
  );
}

const styles = StyleSheet.create({
  name: { fontSize: 16, fontWeight: '500' },
});
