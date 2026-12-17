import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  adjustResource,
  setResourceMax,
  trackerRows,
  type TrackerRow,
} from '../../../shared/characters/sheetResources';
import type { SheetStore } from '../../../shared/characters/sheetStore';
import { resourcePipLabel } from '../../../shared/characters/sheetText';
import type { SheetData } from '../../../shared/models/Sheet';
import { useAppearance } from '../ui/appearance';
import { Stepper } from './parts';

const MOST_TYPED = 99;

/** The pools of limited uses: tap a pip to spend it or give it back. */
export function Uses({ sheet, store }: { sheet: SheetData; store: SheetStore }) {
  return trackerRows(sheet).map((row) => <Pool key={row.ref} row={row} store={store} />);
}

function Pool({ row, store }: { row: TrackerRow; store: SheetStore }) {
  const { palette, t, translate } = useAppearance();
  return (
    <View style={[styles.pool, { borderColor: palette.line }]}>
      <View style={styles.head}>
        <Text style={[styles.name, { color: palette.text }]}>{row.name}</Text>
        <Text style={[styles.count, { color: palette.muted }]}>{row.text}</Text>
      </View>
      <View style={styles.pips}>
        {row.pips.map((pip, index) => (
          <Pressable
            key={index}
            accessibilityRole="button"
            accessibilityLabel={resourcePipLabel(row.name, pip, translate)}
            style={styles.hit}
            onPress={() => store.update((past) => adjustResource(past, row.ref, pip.change))}
          >
            <View
              style={[
                styles.pip,
                { borderColor: palette.line },
                pip.used && { backgroundColor: palette.primary, borderColor: palette.primary },
              ]}
            />
          </Pressable>
        ))}
      </View>
      {row.typed && (
        <View style={styles.head}>
          <Text style={[styles.name, { color: palette.muted }]}>{t('mobile.maximum')}</Text>
          <Stepper
            value={row.max ?? 0}
            min={0}
            max={MOST_TYPED}
            change={(next) => store.update((past) => setResourceMax(past, row.ref, next))}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  pool: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 4 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, fontSize: 15 },
  count: { fontSize: 13, fontVariant: ['tabular-nums'] },
  pips: { flexDirection: 'row', flexWrap: 'wrap' },
  hit: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
  pip: { width: 20, height: 20, borderRadius: 10, borderWidth: 2 },
});
