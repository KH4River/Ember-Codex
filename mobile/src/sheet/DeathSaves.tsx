import { Pressable, StyleSheet, Text, View } from 'react-native';

import { deathNote, deathSaves, setDeathSaves } from '../../../shared/characters/sheetHp';
import { deathState } from '../../../shared/characters/sheetViews';
import type { SheetData } from '../../../shared/models/Sheet';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import type { RollFlow } from '../../../shared/characters/rollFlow';
import type { SheetStore } from '../../../shared/characters/sheetStore';

const LINES = [
  { result: 'success', label: 'sheet.successes' },
  { result: 'failure', label: 'sheet.failures' },
] as const;

/** Takes the HP row's place at 0 hit points. */
export function DeathSaves({
  sheet,
  store,
  flow,
  heal,
}: {
  sheet: SheetData;
  store: SheetStore;
  flow: RollFlow;
  heal: () => void;
}) {
  const { palette, t, translate } = useAppearance();
  const { successes, failures, outcome } = deathSaves(sheet);
  const counts = { success: successes, failure: failures };
  const settled = outcome !== 'rolling';

  return (
    <View style={[styles.card, { backgroundColor: palette.raised, borderColor: palette.line }]}>
      <View style={styles.block}>
        <View style={styles.side}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('sheet.heal')}
            style={styles.value}
            onPress={heal}
          >
            <Text style={[styles.hp, { color: palette.text }]}>
              0
              <Text style={[styles.max, { color: palette.muted }]}>
                {' '}
                / {sheet.character.hp.max}
              </Text>
            </Text>
          </Pressable>
          {settled && (
            <Text
              style={[
                styles.state,
                { backgroundColor: palette.selected, color: palette.onSelected },
              ]}
            >
              {deathState(sheet, translate)}
            </Text>
          )}
          {!settled && (
            <Button tone="filled" text={t('sheet.rollDeathSave')} onPress={flow.deathSave} />
          )}
        </View>
        <View>
          {LINES.map(({ result, label }) => (
            <View key={result}>
              <Text style={[styles.label, { color: palette.muted }]}>{t(label)}</Text>
              <View style={styles.line}>
                {[1, 2, 3].map((pip) => (
                  <Pip
                    key={pip}
                    filled={pip <= counts[result]}
                    label={`${t(label)} ${pip}`}
                    onPress={() => store.update((current) => setDeathSaves(current, result, pip))}
                  />
                ))}
              </View>
            </View>
          ))}
        </View>
      </View>
      <Text style={[styles.hint, { color: palette.muted }]}>{t(deathNote(outcome))}</Text>
    </View>
  );
}

function Pip({ filled, label, onPress }: { filled: boolean; label: string; onPress: () => void }) {
  const { palette } = useAppearance();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: filled }}
      accessibilityLabel={label}
      style={styles.target}
      onPress={onPress}
    >
      <View
        style={[
          styles.pip,
          { borderColor: palette.line },
          filled && {
            backgroundColor: palette.primary,
            borderColor: palette.primary,
          },
        ]}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12, paddingRight: 4, paddingVertical: 8 },
  block: { flexDirection: 'row', alignItems: 'center' },
  hint: { fontSize: 12, paddingHorizontal: 12 },
  side: { flex: 1, alignItems: 'center', gap: 4, paddingHorizontal: 4 },
  value: { minHeight: 48, justifyContent: 'center' },
  hp: { fontSize: 24, fontVariant: ['tabular-nums'] },
  max: { fontSize: 16 },
  state: {
    fontSize: 14,
    paddingHorizontal: 12,
    paddingVertical: 2,
    borderRadius: 999,
    overflow: 'hidden',
    textAlign: 'center',
  },
  line: { flexDirection: 'row' },
  // Over its pips, level with the first one, so the button beside keeps its width.
  label: { fontSize: 12, paddingLeft: 14 },
  target: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pip: { width: 20, height: 20, borderRadius: 10, borderWidth: 2 },
});
