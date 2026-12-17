import { Pressable, StyleSheet, Text, useWindowDimensions } from 'react-native';

import { useAppearance } from '../ui/appearance';
import { Icon } from '../ui/Icon';

export const VIEWS = {
  actions: { label: 'sheet.tab.actions', icon: 'swords' },
  spells: { label: 'sheet.tab.spells', icon: 'auto_awesome' },
  features: { label: 'sheet.tab.features', icon: 'stars' },
  overview: { label: 'sheet.tab.overview', icon: 'dashboard' },
  inventory: { label: 'sheet.tab.inventory', icon: 'backpack' },
} as const;

export type ViewName = keyof typeof VIEWS;

/** The strip's view icons. The open one is a filled pill with its name, so it
 *  is marked by shape as well as colour. */
export function ViewTabs({
  views,
  open,
  choose,
}: {
  views: ViewName[];
  open: ViewName;
  choose: (view: ViewName) => void;
}) {
  const { palette, t } = useAppearance();
  // At large text sizes the pill keeps its fill and drops the name.
  const named = useWindowDimensions().fontScale <= 1.3;
  return (
    <>
      {views.map((view) => {
        const { label, icon } = VIEWS[view];
        const current = view === open;
        let colour = palette.muted;
        if (current) {
          colour = palette.onSelected;
        }
        return (
          <Pressable
            key={view}
            accessibilityRole="tab"
            accessibilityLabel={t(label)}
            accessibilityState={{ selected: current }}
            style={[styles.tab, current && [styles.pill, { backgroundColor: palette.selected }]]}
            onPress={() => choose(view)}
          >
            <Icon name={icon} color={colour} />
            {current && named && <Text style={[styles.name, { color: colour }]}>{t(label)}</Text>}
          </Pressable>
        );
      })}
    </>
  );
}

const styles = StyleSheet.create({
  tab: {
    minWidth: 48,
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 999,
  },
  pill: { paddingHorizontal: 16 },
  name: { fontSize: 14, fontWeight: '500' },
});
