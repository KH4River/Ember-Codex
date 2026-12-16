import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { canAct } from '../../../shared/characters/sheetHp';
import { actionText, type ActionSection } from '../../../shared/characters/sheetViews';
import type { SheetData } from '../../../shared/models/Sheet';
import { useAppearance } from '../ui/appearance';
import { Dropdown } from '../ui/Dropdown';
import { ActionRow, type OpenCast, type OpenDamage, type ShowText } from './ActionRow';
import { actionList } from '../../../shared/characters/sheetActions';
import type { RollFlow } from '../../../shared/characters/rollFlow';
import type { SheetStore } from '../../../shared/characters/sheetStore';

interface Props {
  sheet: SheetData;
  store: SheetStore;
  flow: RollFlow;
  showText: ShowText;
  openCast: OpenCast;
  openDamage: OpenDamage;
}

/** The actions of a turn, one dropdown per activation and one open at a time. */
export function ActionsView(props: Props) {
  const { palette, t, translate } = useAppearance();
  const [open, setOpen] = useState<ActionSection['label'] | null>('sheet.actionsSection');
  const sections = actionList(props.sheet, translate);
  if (canAct(props.sheet) && sections.every(isEmpty)) {
    return (
      <View style={[styles.empty, { borderColor: palette.line }]}>
        <Text style={{ color: palette.muted }}>{t('mobile.noActions')}</Text>
      </View>
    );
  }

  function toggle(label: ActionSection['label']) {
    setOpen((past) => {
      if (past === label) return null;
      return label;
    });
  }

  return (
    <View style={styles.list}>
      {!canAct(props.sheet) && (
        <Text style={[styles.down, { color: palette.muted }]}>{t('mobile.downNotice')}</Text>
      )}
      {sections.map((section) => (
        <Dropdown
          key={section.label}
          title={t(section.label)}
          count={section.rows.length}
          open={open === section.label}
          toggle={() => toggle(section.label)}
        >
          {isEmpty(section) && (
            <Text style={[styles.none, { color: palette.muted }]}>{t('mobile.noActions')}</Text>
          )}
          {section.rows.map((action) => (
            <ActionRow key={action.ref} {...props} action={action} />
          ))}
          <Mentions {...props} section={section} />
        </Dropdown>
      ))}
    </View>
  );
}

function isEmpty(section: ActionSection): boolean {
  return section.rows.length === 0 && section.mentions.length === 0;
}

/** Actions that only get logged are named, not given a row. */
function Mentions({ sheet, showText, section }: Props & { section: ActionSection }) {
  const { palette, t, render } = useAppearance();
  if (section.mentions.length === 0) return null;
  return (
    <View style={styles.mentions}>
      <Text style={[styles.note, { color: palette.muted }]}>{t('sheet.alsoAvailableLabel')}</Text>
      {section.mentions.map((action) => (
        <Pressable
          key={action.ref}
          accessibilityRole="button"
          style={styles.mention}
          onPress={() => showText(render(action.name), actionText(sheet, action, render))}
        >
          <Text style={[styles.note, { color: palette.primary }]}>{render(action.name)}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { padding: 16, gap: 8 },
  down: { padding: 16, textAlign: 'center' },
  empty: {
    margin: 16,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 12,
  },
  none: { paddingVertical: 8 },
  mentions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12 },
  mention: { minHeight: 48, minWidth: 48, justifyContent: 'center' },
  note: { fontSize: 14 },
});
