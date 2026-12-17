import { Pressable, StyleSheet } from 'react-native';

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

/** The strip's view icons. The open one sits in a filled pill, so it is marked
 *  by shape as well as colour. */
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
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
  },
  pill: { paddingHorizontal: 16 },
});
