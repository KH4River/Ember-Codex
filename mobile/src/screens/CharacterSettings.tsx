import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  rollPreferenceRows,
  setRollPreference,
  type PreferenceChoice,
} from '../../../shared/characters/sheetPreferences';
import {
  pickShortcut,
  setShortcuts,
  sheetSections,
  shortcutsFor,
} from '../../../shared/characters/sheetSections';
import type { SheetStore } from '../../../shared/characters/sheetStore';
import type { RollPreferences } from '../../../shared/models/Advantage';
import type { SheetData } from '../../../shared/models/Sheet';
import type { SheetSection } from '../../../shared/models/SheetSection';
import type { Place } from '../navigation/stack';
import { Line } from '../sheet/parts';
import { SECTION_LOOKS } from '../sheet/ViewTabs';
import { useAppearance } from '../ui/appearance';
import { BottomStrip } from '../ui/BottomStrip';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { LoadingBar } from '../ui/LoadingBar';
import { Notice, useSheet } from './Sheet';

/** What one character's player sets up: the bar and the advantage habits. */
export function CharacterSettings({ uuid, go }: { uuid: string; go: (place: Place) => void }) {
  const { store, sheet, failure, defaults } = useSheet(uuid);
  let retry = store.load;
  if (sheet !== null) {
    retry = store.flush;
  }
  return (
    <>
      <View style={styles.screen}>
        {sheet === null && failure === null && <LoadingBar />}
        {failure !== null && <Notice failure={failure} uuid={uuid} retry={retry} />}
        {sheet !== null && <Settings sheet={sheet} store={store} defaults={defaults} />}
      </View>
      <BottomStrip current={{ name: 'characterSettings', uuid }} go={go} />
    </>
  );
}

function Settings({
  sheet,
  store,
  defaults,
}: {
  sheet: SheetData;
  store: SheetStore;
  defaults: RollPreferences;
}) {
  const { palette, t } = useAppearance();
  return (
    <ScrollView contentContainerStyle={styles.list}>
      <View>
        <Text style={[styles.title, { color: palette.text }]}>{sheet.character.name}</Text>
        <Text style={{ color: palette.muted }}>{t('mobile.characterSettings')}</Text>
      </View>
      <Shortcuts sheet={sheet} store={store} />
      <Text style={[styles.heading, { color: palette.muted }]}>{t('mobile.advantage')}</Text>
      <Habits sheet={sheet} store={store} defaults={defaults} />
    </ScrollView>
  );
}

function Shortcuts({ sheet, store }: { sheet: SheetData; store: SheetStore }) {
  const { palette, t } = useAppearance();
  const [picked, setPicked] = useState<SheetSection[]>([]);
  let shown: readonly SheetSection[] = picked;
  if (picked.length === 0) {
    shown = shortcutsFor(sheet);
  }

  function pick(section: SheetSection) {
    const next = pickShortcut(picked, section);
    if (next.length < 2) {
      setPicked(next);
      return;
    }
    setPicked([]);
    store.update((past) => setShortcuts(past, [next[0], next[1]]));
  }

  function useDefault() {
    setPicked([]);
    store.update((past) => setShortcuts(past, null));
  }

  return (
    <>
      <View>
        <Text style={[styles.heading, { color: palette.muted }]}>{t('mobile.shortcuts')}</Text>
        <Text style={{ color: palette.muted }}>{t('mobile.shortcutsHint')}</Text>
      </View>
      {sheetSections(sheet).map((section) => (
        <Choice
          key={section}
          section={section}
          place={shown.indexOf(section) + 1}
          press={() => pick(section)}
        />
      ))}
      <Button tone="outlined" text={t('mobile.useDefault')} onPress={useDefault} />
    </>
  );
}

/** A section with its place in the bar, or none when `place` is 0. */
function Choice({
  section,
  place,
  press,
}: {
  section: SheetSection;
  place: number;
  press: () => void;
}) {
  const { palette, t } = useAppearance();
  const { label, icon } = SECTION_LOOKS[section];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: place > 0 }}
      style={[styles.choice, { borderColor: palette.line }]}
      onPress={press}
    >
      <Icon name={icon} color={palette.primary} />
      <Text style={[styles.choiceName, { color: palette.text }]}>{t(label)}</Text>
      {place > 0 && (
        <View style={[styles.place, { backgroundColor: palette.selected }]}>
          <Text style={{ color: palette.onSelected }}>{place}</Text>
        </View>
      )}
    </Pressable>
  );
}

function Habits({
  sheet,
  store,
  defaults,
}: {
  sheet: SheetData;
  store: SheetStore;
  defaults: RollPreferences;
}) {
  const { translate } = useAppearance();

  function next(value: PreferenceChoice, options: { value: PreferenceChoice }[]) {
    const at = options.findIndex((option) => option.value === value);
    return options[(at + 1) % options.length].value;
  }

  return rollPreferenceRows(sheet, defaults, translate).map((row) => (
    <Line
      key={row.kind}
      name={row.label}
      detail={row.options.find((option) => option.value === row.value)?.label}
      press={() =>
        store.update((past) => setRollPreference(past, row.kind, next(row.value, row.options)))
      }
    />
  ));
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  list: { padding: 16, gap: 8 },
  title: { fontSize: 24 },
  heading: { fontSize: 12, fontWeight: '500', marginTop: 8 },
  choice: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderRadius: 12,
  },
  choiceName: { flex: 1, fontSize: 16 },
  place: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
