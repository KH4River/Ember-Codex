import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  adjustResource,
  setResourceMax,
  type TrackerRow,
} from '../../../shared/characters/sheetResources';
import type { SheetStore } from '../../../shared/characters/sheetStore';
import { resourcePipLabel, restsLeftLabel } from '../../../shared/characters/sheetText';
import { useAppearance } from '../ui/appearance';
import { Stepper } from './parts';

const MOST_TYPED = 99;

/** The pools of limited uses of one feature: tap a dot to spend it or give it
 *  back. A pool whose maximum the player types has its stepper under it. */
export function Pools({ pools, store }: { pools: TrackerRow[]; store: SheetStore }) {
  return pools.map((row) => <Pool key={row.ref} row={row} named={pools.length > 1} store={store} />);
}

function Pool({ row, named, store }: { row: TrackerRow; named: boolean; store: SheetStore }) {
  const { palette, t, translate } = useAppearance();
  return (
    <View style={styles.pool}>
      <View style={styles.dots}>
        {named && <Text style={[styles.name, { color: palette.muted }]}>{row.name}</Text>}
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
        <Text style={[styles.count, { color: palette.muted }]}>{row.text}</Text>
        {row.restsLeft !== null && (
          <Text style={[styles.count, { color: palette.muted }]}>
            {restsLeftLabel(row.restsLeft, translate)}
          </Text>
        )}
      </View>
      {row.typed && (
        <View style={styles.maximum}>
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
  pool: { width: '100%' },
  dots: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4 },
  maximum: { flexDirection: 'row', alignItems: 'center', gap: 8, justifyContent: 'space-between' },
  name: { fontSize: 12 },
  count: { fontSize: 12, fontVariant: ['tabular-nums'] },
  hit: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
  pip: { width: 20, height: 20, borderRadius: 10, borderWidth: 2 },
});
