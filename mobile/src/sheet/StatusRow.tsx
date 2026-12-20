import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { SheetData } from '../../../shared/models/Sheet';
import { useAppearance } from '../ui/appearance';
import { Icon } from '../ui/Icon';
import { statusChips, type StatusChip } from '../../../shared/characters/sheetStatus';

const SHOWN = 2;

/** The glyph that names a chip's kind, so colour is not what tells them apart. */
const GLYPHS: Record<StatusChip['kind'], string | null> = {
  concentration: 'psychology',
  condition: 'personal_injury',
  effect: null,
  turn: null,
};

/** What is going on, in one row under the numbers; tapping it opens the Status sheet. */
export function StatusRow({ sheet, open }: { sheet: SheetData; open: () => void }) {
  const { palette, t, translate } = useAppearance();
  const chips = statusChips(sheet, translate);
  const hidden = chips.length - SHOWN;
  let spoken = chips.map((chip) => chip.label).join(', ');
  if (chips.length === 0) {
    spoken = t('mobile.nothingActive');
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${t('mobile.status')}: ${spoken}`}
      style={[styles.row, { borderColor: palette.line }]}
      onPress={open}
    >
      <View style={styles.chips}>
        {chips.length === 0 && (
          <Text style={[styles.label, { color: palette.muted }]}>{spoken}</Text>
        )}
        {chips.slice(0, SHOWN).map((chip, index) => (
          <Chip key={index} label={chip.label} glyph={GLYPHS[chip.kind]} />
        ))}
        {hidden > 0 && <Text style={[styles.label, { color: palette.muted }]}>{`+${hidden}`}</Text>}
      </View>
      <Icon name="add" color={palette.text} />
    </Pressable>
  );
}

function Chip({ label, glyph }: { label: string; glyph: string | null }) {
  const { palette } = useAppearance();
  return (
    <View style={[styles.chip, { backgroundColor: palette.raised, borderColor: palette.line }]}>
      {glyph !== null && <Icon name={glyph} color={palette.text} size={16} />}
      <Text numberOfLines={1} style={[styles.label, styles.shrink, { color: palette.text }]}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
  },
  chips: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  chip: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 32,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderRadius: 999,
  },
  label: { fontSize: 14 },
  shrink: { flexShrink: 1 },
});
