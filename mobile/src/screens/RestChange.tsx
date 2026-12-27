import { useEffect, useState, useSyncExternalStore } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { REST_LABELS, type RestMoment } from '../../../shared/characters/choiceChange';
import type { CasterChange, RestChangeView } from '../../../shared/characters/restChange';
import {
  createRestChangeStore,
  type RestChangeStore,
} from '../../../shared/characters/restChangeStore';
import { failureText } from '../../../shared/characters/sheetStore';
import type { Character } from '../../../shared/models/Character';
import { FeatureChoices } from '../creation/FeatureChoices';
import { GrantsPicker } from '../creation/GrantsPicker';
import { SpellPicker } from '../creation/SpellPicker';
import type { Place } from '../navigation/stack';
import { useAppearance } from '../ui/appearance';
import { BottomStrip } from '../ui/BottomStrip';
import { Button } from '../ui/Button';
import { LoadingBar } from '../ui/LoadingBar';
import { PickField } from '../ui/Pick';
import { databaseApi } from './LevelUp';

/** What the character may change when a rest ends. */
export function RestChange({
  uuid,
  rest,
  go,
  leave,
}: {
  uuid: string;
  /** The rest just finished, when the screen opens from one. */
  rest?: RestMoment;
  go: (place: Place) => void;
  leave: () => void;
}) {
  const { palette, t, translate } = useAppearance();
  const { store, state } = useRestChange(uuid, rest);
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
          {t('restChange.title')}
        </Text>
        {state.context === null && state.busy && <LoadingBar />}
        {state.failure !== null && (
          <Text accessibilityRole="alert" style={{ color: palette.error }}>
            {failureText(state.failure, uuid, translate)}
          </Text>
        )}
        {view !== null && state.draft !== null && (
          <Changes view={view} draft={state.draft} moment={state.moment} store={store} />
        )}
      </ScrollView>
      <BottomStrip current={{ name: 'restChange', uuid }} go={go}>
        <Button tone="outlined" text={t('sheet.cancel')} onPress={leave} />
        <Button
          tone="filled"
          text={t('restChange.save')}
          disabled={view?.changed !== true || view.complete !== true || state.busy}
          onPress={save}
        />
      </BottomStrip>
    </>
  );
}

function Changes({
  view,
  draft,
  moment,
  store,
}: {
  view: RestChangeView;
  draft: Character;
  moment: RestMoment;
  store: RestChangeStore;
}) {
  const { palette, t } = useAppearance();
  return (
    <>
      {view.moments.length === 0 && (
        <Text style={{ color: palette.muted }}>{t('restChange.none')}</Text>
      )}
      {view.moments.length > 1 && (
        <PickField
          label={t('restChange.moment')}
          value={moment}
          options={view.moments.map((entry) => ({ value: entry, label: t(REST_LABELS[entry]) }))}
          choose={(value) => store.chooseMoment(value as RestMoment)}
        />
      )}
      {!view.complete && (
        <Text accessibilityRole="alert" style={{ color: palette.error }}>
          {t('restChange.incomplete')}
        </Text>
      )}
      {view.masteries.map(({ inputs, hint }) => (
        <View key={inputs.classChoice.ref} style={styles.section}>
          <Text style={[styles.heading, { color: palette.text }]}>{t('restChange.mastery')}</Text>
          <Text style={{ color: palette.muted }}>{hint}</Text>
          <GrantsPicker {...inputs} change={store.setGrants} />
        </View>
      ))}
      {view.swaps.map((swap) => (
        <View key={swap.feature} style={styles.section}>
          <Text style={[styles.heading, { color: palette.text }]}>{swap.name}</Text>
          <PickField
            label={t('restChange.cantrip')}
            value={swap.spell}
            searchable
            options={swap.options.map((spell) => ({ value: spell.ref, label: spell.name }))}
            choose={(spell) => store.chooseCantrip(swap.feature, spell)}
          />
        </View>
      ))}
      {view.choices.map((inputs, index) => (
        <FeatureChoices key={index} inputs={inputs} change={store.setFeatureChoices} />
      ))}
      {view.casters.length > 1 && view.caster !== null && (
        <PickField
          label={t('levelUp.class')}
          value={view.caster.classChoice.ref}
          options={view.casters.map((entry) => ({ value: entry.ref, label: entry.label }))}
          choose={store.chooseClass}
        />
      )}
      {view.caster !== null && <Spells caster={view.caster} draft={draft} store={store} />}
    </>
  );
}

function Spells({
  caster,
  draft,
  store,
}: {
  caster: CasterChange;
  draft: Character;
  store: RestChangeStore;
}) {
  const { palette } = useAppearance();
  return (
    <>
      {caster.hints.map((hint) => (
        <Text key={hint} style={{ color: palette.muted }}>
          {hint}
        </Text>
      ))}
      <SpellPicker
        classChoice={caster.classChoice}
        level={caster.level}
        options={caster.options}
        spells={draft.spells}
        cantrips={draft.cantrips}
        subclass={caster.subclass}
        bookSpells={caster.book}
        kept={caster.kept}
        change={store.setSpells}
      />
    </>
  );
}

function useRestChange(uuid: string, rest: RestMoment | undefined) {
  const { translate, locale } = useAppearance();
  const [store] = useState(() => createRestChangeStore(databaseApi(locale), uuid, translate, rest));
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
  section: { gap: 8 },
  heading: { fontSize: 18, fontWeight: '500' },
});
