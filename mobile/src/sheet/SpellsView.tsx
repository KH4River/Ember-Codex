import { useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { deriveSheet } from '../../../shared/characters/derive';
import { canAct } from '../../../shared/characters/sheetHp';
import { pips, spendSlot, usesText } from '../../../shared/characters/sheetResources';
import { join, slotPipLabel } from '../../../shared/characters/sheetText';
import type { SlotRow } from '../../../shared/characters/sheetViews';
import type { SheetData, SheetDerived } from '../../../shared/models/Sheet';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { Dropdown } from '../ui/Dropdown';
import type { OpenCast } from './ActionRow';
import { spellInfo, type SheetInfo } from '../../../shared/characters/sheetInfo';
import type { RollFlow } from '../../../shared/characters/rollFlow';
import type { SheetStore } from '../../../shared/characters/sheetStore';
import {
  castingLines,
  spellCells,
  spellExtras,
  spellList,
  type CastingLine,
  type SpellListRow,
  type SpellSection,
} from '../../../shared/characters/sheetSpells';

/** The open level of each character's list, kept until the app closes. */
const openLevels = new Map<string, number | null>();

interface Props {
  uuid: string;
  sheet: SheetData;
  store: SheetStore;
  flow: RollFlow;
  showInfo: (info: SheetInfo) => void;
  openCast: OpenCast;
}

/** The spells by level, one level open at a time, with each level's slots in
 *  its closed row. */
export function SpellsView(props: Props) {
  const { palette, t, translate } = useAppearance();
  const sections = spellList(props.sheet, translate);
  const down = !canAct(props.sheet);
  const casting = deriveSheet(props.sheet).spellcasting;
  const [open, setOpen] = useState(() => firstOpen(props.uuid, sections));

  function toggle(level: number) {
    let next: number | null = level;
    if (open === level) next = null;
    openLevels.set(props.uuid, next);
    setOpen(next);
  }

  return (
    <View style={styles.list}>
      {down && (
        <Text style={[styles.down, { color: palette.muted }]}>{t('mobile.downNotice')}</Text>
      )}
      {castingLines(casting, translate).map((line) => (
        <Casting key={line.key} line={line} />
      ))}
      {props.sheet.spells.length === 0 && (
        <Text style={{ color: palette.muted }}>{t('sheet.noSpell')}</Text>
      )}
      {sections.map((section) => {
        const { level } = section;
        if (level === null) {
          return <PactSlots key="pact" section={section} store={props.store} down={down} />;
        }
        return (
          <Dropdown
            key={level}
            title={section.label}
            count={cantripCount(section)}
            open={open === level}
            toggle={() => toggle(level)}
            aside={<Slots slots={section.slots} store={props.store} down={down} />}
          >
            {section.rows.map((row) => (
              <SpellRow key={row.key} {...props} casting={casting} row={row} level={level} />
            ))}
          </Dropdown>
        );
      })}
    </View>
  );
}

/** What a casting class casts with. */
function Casting({ line }: { line: CastingLine }) {
  const { palette } = useAppearance();
  return (
    <View style={[styles.casting, { backgroundColor: palette.card, borderColor: palette.line }]}>
      <Text style={[styles.castingName, { color: palette.muted }]}>
        {join(line.name, line.ability)}
      </Text>
      <Text style={[styles.name, { color: palette.text }]}>{line.saveDc}</Text>
      <Text style={[styles.name, { color: palette.text }]}>{line.attack}</Text>
    </View>
  );
}

function firstOpen(uuid: string, sections: SpellSection[]): number | null {
  const kept = openLevels.get(uuid);
  if (kept !== undefined) return kept;
  return sections.find((section) => section.level !== null)?.level ?? null;
}

/** A level with slots counts them; cantrips count their spells. */
function cantripCount(section: SpellSection): number {
  if (section.level === 0) return section.rows.length;
  return 0;
}

function PactSlots({
  section,
  store,
  down,
}: {
  section: SpellSection;
  store: SheetStore;
  down: boolean;
}) {
  const { palette } = useAppearance();
  const nameWidth = 72 * useWindowDimensions().fontScale;
  return (
    <View style={[styles.pact, { borderColor: palette.line }]}>
      <Text style={[styles.pactName, { color: palette.text, minWidth: nameWidth }]}>
        {section.label}
      </Text>
      <Slots slots={section.slots} store={store} down={down} />
    </View>
  );
}

/** One dot per slot: an open one spends it, a spent one gives it back. */
function Slots({ slots, store, down }: { slots: SlotRow[]; store: SheetStore; down: boolean }) {
  const { palette, translate } = useAppearance();
  return slots.map((slot) => (
    <View key={slot.pool} style={styles.slots}>
      {pips(slot.max, slot.spent).map((pip, index) => {
        return (
          <Pressable
            key={index}
            accessibilityRole="button"
            accessibilityLabel={slotPipLabel(slot.level, pip, translate)}
            disabled={down}
            style={styles.target}
            onPress={() =>
              store.update((past) => spendSlot(past, slot.pool, slot.level, pip.change))
            }
          >
            <View
              style={[
                styles.dot,
                { borderColor: palette.line },
                pip.used && { backgroundColor: palette.primary, borderColor: palette.primary },
              ]}
            />
          </Pressable>
        );
      })}
      <Text style={[styles.count, { color: palette.muted }]}>{usesText(slot.max, slot.spent)}</Text>
    </View>
  ));
}

function SpellRow({
  sheet,
  casting,
  row,
  level,
  flow,
  showInfo,
  openCast,
}: Props & { casting: SheetDerived['spellcasting']; row: SpellListRow; level: number }) {
  const { palette, t, translate } = useAppearance();
  // Wide enough for a long word at any text size; the buttons wrap instead.
  const nameWidth = 80 * useWindowDimensions().fontScale;
  const { spell, cast } = row;
  const down = !canAct(sheet);
  const cells = spellCells(sheet, casting, spell, level, flow.damageType, translate);
  const { ritual } = cells;
  let hit: string | null = null;
  if (cells.hit !== null) hit = `${t('sheet.column.hit')} ${cells.hit}`;
  let uses: string | null = null;
  if (cells.uses !== null) uses = t('mobile.freeUses', { uses: cells.uses });
  const line = join(
    spell.castingTime,
    spell.range,
    hit,
    spell.duration,
    spell.components,
    uses,
    ...cells.tags
  );
  return (
    <View style={[styles.row, { borderColor: palette.line }]}>
      <Pressable
        accessibilityRole="button"
        style={[styles.named, { minWidth: nameWidth }]}
        onPress={() => showInfo(spellInfo(spell))}
      >
        <Text style={[styles.name, { color: palette.text }]}>{spell.name}</Text>
        <Text style={[styles.sub, { color: palette.muted }]}>{line}</Text>
      </Pressable>
      <View style={styles.buttons}>
        {spellExtras(cells, translate).map((extra, index) => {
          let tone: 'outlined' | 'heal' = 'outlined';
          if ('again' in extra) tone = 'heal';
          return (
            <Button
              key={index}
              tone={tone}
              text={extra.text}
              label={`${spell.name}: ${extra.text}`}
              disabled={down}
              onPress={() => flow.spellExtra(extra)}
            />
          );
        })}
        {cast !== null && (
          <Button
            tone="tonal"
            text={t('sheet.cast')}
            label={t('mobile.castNamed', { name: spell.name })}
            disabled={cells.blocked}
            onPress={() => openCast(cast, level)}
          />
        )}
        {ritual !== null && (
          <Button
            tone="outlined"
            text={t('sheet.ritual')}
            label={`${t('sheet.ritual')}: ${spell.name}`}
            disabled={down}
            onPress={() => flow.start(ritual)}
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
  casting: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 12,
    padding: 12,
    borderWidth: 1,
    borderRadius: 12,
  },
  castingName: { flex: 1, fontSize: 12 },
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
