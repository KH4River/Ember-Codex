import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Place } from '../navigation/stack';
import { useAppearance } from './appearance';
import { Icon } from './Icon';
import { BottomSheet } from './Sheet';

const PLACES = [
  { screen: 'hub', label: 'mobile.hub', icon: 'home' },
  { screen: 'characters', label: 'nav.characters', icon: 'groups' },
  { screen: 'create', label: 'creation.crumb.new', icon: 'person_add' },
  { screen: 'library', label: 'nav.library', icon: 'library_books' },
  { screen: 'content', label: 'authoring.title', icon: 'construction' },
  { screen: 'backup', label: 'nav.backup', icon: 'backup' },
  { screen: 'settings', label: 'settings.title', icon: 'settings' },
] as const;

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

  function choose(screen: (typeof PLACES)[number]['screen']) {
    setMenuOpen(false);
    go({ name: screen });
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
          {PLACES.map(({ screen, label, icon }) => (
            <Pressable
              key={screen}
              accessibilityRole="button"
              accessibilityState={{ selected: screen === current.name }}
              style={[
                styles.tile,
                { borderColor: palette.line },
                screen === current.name && [styles.currentTile, { borderColor: palette.primary }],
              ]}
              onPress={() => choose(screen)}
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
