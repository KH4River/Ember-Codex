import { StyleSheet, Text, View } from 'react-native';

import type { ItemEntry, ItemSection, ItemSectionId } from '../../../shared/characters/itemFields';
import type { MessageKey } from '../../../shared/i18n/en';
import { useOneOpen } from '../sheet/useOneOpen';
import { useAppearance } from '../ui/appearance';
import { Dropdown } from '../ui/Dropdown';
import { Adds, Fields, Row, type Edit } from './fields';

export type EntryList = 'effects' | 'actions';

interface Group {
  title: MessageKey;
  ids: ItemSectionId[];
  counted: boolean;
}

/** How a phone page folds the sections away. A group with none is left out. */
const GROUPS: Record<EntryList, Group[]> = {
  effects: [
    { title: 'mobile.itemAbilities', ids: ['abilityModifiers'], counted: true },
    { title: 'homebrew.itemForm.rollModifiers', ids: ['rollModifiers'], counted: true },
    { title: 'mobile.itemMovement', ids: ['speeds', 'senses'], counted: true },
    { title: 'mobile.itemHarm', ids: ['conditionModifiers', 'damageModifiers'], counted: true },
    { title: 'homebrew.itemForm.armourClass', ids: ['armourClass'], counted: true },
    { title: 'mobile.itemGrants', ids: ['grants', 'actionOverrides', 'recharge'], counted: true },
  ],
  actions: [
    { title: 'mobile.itemTiming', ids: ['timing'], counted: false },
    { title: 'homebrew.itemForm.costs', ids: ['costs', 'slotRestore'], counted: true },
    { title: 'mobile.itemReactions', ids: ['mitigation', 'reroll'], counted: true },
    { title: 'homebrew.itemForm.steps', ids: ['steps'], counted: true },
  ],
};

/** One effect or action: its own fields, then its parts, one open at a time. */
export function EntryPage({
  list,
  entry,
  edit,
}: {
  list: EntryList;
  entry: ItemEntry;
  edit: Edit;
}) {
  const { t } = useAppearance();
  const group = useOneOpen('');
  return (
    <>
      <Fields fields={entry.fields} edit={edit} />
      {GROUPS[list].map(({ title, ids, counted }) => {
        const sections = entry.sections.filter((section) => ids.includes(section.id));
        if (sections.length === 0) return null;
        let note: string | undefined;
        if (counted) {
          note = String(sections.reduce((total, section) => total + section.count, 0));
        }
        return (
          <Dropdown key={title} title={t(title)} note={note} {...group(title)}>
            {sections.map((section) => (
              <Section
                key={section.id}
                section={section}
                titled={sections.length > 1}
                edit={edit}
              />
            ))}
          </Dropdown>
        );
      })}
    </>
  );
}

export function Section({
  section,
  titled,
  edit,
}: {
  section: ItemSection;
  titled: boolean;
  edit: Edit;
}) {
  const { palette } = useAppearance();
  return (
    <View style={styles.section}>
      {titled && section.title !== null && (
        <Text accessibilityRole="header" style={[styles.title, { color: palette.muted }]}>
          {section.title}
        </Text>
      )}
      <Fields fields={section.fields} edit={edit} />
      {section.rows.map((row, index) => (
        <Row key={index} row={row} edit={edit} />
      ))}
      <Adds adds={section.adds} edit={edit} />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  title: { fontSize: 12, fontWeight: '500' },
});
