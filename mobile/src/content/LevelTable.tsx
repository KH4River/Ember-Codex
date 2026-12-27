import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { FormPart, LevelCell } from '../../../shared/authoring/form';
import type { Ref } from '../../../shared/models/ContentPack';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { PickField } from '../ui/Pick';
import { BottomSheet } from '../ui/Sheet';
import { useEditor } from './editor';
import { TextBox } from './TextBox';

/** The columns before the nine spell levels. */
const PLAIN_COLUMNS = 2;

/** What a caster has at each level, one level at a time. */
export function LevelTable({ part }: { part: Extract<FormPart, { kind: 'levels' }> }) {
  const { palette, t } = useAppearance();
  const { edit, tables, sameTableAs } = useEditor();
  const [at, setAt] = useState(0);
  /** The class whose table waits for a yes before it replaces this one. */
  const [replacing, setReplacing] = useState<Ref | null>(null);
  const row = part.rows[at];
  if (row === undefined) return null;
  const { copyAbove } = row;

  function sameAs(ref: Ref) {
    if (part.isEmpty) sameTableAs(ref);
    else setReplacing(ref);
  }

  function replace() {
    if (replacing !== null) sameTableAs(replacing);
    setReplacing(null);
  }

  return (
    <View style={styles.table}>
      <PickField
        label={t('authoring.sameAs')}
        value=""
        options={tables}
        searchable
        choose={sameAs}
      />
      <View style={styles.level}>
        <Turn
          icon="chevron_left"
          label={t('authoring.previousLevel')}
          disabled={at === 0}
          press={() => setAt(at - 1)}
        />
        <View style={styles.pick}>
          <PickField
            label={t('form.level')}
            value={String(at)}
            options={part.rows.map(({ level }, index) => ({
              value: String(index),
              label: t('authoring.levelNumber', { level }),
            }))}
            choose={(picked) => setAt(Number(picked))}
          />
        </View>
        <Turn
          icon="chevron_right"
          label={t('authoring.nextLevel')}
          disabled={at === part.rows.length - 1}
          press={() => setAt(at + 1)}
        />
      </View>
      {copyAbove !== null && (
        <Button
          tone="outlined"
          text={t('authoring.copyLevel', { level: row.level - 1 })}
          onPress={() => edit(copyAbove)}
        />
      )}
      <Cells cells={row.cells.slice(0, PLAIN_COLUMNS)} level={row.level} />
      <Text style={[styles.caption, { color: palette.muted }]}>{t('authoring.slotsByLevel')}</Text>
      <Cells cells={row.cells.slice(PLAIN_COLUMNS)} level={row.level} />
      <BottomSheet visible={replacing !== null} onClose={() => setReplacing(null)}>
        <Text style={[styles.question, { color: palette.text }]}>
          {t('authoring.replaceTable')}
        </Text>
        <View style={styles.answers}>
          <Button text={t('authoring.keep')} onPress={() => setReplacing(null)} />
          <Button tone="filled" text={t('authoring.replace')} onPress={replace} />
        </View>
      </BottomSheet>
    </View>
  );
}

function Cells({ cells, level }: { cells: LevelCell[]; level: number }) {
  const { edit } = useEditor();
  return (
    <View style={styles.cells}>
      {cells.map((cell) => (
        // Another level gets new boxes, so none keeps what was typed here.
        <View key={`${level}/${cell.key}`} style={styles.cell}>
          <TextBox
            label={cell.label}
            numeric
            placeholder={cell.placeholder}
            value={cell.value}
            change={(raw) => edit(cell.change(raw))}
          />
        </View>
      ))}
    </View>
  );
}

function Turn({
  icon,
  label,
  disabled,
  press,
}: {
  icon: string;
  label: string;
  disabled: boolean;
  press: () => void;
}) {
  const { palette } = useAppearance();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      style={[styles.turn, disabled && styles.disabled]}
      onPress={press}
    >
      <Icon name={icon} color={palette.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  table: { gap: 8 },
  level: { flexDirection: 'row', alignItems: 'center' },
  pick: { flex: 1 },
  turn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.4 },
  caption: { fontSize: 12 },
  cells: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  cell: { flexBasis: '30%', flexGrow: 1 },
  question: { fontSize: 16 },
  answers: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
});
