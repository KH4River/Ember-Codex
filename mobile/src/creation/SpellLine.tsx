import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { SpellRow } from '../../../shared/characters/creationSpells';
import { proseSections } from '../../../shared/characters/prose';
import { schoolLabel } from '../../../shared/i18n/vocabulary';
import type { SpellChoice } from '../../../shared/models/Character';
import { useAppearance } from '../ui/appearance';
import { Icon } from '../ui/Icon';

/** One spell of a list: its tick, its tags and its text on request. */
export function SpellLine({ row, press }: { row: SpellRow; press: () => void }) {
  const { palette, t } = useAppearance();
  const [expanded, setExpanded] = useState(false);
  let box = 'check_box_outline_blank';
  let ink = palette.muted;
  if (row.checked) {
    box = 'check_box';
    ink = palette.primary;
  }
  return (
    <View style={[styles.spell, { borderColor: palette.line }]}>
      <View style={styles.line}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: row.checked, disabled: row.disabled }}
          disabled={row.disabled}
          style={[styles.tick, row.disabled && styles.disabled]}
          onPress={press}
        >
          <Icon name={box} color={ink} />
          <View style={styles.words}>
            <Text style={[styles.name, { color: palette.text }]}>{row.spell.name}</Text>
            <Tags spell={row.spell} notInBook={row.notInBook} />
          </View>
        </Pressable>
        {row.spell.description !== null && (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            accessibilityLabel={t('creation.grants.explain', { name: row.spell.name })}
            style={styles.more}
            onPress={() => setExpanded(!expanded)}
          >
            <Icon name="info" color={palette.muted} />
          </Pressable>
        )}
      </View>
      {expanded &&
        proseSections(row.spell.description).map((section, index) => (
          <Text key={index} style={[styles.prose, { color: palette.text }]}>
            {section.label !== null && <Text style={styles.label}>{section.label}. </Text>}
            {section.body}
          </Text>
        ))}
    </View>
  );
}

function Tags({ spell, notInBook }: { spell: SpellChoice; notInBook: boolean }) {
  const { palette, t, translate } = useAppearance();
  const tags = [schoolLabel(spell.school, translate)];
  if (spell.concentration) {
    tags.push(t('creation.spells.concentration'));
  }
  if (spell.ritual) {
    tags.push(t('creation.spells.ritual'));
  }
  if (spell.components !== '') {
    tags.push(spell.components);
  }
  if (notInBook) {
    tags.push(t('creation.spells.notInBookTag'));
  }
  return <Text style={[styles.tags, { color: palette.muted }]}>{tags.join(' · ')}</Text>;
}

const styles = StyleSheet.create({
  spell: { borderTopWidth: 1 },
  line: { flexDirection: 'row', alignItems: 'center' },
  tick: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  disabled: { opacity: 0.4 },
  words: { flex: 1, paddingVertical: 4 },
  name: { fontSize: 15 },
  tags: { fontSize: 13 },
  more: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  prose: { paddingBottom: 8 },
  label: { fontWeight: '500' },
});
