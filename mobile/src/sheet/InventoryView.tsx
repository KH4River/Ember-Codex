import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { textInfo, type SheetInfo } from '../../../shared/characters/sheetInfo';
import {
  addCreatedItem,
  inventoryEntries,
  removeItem,
  setQuantity,
  toggleAttuned,
  toggleEquipped,
  togglePact,
  type InventoryEntry,
} from '../../../shared/characters/sheetItems';
import type { CreatedItem } from '../../../shared/models/CustomItem';
import type { SheetStore } from '../../../shared/characters/sheetStore';
import { coinText } from '../../../shared/characters/sheetText';
import { carriedWeight } from '../../../shared/characters/sheetViews';
import type { SheetData } from '../../../shared/models/Sheet';
import { EntryForm } from '../content/EntryForm';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { Dropdown } from '../ui/Dropdown';
import { BottomSheet } from '../ui/Sheet';
import { Line, Stepper } from './parts';
import { useOneOpen } from './useOneOpen';

interface Props {
  sheet: SheetData;
  store: SheetStore;
  showInfo: (info: SheetInfo) => void;
  openCoins: () => void;
}

/** What the character has on and what it carries. */
export function InventoryView(props: Props) {
  const { palette, t, translate } = useAppearance();
  const group = useOneOpen('equipped');
  const [leaving, setLeaving] = useState<InventoryEntry | null>(null);
  const [counting, setCounting] = useState<InventoryEntry['ref'] | null>(null);
  const [making, setMaking] = useState(false);
  const entries = inventoryEntries(props.sheet, translate);
  const counted = entries.find((entry) => entry.ref === counting);
  const worn = entries.filter((entry) => entry.equipped);
  const carried = entries.filter((entry) => !entry.equipped);
  return (
    <View style={styles.list}>
      <View style={styles.tiles}>
        <Tile
          label={t('mobile.carriedWeight')}
          value={t('sheet.pounds', { value: carriedWeight(entries) })}
        />
        <Tile
          label={t('mobile.coins')}
          value={coinText(props.sheet.character.goldCp, translate)}
          press={props.openCoins}
        />
      </View>
      {entries.length === 0 && <Text style={{ color: palette.muted }}>{t('mobile.noItems')}</Text>}
      {worn.length > 0 && (
        <Dropdown title={t('sheet.equipped')} count={worn.length} {...group('equipped')}>
          {worn.map((entry) => (
            <Item
              key={entry.ref}
              {...props}
              entry={entry}
              askToRemove={setLeaving}
              count={setCounting}
            />
          ))}
        </Dropdown>
      )}
      {carried.length > 0 && (
        <Dropdown title={t('mobile.carried')} count={carried.length} {...group('carried')}>
          {carried.map((entry) => (
            <Item
              key={entry.ref}
              {...props}
              entry={entry}
              askToRemove={setLeaving}
              count={setCounting}
            />
          ))}
        </Dropdown>
      )}
      <Pressable
        accessibilityRole="button"
        style={[styles.newItem, { borderColor: palette.line }]}
        onPress={() => setMaking(true)}
      >
        <Text style={{ color: palette.primary }}>{t('homebrew.newItem')}</Text>
      </Pressable>
      {making && (
        <EntryForm
          kind="item"
          start={{ mode: 'new' }}
          close={() => setMaking(false)}
          saved={(item) => props.store.update((past) => addCreatedItem(past, item as CreatedItem))}
        />
      )}
      <Quantity store={props.store} entry={counted} close={() => setCounting(null)} />
      <Removal store={props.store} entry={leaving} close={() => setLeaving(null)} />
    </View>
  );
}

function Tile({ label, value, press }: { label: string; value: string; press?: () => void }) {
  const { palette } = useAppearance();
  return (
    <Pressable
      accessibilityRole={press && 'button'}
      disabled={press === undefined}
      style={[styles.tile, { backgroundColor: palette.raised, borderColor: palette.line }]}
      onPress={press}
    >
      <Text style={[styles.label, { color: palette.muted }]}>{label}</Text>
      <Text style={[styles.value, { color: palette.text }]}>{value}</Text>
    </Pressable>
  );
}

function Removal({
  store,
  entry,
  close,
}: {
  store: SheetStore;
  entry: InventoryEntry | null;
  close: () => void;
}) {
  const { palette, t } = useAppearance();

  function remove(ref: InventoryEntry['ref']) {
    store.update((past) => removeItem(past, ref));
    close();
  }

  return (
    <BottomSheet visible={entry !== null} onClose={close}>
      {entry !== null && (
        <>
          <Text style={[styles.question, { color: palette.text }]}>
            {t('list.confirmRemove', { name: entry.name })}
          </Text>
          <View style={styles.answers}>
            <Button text={t('sheet.cancel')} onPress={close} />
            <Button tone="filled" text={t('list.remove')} onPress={() => remove(entry.ref)} />
          </View>
        </>
      )}
    </BottomSheet>
  );
}

function Quantity({
  store,
  entry,
  close,
}: {
  store: SheetStore;
  entry: InventoryEntry | undefined;
  close: () => void;
}) {
  const { palette, t } = useAppearance();

  function change(ref: InventoryEntry['ref'], quantity: number) {
    store.update((past) => setQuantity(past, ref, String(quantity)));
  }

  return (
    <BottomSheet visible={entry !== undefined} onClose={close}>
      {entry !== undefined && (
        <>
          <Text accessibilityRole="header" style={[styles.question, { color: palette.text }]}>
            {entry.name}
          </Text>
          <View style={styles.stepper}>
            <Stepper
              value={entry.quantity}
              min={1}
              max={Number.MAX_SAFE_INTEGER}
              change={(next) => change(entry.ref, next)}
            />
          </View>
          <Button text={t('sheet.close')} onPress={close} />
        </>
      )}
    </BottomSheet>
  );
}

function Item({
  store,
  showInfo,
  entry,
  askToRemove,
  count,
}: Props & {
  entry: InventoryEntry;
  askToRemove: (entry: InventoryEntry) => void;
  count: (ref: InventoryEntry['ref']) => void;
}) {
  const { t } = useAppearance();
  const detail = [entry.weightText, entry.costText, ...entry.badges.map((badge) => badge.label)]
    .filter((part) => part !== null)
    .join(' · ');
  return (
    <Line
      name={entry.name}
      detail={detail}
      press={() => showInfo(textInfo(entry.name, entry.description))}
    >
      <Button
        tone="outlined"
        text={`× ${entry.quantity}`}
        label={`${t('sheet.quantity')}: ${entry.name} ${entry.quantity}`}
        onPress={() => count(entry.ref)}
      />
      <Button
        tone="tonal"
        text={entry.equipLabel}
        onPress={() => store.updateGear((past) => toggleEquipped(past, entry.ref))}
      />
      {entry.attuneLabel !== null && (
        <Button
          tone="outlined"
          text={entry.attuneLabel}
          onPress={() => store.update((past) => toggleAttuned(past, entry.ref))}
        />
      )}
      {entry.pactLabel !== null && (
        <Button
          tone="outlined"
          text={entry.pactLabel}
          onPress={() => store.updateGear((past) => togglePact(past, entry.ref))}
        />
      )}
      <Button
        text={t('list.remove')}
        label={t('sheet.removeItem', { name: entry.name })}
        onPress={() => askToRemove(entry)}
      />
    </Line>
  );
}

const styles = StyleSheet.create({
  list: { padding: 16, gap: 8 },
  tiles: { flexDirection: 'row', gap: 8 },
  tile: { flex: 1, borderWidth: 1, borderRadius: 12, padding: 12 },
  label: { fontSize: 12 },
  value: { fontSize: 16, fontWeight: '500', fontVariant: ['tabular-nums'] },
  question: { fontSize: 16 },
  newItem: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 12,
  },
  stepper: { alignItems: 'center' },
  answers: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
});
