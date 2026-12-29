import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { SectionTile, TilePool } from '../../../shared/characters/sheetTiles';
import type { SheetSection } from '../../../shared/models/SheetSection';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { SECTION_LOOKS } from './ViewTabs';

/** Every section by name, two to a row. */
export function SectionsPage({
  tiles,
  open,
  editShortcuts,
}: {
  tiles: SectionTile[];
  open: (section: SheetSection) => void;
  editShortcuts: () => void;
}) {
  const { palette, t } = useAppearance();
  return (
    <View style={styles.page}>
      <View style={styles.edit}>
        <Button tone="outlined" text={t('mobile.editShortcuts')} onPress={editShortcuts} />
      </View>
      <View style={styles.tiles}>
        {tiles.map((tile) => (
          <Pressable
            key={tile.section}
            accessibilityRole="button"
            style={[styles.tile, { borderColor: palette.line }]}
            onPress={() => open(tile.section)}
          >
            <Icon name={SECTION_LOOKS[tile.section].icon} color={palette.primary} />
            <Text style={[styles.name, { color: palette.text }]}>
              {t(SECTION_LOOKS[tile.section].label)}
            </Text>
            {tile.lines.map((line) => (
              <Text key={line} style={[styles.line, { color: palette.muted }]}>
                {line}
              </Text>
            ))}
            {tile.pools.map((pool) => (
              <Pool key={pool.label} pool={pool} />
            ))}
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function Pool({ pool }: { pool: TilePool }) {
  const { palette } = useAppearance();
  return (
    <View style={styles.pool}>
      <Text style={[styles.line, { color: palette.muted }]}>{pool.label}</Text>
      {pool.pips.map((pip, index) => (
        <View
          key={index}
          style={[
            styles.pip,
            { borderColor: palette.line },
            pip.used && { backgroundColor: palette.primary, borderColor: palette.primary },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 12 },
  edit: { alignSelf: 'flex-end' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  tile: {
    flexBasis: '45%',
    flexGrow: 1,
    minHeight: 96,
    gap: 4,
    padding: 16,
    borderWidth: 1,
    borderRadius: 12,
  },
  name: { fontSize: 16, fontWeight: '500' },
  line: { fontSize: 12 },
  pool: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4 },
  pip: { width: 10, height: 10, borderRadius: 5, borderWidth: 1 },
});
