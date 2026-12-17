import { Pressable, StyleSheet, Text, View } from 'react-native';

import { textInfo, type SheetInfo } from '../../../shared/characters/sheetInfo';
import {
  inventoryEntries,
  toggleAttuned,
  toggleEquipped,
  type InventoryEntry,
} from '../../../shared/characters/sheetItems';
import type { SheetStore } from '../../../shared/characters/sheetStore';
import { coinText } from '../../../shared/characters/sheetText';
import { carriedWeight } from '../../../shared/characters/sheetViews';
import type { SheetData } from '../../../shared/models/Sheet';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { Dropdown } from '../ui/Dropdown';
import { Line } from './parts';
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
  const entries = inventoryEntries(props.sheet, translate);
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
            <Item key={entry.ref} {...props} entry={entry} />
          ))}
        </Dropdown>
      )}
      {carried.length > 0 && (
        <Dropdown title={t('mobile.carried')} count={carried.length} {...group('carried')}>
          {carried.map((entry) => (
            <Item key={entry.ref} {...props} entry={entry} />
          ))}
        </Dropdown>
      )}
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

function Item({ store, showInfo, entry }: Props & { entry: InventoryEntry }) {
  const detail = [entry.quantityText, entry.costText, ...entry.badges.map((badge) => badge.label)]
    .filter((part) => part !== null)
    .join(' · ');
  return (
    <Line
      name={entry.name}
      detail={detail}
      press={() => showInfo(textInfo(entry.name, entry.description))}
    >
      <Button
        tone="tonal"
        text={entry.equipLabel}
        onPress={() => store.update((past) => toggleEquipped(past, entry.ref))}
      />
      {entry.attuneLabel !== null && (
        <Button
          tone="outlined"
          text={entry.attuneLabel}
          onPress={() => store.update((past) => toggleAttuned(past, entry.ref))}
        />
      )}
    </Line>
  );
}

const styles = StyleSheet.create({
  list: { padding: 16, gap: 8 },
  tiles: { flexDirection: 'row', gap: 8 },
  tile: { flex: 1, borderWidth: 1, borderRadius: 12, padding: 12 },
  label: { fontSize: 12 },
  value: { fontSize: 18, fontWeight: '500', fontVariant: ['tabular-nums'] },
});
