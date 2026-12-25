import { useEffect, useState, useSyncExternalStore } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';

import { createPreparedChangeStore } from '../../../shared/characters/preparedChangeStore';
import { failureText } from '../../../shared/characters/sheetStore';
import { SpellPicker } from '../creation/SpellPicker';
import { database } from '../data/opSqlite';
import type { Place } from '../navigation/stack';
import { useAppearance } from '../ui/appearance';
import { BottomStrip } from '../ui/BottomStrip';
import { Button } from '../ui/Button';
import { LoadingBar } from '../ui/LoadingBar';
import { PickField } from '../ui/Pick';

/** The prepared spells a class changes when a Long Rest ends. */
export function Prepared({
  uuid,
  go,
  leave,
}: {
  uuid: string;
  go: (place: Place) => void;
  leave: () => void;
}) {
  const { palette, t, translate } = useAppearance();
  const { store, state } = usePrepared(uuid);
  const view = store.view();

  async function save() {
    const written = await store.save();
    if (written !== null) leave();
  }

  return (
    <>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.page}
        keyboardShouldPersistTaps="handled"
      >
        <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
          {t('prepared.title')}
        </Text>
        {state.context === null && state.busy && <LoadingBar />}
        {state.failure !== null && (
          <Text accessibilityRole="alert" style={{ color: palette.error }}>
            {failureText(state.failure, uuid, translate)}
          </Text>
        )}
        {view !== null && view.classes.length > 1 && (
          <PickField
            label={t('levelUp.class')}
            value={view.classChoice.ref}
            options={view.classes.map((entry) => ({ value: entry.ref, label: entry.label }))}
            choose={store.chooseClass}
          />
        )}
        {view !== null && (
          <>
            <Text style={{ color: palette.muted }}>{view.hint}</Text>
            <SpellPicker
              classChoice={view.classChoice}
              level={view.level}
              options={view.options}
              spells={state.spells.spells}
              cantrips={state.spells.cantrips}
              subclass={view.subclass}
              bookSpells={view.book}
              kept={view.kept}
              change={store.setSpells}
            />
          </>
        )}
      </ScrollView>
      <BottomStrip current={{ name: 'prepared', uuid }} go={go}>
        <Button tone="outlined" text={t('sheet.cancel')} onPress={leave} />
        <Button
          tone="filled"
          text={t('prepared.save')}
          disabled={view?.changed !== true || state.busy}
          onPress={save}
        />
      </BottomStrip>
    </>
  );
}

function usePrepared(uuid: string) {
  const { translate, locale } = useAppearance();
  const [store] = useState(() => {
    const api = {
      load: (id: string) => database.api.loadCharacter(id),
      listClasses: () => database.api.listClasses(),
      listClassOptions: (ref: string) => database.api.listClassOptions(ref),
      save: (character: Parameters<typeof database.api.saveCharacter>[0]) =>
        database.api.saveCharacter(character, locale),
    };
    return createPreparedChangeStore(api, uuid, translate);
  });
  const state = useSyncExternalStore(store.subscribe, store.state);

  useEffect(() => {
    store.load();
  }, [store]);

  return { store, state };
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  page: { gap: 12, padding: 16 },
  title: { fontSize: 24 },
});
