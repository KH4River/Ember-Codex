import { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { signed } from '../../../shared/characters/derive';
import { withHealing } from '../../../shared/characters/sheetHp';
import { toggleInspiration } from '../../../shared/characters/sheetInspiration';
import { levelAndClass } from '../../../shared/characters/sheetProfile';
import type { SheetData } from '../../../shared/models/Sheet';
import { pickPortrait } from '../platform/portraitFiles';
import { useAppearance } from '../ui/appearance';
import { Icon } from '../ui/Icon';
import { DeathSaves } from './DeathSaves';
import type { RollFlow } from '../../../shared/characters/rollFlow';
import type { SheetStore } from '../../../shared/characters/sheetStore';
import { vitals } from '../../../shared/characters/sheetVitals';

type Numbers = ReturnType<typeof vitals>;

/** The pinned block: who this is, their hit points and the three numbers
 *  asked for on most turns. */
export function PinnedBlock({
  sheet,
  store,
  flow,
  openHp,
}: {
  sheet: SheetData;
  store: SheetStore;
  flow: RollFlow;
  openHp: () => void;
}) {
  const numbers = vitals(sheet);
  return (
    <View style={styles.block}>
      <NameLine sheet={sheet} store={store} />
      {numbers.hp > 0 && <HpStat numbers={numbers} store={store} flow={flow} open={openHp} />}
      {numbers.hp === 0 && <DeathSaves sheet={sheet} store={store} flow={flow} heal={openHp} />}
      <StatRow numbers={numbers} rollInitiative={flow.initiative} />
    </View>
  );
}

function NameLine({ sheet, store }: { sheet: SheetData; store: SheetStore }) {
  const { palette, t, translate } = useAppearance();
  const { image, inspiration, name } = sheet.character;

  const [failed, setFailed] = useState<string | null>(null);
  const shown = Boolean(image?.src) && image?.src !== failed;
  let sparkle = palette.muted;
  if (inspiration) sparkle = palette.onSelected;

  async function changePortrait() {
    const src = await pickPortrait();
    if (src === null) return;
    await store.setPortrait({ src, altText: null });
  }

  return (
    <View style={styles.nameLine}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('portrait.change')}
        hitSlop={4}
        style={[styles.portrait, { borderColor: palette.line, backgroundColor: palette.raised }]}
        onPress={() => void changePortrait()}
      >
        {shown && (
          <Image
            source={{ uri: image?.src ?? undefined }}
            accessibilityLabel={image?.altText ?? name}
            style={styles.portraitImage}
            onError={() => setFailed(image?.src ?? null)}
          />
        )}
        {!shown && <Icon name="person" color={palette.muted} size={22} />}
      </Pressable>
      <View style={styles.who}>
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          style={[styles.name, { color: palette.text }]}
        >
          {name}
        </Text>
        <Text numberOfLines={1} style={[styles.classes, { color: palette.muted }]}>
          {levelAndClass(sheet, translate)}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('sheet.heroicInspiration')}
        accessibilityState={{ selected: inspiration }}
        hitSlop={4}
        style={[
          styles.inspiration,
          { borderColor: palette.line },
          inspiration && { backgroundColor: palette.selected, borderColor: palette.selected },
        ]}
        onPress={() => store.update(toggleInspiration)}
      >
        <Icon name="auto_awesome" color={sparkle} size={22} />
      </Pressable>
    </View>
  );
}

function HpStat({
  numbers,
  store,
  flow,
  open,
}: {
  numbers: Numbers;
  store: SheetStore;
  flow: RollFlow;
  open: () => void;
}) {
  const { palette, t } = useAppearance();
  let colour = palette.text;
  let muted = palette.muted;
  if (numbers.bloodied) {
    colour = palette.onErrorContainer;
    muted = palette.onErrorContainer;
  }
  return (
    <View
      style={[
        styles.hp,
        { backgroundColor: palette.raised, borderColor: palette.line },
        numbers.bloodied && {
          backgroundColor: palette.errorContainer,
          borderColor: palette.error,
        },
      ]}
    >
      <Step
        icon="remove"
        label={t('mobile.loseHp')}
        colour={colour}
        onPress={() => flow.damage(1)}
      />
      <Pressable accessibilityRole="button" style={styles.hpCentre} onPress={open}>
        <Text style={[styles.hpValue, { color: colour }]}>
          {numbers.hp}
          <Text style={[styles.hpMax, { color: muted }]}> / {numbers.max}</Text>
        </Text>
        {numbers.temp > 0 && (
          <Text style={[styles.note, { color: muted }]}>
            +{numbers.temp} {t('sheet.hpTemp')}
          </Text>
        )}
        {numbers.bloodied && (
          <Text style={[styles.badge, { backgroundColor: palette.error, color: palette.surface }]}>
            {t('sheet.bloodied')}
          </Text>
        )}
      </Pressable>
      <Step
        icon="add"
        label={t('mobile.regainHp')}
        colour={colour}
        onPress={() => store.update((sheet) => withHealing(sheet, 1))}
      />
    </View>
  );
}

function Step({
  icon,
  label,
  colour,
  onPress,
}: {
  icon: string;
  label: string;
  colour: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      style={styles.step}
      onPress={onPress}
    >
      <Icon name={icon} color={colour} />
    </Pressable>
  );
}

function StatRow({ numbers, rollInitiative }: { numbers: Numbers; rollInitiative: () => void }) {
  const { palette, t } = useAppearance();
  return (
    <View style={styles.row}>
      <Stat
        label={t('sheet.ac')}
        value={String(numbers.armourClass)}
        note={numbers.armourClassManual ? t('sheet.manual') : undefined}
        outline={palette.primary}
      />
      <Stat
        label={t('sheet.initiative')}
        value={signed(numbers.initiative)}
        roll={rollInitiative}
      />
      {numbers.speed !== null && (
        <Stat
          label={t('sheet.speed')}
          value={t('sheet.speedFeet', { value: numbers.speed })}
          note={numbers.speedManual ? t('sheet.manual') : undefined}
        />
      )}
      <Stat label={t('sheet.profShort')} value={signed(numbers.proficiencyBonus)} />
    </View>
  );
}

function Stat({
  label,
  value,
  note,
  outline,
  roll,
}: {
  label: string;
  value: string;
  note?: string;
  outline?: string;
  /** Makes the stat a button, marked with the die glyph. */
  roll?: () => void;
}) {
  const { palette } = useAppearance();
  return (
    <Pressable
      disabled={roll === undefined}
      accessibilityRole={roll && 'button'}
      onPress={roll}
      style={[
        styles.stat,
        { backgroundColor: palette.raised, borderColor: palette.line },
        outline !== undefined && [styles.outlined, { borderColor: outline }],
      ]}
    >
      <View style={styles.caption}>
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[styles.note, styles.centred, { color: palette.muted }]}
        >
          {label}
        </Text>
        {roll !== undefined && <Icon name="casino" color={palette.muted} size={12} />}
      </View>
      <Text style={[styles.statValue, styles.centred, { color: palette.text }]}>{value}</Text>
      {note !== undefined && (
        <Text style={[styles.note, styles.centred, { color: palette.muted }]}>{note}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  block: { paddingHorizontal: 16, paddingBottom: 8, gap: 8 },
  nameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 40,
    paddingTop: 8,
  },
  portrait: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  portraitImage: { width: 40, height: 40 },
  inspiration: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  who: { flex: 1, flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  name: { flexShrink: 1, fontSize: 16, fontWeight: '500' },
  classes: { flexShrink: 1, fontSize: 14 },
  hp: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
  },
  step: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  hpCentre: { flex: 1, alignItems: 'center', paddingVertical: 4 },
  hpValue: { fontSize: 28, fontVariant: ['tabular-nums'] },
  hpMax: { fontSize: 16 },
  note: { fontSize: 12, fontVariant: ['tabular-nums'] },
  centred: { flexShrink: 1, textAlign: 'center' },
  caption: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  badge: {
    fontSize: 12,
    paddingHorizontal: 8,
    borderRadius: 999,
    overflow: 'hidden',
  },
  row: { flexDirection: 'row', gap: 8 },
  stat: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 56,
    padding: 4,
    borderWidth: 1,
    borderRadius: 12,
  },
  outlined: { borderWidth: 2 },
  statValue: { fontSize: 22, fontVariant: ['tabular-nums'] },
});
