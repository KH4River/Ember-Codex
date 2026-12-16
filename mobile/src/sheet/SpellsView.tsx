import { useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { damageForStep } from '../../../shared/characters/sheetOutcomes';
import { spendSlot } from '../../../shared/characters/sheetResources';
import { join } from '../../../shared/characters/sheetText';
import type { SlotRow } from '../../../shared/characters/sheetViews';
import type { SheetData } from '../../../shared/models/Sheet';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { Dropdown } from '../ui/Dropdown';
import type { OpenCast, ShowText } from './ActionRow';
import type { RollFlow } from '../../../shared/characters/rollFlow';
import type { SheetStore } from '../../../shared/characters/sheetStore';
import { attackDamage, spellList, type SpellListRow, type SpellSection } from './spellList';

/** The open level of each character's list, kept until the app closes. */
const openLevels = new Map<string, number | null>();

interface Props {
  uuid: string;
  sheet: SheetData;
  store: SheetStore;
  flow: RollFlow;
  showText: ShowText;
  openCast: OpenCast;
}

/** The spells by level, one level open at a time, with each level's slots in
 *  its closed row. */
export function SpellsView(props: Props) {
  const { palette, t, translate } = useAppearance();
  const sections = spellList(props.sheet, translate);
  const [open, setOpen] = useState(() => firstOpen(props.uuid, sections));
  if (sections === null) {
    return <Text style={[styles.down, { color: palette.muted }]}>{t('mobile.downNotice')}</Text>;
  }

  function toggle(level: number) {
    let next: number | null = level;
    if (open === level) next = null;
    openLevels.set(props.uuid, next);
    setOpen(next);
  }

  return (
    <View style={styles.list}>
      {sections.map((section) => {
        const { level } = section;
        if (level === null) {
          return <PactSlots key="pact" section={section} store={props.store} />;
        }
        return (
          <Dropdown
            key={level}
            title={section.label}
            count={cantripCount(section)}
            open={open === level}
            toggle={() => toggle(level)}
            aside={<Slots slots={section.slots} store={props.store} />}
          >
            {section.rows.map((row) => (
              <SpellRow key={row.key} {...props} row={row} level={level} />
            ))}
          </Dropdown>
        );
      })}
    </View>
  );
}

function firstOpen(uuid: string, sections: SpellSection[] | null): number | null {
  const kept = openLevels.get(uuid);
  if (kept !== undefined) return kept;
  return sections?.find((section) => section.level !== null)?.level ?? null;
}

/** A level with slots counts them; cantrips count their spells. */
function cantripCount(section: SpellSection): number {
  if (section.level === 0) return section.rows.length;
  return 0;
}

function PactSlots({ section, store }: { section: SpellSection; store: SheetStore }) {
  const { palette } = useAppearance();
  const nameWidth = 72 * useWindowDimensions().fontScale;
  return (
    <View style={[styles.pact, { borderColor: palette.line }]}>
      <Text style={[styles.pactName, { color: palette.text, minWidth: nameWidth }]}>
        {section.label}
      </Text>
      <Slots slots={section.slots} store={store} />
    </View>
  );
}

/** One dot per slot: an open one spends it, a spent one gives it back. */
function Slots({ slots, store }: { slots: SlotRow[]; store: SheetStore }) {
  const { palette, t } = useAppearance();
  return slots.map((slot) => (
    <View key={slot.pool} style={styles.slots}>
      {Array.from({ length: slot.max }, (_, index) => {
        const used = index < slot.spent;
        let label = t('sheet.slot.spend', { level: slot.level });
        let change = 1;
        if (used) {
          label = t('sheet.slot.regain', { level: slot.level });
          change = -1;
        }
        return (
          <Pressable
            key={index}
            accessibilityRole="button"
            accessibilityLabel={label}
            style={styles.target}
            onPress={() => store.update((past) => spendSlot(past, slot.pool, slot.level, change))}
          >
            <View
              style={[
                styles.dot,
                { borderColor: palette.line },
                used && { backgroundColor: palette.primary, borderColor: palette.primary },
              ]}
            />
          </Pressable>
        );
      })}
      <Text style={[styles.count, { color: palette.muted }]}>
        {slot.max - slot.spent}/{slot.max}
      </Text>
    </View>
  ));
}

function SpellRow({
  row,
  level,
  flow,
  showText,
  openCast,
}: Props & { row: SpellListRow; level: number }) {
  const { palette, t } = useAppearance();
  // Wide enough for a long word at any text size; the buttons wrap instead.
  const nameWidth = 80 * useWindowDimensions().fontScale;
  const { spell, cast } = row;
  const empty = cast !== null && cast.needsSlot && cast.castLevels.length === 0;
  const parts = [spell.castingTime];
  if (spell.concentration) parts.push(t('sheet.concentration'));
  if (spell.ritual) parts.push(t('sheet.ritual'));
  if (empty) parts.push(t('mobile.noSlots'));
  let damage = null;
  if (cast !== null) damage = attackDamage(cast, level);
  return (
    <View style={[styles.row, { borderColor: palette.line }]}>
      <Pressable
        accessibilityRole="button"
        style={[styles.named, { minWidth: nameWidth }]}
        onPress={() => showText(spell.name, spell.description)}
      >
        <Text style={[styles.name, { color: palette.text }]}>{spell.name}</Text>
        <Text style={[styles.sub, { color: palette.muted }]}>{join(...parts)}</Text>
      </Pressable>
      <View style={styles.buttons}>
        {damage !== null && (
          <Button
            tone="outlined"
            text={damageForStep(damage.step)}
            label={`${t('sheet.column.damage')}: ${spell.name} ${damageForStep(damage.step)}`}
            onPress={() => flow.damageRoll(damage.action, damage.step)}
          />
        )}
        {cast !== null && (
          <Button
            tone="tonal"
            text={t('sheet.cast')}
            label={t('mobile.castNamed', { name: spell.name })}
            disabled={empty}
            onPress={() => openCast(cast, level)}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { padding: 16, gap: 8 },
  down: { padding: 16, textAlign: 'center' },
  pact: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    paddingLeft: 12,
    // Room for the chevron the levels have, so every column of dots lines up.
    paddingRight: 40,
    borderWidth: 1,
    borderRadius: 12,
  },
  pactName: { flex: 1, fontSize: 16, fontWeight: '500' },
  slots: {
    flexShrink: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  target: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 20, height: 20, borderRadius: 10, borderWidth: 2 },
  count: { fontSize: 12, paddingHorizontal: 4, fontVariant: ['tabular-nums'] },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderTopWidth: 1,
    paddingVertical: 4,
  },
  named: { flex: 1, minHeight: 56, justifyContent: 'center' },
  buttons: {
    flexShrink: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 8,
  },
  name: { fontSize: 14, fontWeight: '500' },
  sub: { fontSize: 12 },
});
