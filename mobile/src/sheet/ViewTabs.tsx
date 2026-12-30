import { Pressable, StyleSheet, Text } from 'react-native';

import type { MessageKey } from '../../../shared/i18n/en';
import type { SheetSection, SheetShortcuts } from '../../../shared/models/SheetSection';
import { useAppearance } from '../ui/appearance';
import { Icon } from '../ui/Icon';

export const SECTION_LOOKS: Record<SheetSection, { label: MessageKey; icon: string }> = {
  actions: { label: 'sheet.tab.actions', icon: 'swords' },
  spells: { label: 'sheet.tab.spells', icon: 'local_fire_department' },
  abilities: { label: 'sheet.tab.abilities', icon: 'bar_chart' },
  features: { label: 'sheet.tab.features', icon: 'shield_person' },
  inventory: { label: 'sheet.tab.inventory', icon: 'inventory_2' },
  character: { label: 'sheet.tab.character', icon: 'menu_book' },
};

const SECTIONS_LOOK = { label: 'mobile.sections', icon: 'grid_view' } as const;

/** The strip's two shortcuts and the Sections button. */
export function ShortcutBar({
  shortcuts,
  marked,
  choose,
  showSections,
}: {
  shortcuts: SheetShortcuts;
  marked: SheetSection | 'sections';
  choose: (section: SheetSection) => void;
  showSections: () => void;
}) {
  return (
    <>
      {shortcuts.map((section) => (
        <Tab
          key={section}
          look={SECTION_LOOKS[section]}
          current={marked === section}
          press={() => choose(section)}
        />
      ))}
      <Tab look={SECTIONS_LOOK} current={marked === 'sections'} press={showSections} />
    </>
  );
}

/** The marked one sits in a filled pill, so it is told apart by shape as well
 *  as colour. */
function Tab({
  look,
  current,
  press,
}: {
  look: { label: MessageKey; icon: string };
  current: boolean;
  press: () => void;
}) {
  const { palette, t } = useAppearance();
  let colour = palette.muted;
  if (current) {
    colour = palette.onSelected;
  }
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: current }}
      style={[styles.tab, current && { backgroundColor: palette.selected }]}
      onPress={press}
    >
      <Icon name={look.icon} color={colour} />
      <Text numberOfLines={1} style={[styles.label, { color: colour }]}>
        {t(look.label)}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tab: {
    flex: 1,
    minHeight: 52,
    marginVertical: 4,
    marginHorizontal: 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
  },
  label: { fontSize: 12, fontWeight: '500' },
});
