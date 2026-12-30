import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DESTINATIONS, type DestinationId } from '../../../shared/navigation/destinations';
import { PLACE_OF, type Place } from '../navigation/stack';
import { useAppearance } from './appearance';
import { Icon } from './Icon';
import { BottomSheet } from './Sheet';

export interface Tile {
  label: string;
  icon: string;
  run: () => void;
}

/** The bar at the foot of every screen, and the menu its dots open. The
 *  sheet puts its view icons before the dots. */
export function BottomStrip({
  current,
  go,
  own,
  children,
}: {
  current: Place;
  go: (place: Place) => void;
  /** Tiles of this screen's own, under a heading, before the places. */
  own?: { title: string; tiles: Tile[] };
  children?: ReactNode;
}) {
  const { palette, t } = useAppearance();
  const { bottom } = useSafeAreaInsets();
  const [menuOpen, setMenuOpen] = useState(false);

  function choose(id: DestinationId) {
    setMenuOpen(false);
    go({ name: PLACE_OF[id] });
  }

  return (
    <View
      style={[
        styles.strip,
        { backgroundColor: palette.raised, borderColor: palette.line, paddingBottom: bottom },
      ]}
    >
      <View style={styles.views}>{children}</View>
      <Pressable
        style={styles.dots}
        accessibilityRole="button"
        accessibilityLabel={t('mobile.menu')}
        onPress={() => setMenuOpen(true)}
      >
        <Icon name="more_vert" color={palette.text} />
      </Pressable>
      <BottomSheet visible={menuOpen} onClose={() => setMenuOpen(false)}>
        {own !== undefined && (
          <>
            <Text style={[styles.heading, { color: palette.muted }]}>{own.title}</Text>
            <View style={styles.tiles}>
              {own.tiles.map((tile) => (
                <Pressable
                  key={tile.label}
                  accessibilityRole="button"
                  style={[styles.tile, { borderColor: palette.line }]}
                  onPress={() => {
                    setMenuOpen(false);
                    tile.run();
                  }}
                >
                  <Icon name={tile.icon} color={palette.primary} />
                  <Text style={[styles.tileText, { color: palette.text }]}>{tile.label}</Text>
                </Pressable>
              ))}
            </View>
          </>
        )}
        <View style={styles.tiles}>
          {DESTINATIONS.map(({ id, label, icon }) => (
            <Pressable
              key={id}
              accessibilityRole="button"
              accessibilityState={{ selected: PLACE_OF[id] === current.name }}
              style={[
                styles.tile,
                { borderColor: palette.line },
                PLACE_OF[id] === current.name && [
                  styles.currentTile,
                  { borderColor: palette.primary },
                ],
              ]}
              onPress={() => choose(id)}
            >
              <Icon name={icon} color={palette.primary} />
              <Text style={[styles.tileText, { color: palette.text }]}>{t(label)}</Text>
            </Pressable>
          ))}
        </View>
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1 },
  views: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
  },
  dots: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  tile: {
    flexBasis: '45%',
    flexGrow: 1,
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderRadius: 12,
  },
  currentTile: { borderWidth: 2 },
  heading: { fontSize: 12, fontWeight: '500' },
  tileText: { fontSize: 16, flexShrink: 1 },
});
