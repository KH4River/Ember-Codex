import { useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import {
  CREATION_STEPS,
  finishedSteps,
  STEP_LABELS,
  type CreationPosition,
} from '../../../shared/characters/creationSteps';
import type { CreationSheet } from '../../../shared/characters/creationSummary';
import { useAppearance } from '../ui/appearance';
import { Icon } from '../ui/Icon';
import { BottomSheet } from '../ui/Sheet';

const ENTRIES: readonly CreationPosition[] = [...CREATION_STEPS, 'review'];

/** The step's name and number; a press lists them all. */
export function StepHeader({
  sheet,
  position,
  go,
}: {
  sheet: CreationSheet;
  position: CreationPosition;
  go: (position: CreationPosition) => void;
}) {
  const { palette, t, translate } = useAppearance();
  const [open, setOpen] = useState(false);
  const finished = finishedSteps(sheet, translate);
  let count: string | null = null;
  if (position !== 'review') {
    count = t('creation.step.count', {
      n: CREATION_STEPS.indexOf(position) + 1,
      total: CREATION_STEPS.length,
    });
  }

  function choose(next: CreationPosition) {
    setOpen(false);
    go(next);
  }

  return (
    <>
      <Pressable
        accessibilityRole="button"
        style={[styles.header, { borderColor: palette.line }]}
        onPress={() => setOpen(true)}
      >
        <Text style={[styles.name, { color: palette.text }]}>{t(STEP_LABELS[position])}</Text>
        {count !== null && <Text style={{ color: palette.muted }}>{count}</Text>}
        <Icon name="arrow_drop_down" color={palette.muted} />
      </Pressable>
      <BottomSheet visible={open} onClose={() => setOpen(false)}>
        {ENTRIES.map((entry) => (
          <Entry
            key={entry}
            name={t(STEP_LABELS[entry])}
            current={entry === position}
            done={entry !== 'review' && finished.has(entry)}
            onPress={() => choose(entry)}
          />
        ))}
      </BottomSheet>
    </>
  );
}

function Entry({
  name,
  current,
  done,
  onPress,
}: {
  name: string;
  current: boolean;
  done: boolean;
  onPress: () => void;
}) {
  const { palette, t } = useAppearance();
  let label = name;
  if (done) {
    label = t('creation.step.done', { name });
  }
  let background = 'transparent';
  let ink = palette.text;
  if (current) {
    background = palette.selected;
    ink = palette.onSelected;
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: current }}
      style={[styles.entry, { backgroundColor: background }]}
      onPress={onPress}
    >
      <Text style={[styles.entryName, { color: ink }]}>{name}</Text>
      {done && <Icon name="check" color={palette.primary} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 56,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
  },
  name: { flex: 1, fontSize: 20 },
  entry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  entryName: { flex: 1, fontSize: 16 },
});
