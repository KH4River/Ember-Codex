import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  createLevelUpStore,
  levelUpProblems,
  type LevelUpApi,
  type LevelUpState,
  type LevelUpStore,
} from '../../../shared/characters/levelUpStore';
import {
  levelUpSections,
  levelUpView,
  openDropdown,
  type LevelUpStep,
  type LevelUpView,
} from '../../../shared/characters/levelUpView';
import { matchesName } from '../../../shared/characters/listRows';
import type { Locale } from '../../../shared/i18n/messages';
import { FeatureChoices } from '../creation/FeatureChoices';
import { GrantsPicker } from '../creation/GrantsPicker';
import { SpellPicker } from '../creation/SpellPicker';
import { database } from '../data/opSqlite';
import type { Place } from '../navigation/stack';
import { useAppearance } from '../ui/appearance';
import { BottomStrip } from '../ui/BottomStrip';
import { Button } from '../ui/Button';
import { Dropdown } from '../ui/Dropdown';
import { LoadingBar } from '../ui/LoadingBar';
import { OptionRow, PickField } from '../ui/Pick';
import { SearchField } from '../ui/SearchField';

export function LevelUp({
  uuid,
  go,
  leave,
  saved,
}: {
  uuid: string;
  go: (place: Place) => void;
  leave: () => void;
  /** Takes the screen's place with the levelled character's sheet. */
  saved: (uuid: string) => void;
}) {
  const { palette, translate } = useAppearance();
  const { store, state } = useLevelUp(uuid);
  const { context, choices, reviewing, busy } = state;
  let view: LevelUpView | null = null;
  if (context !== null) {
    view = levelUpView(context, choices, translate);
  }
  const problems = [
    ...levelUpProblems(state.failure, uuid, translate),
    ...(view?.plan.problems ?? []),
  ];

  async function confirm() {
    const written = await store.confirm();
    if (written !== null) {
      saved(written);
    }
  }

  return (
    <>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.page}
        keyboardShouldPersistTaps="handled"
      >
        {context === null && busy && <LoadingBar />}
        {context !== null && <Heading name={context.character.name} view={view} />}
        {problems.map((problem) => (
          <Text key={problem} accessibilityRole="alert" style={{ color: palette.error }}>
            {problem}
          </Text>
        ))}
        {view !== null && !reviewing && <Editing store={store} state={state} view={view} />}
        {view !== null && reviewing && <Review store={store} view={view} />}
      </ScrollView>
      <BottomStrip current={{ name: 'levelUp', uuid }} go={go}>
        {!reviewing && (
          <Answering leave={leave} ready={view?.ready === true} review={store.review} />
        )}
        {reviewing && <Confirming busy={busy} back={store.back} confirm={confirm} />}
      </BottomStrip>
    </>
  );
}

export function databaseApi(locale: Locale): LevelUpApi {
  return {
    load: (uuid) => database.api.loadCharacter(uuid),
    listClasses: () => database.api.listClasses(),
    listClassOptions: (ref) => database.api.listClassOptions(ref),
    getSpeciesDetail: (ref) => database.api.getSpeciesDetail(ref),
    listCreationContent: () => database.api.listCreationContent(),
    save: (character) => database.api.saveCharacter(character, locale),
  };
}

/** The store of this level. The system back leaves the review before it leaves
 *  the screen. */
function useLevelUp(uuid: string) {
  const { translate, locale } = useAppearance();
  const [store] = useState(() => createLevelUpStore(databaseApi(locale), uuid, translate));
  const state = useSyncExternalStore(store.subscribe, store.state);

  useEffect(() => {
    store.load();
  }, [store]);

  useEffect(() => {
    if (!state.reviewing) {
      return;
    }
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      // Back waits while the level is being written.
      if (!state.busy) store.back();
      return true;
    });
    return () => listener.remove();
  }, [store, state.reviewing, state.busy]);

  return { store, state };
}

function Heading({ name, view }: { name: string; view: LevelUpView | null }) {
  const { palette, t } = useAppearance();
  return (
    <>
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
        {t('levelUp.title', { name })}
      </Text>
      {view !== null && <Text style={{ color: palette.muted }}>{view.classLine}</Text>}
    </>
  );
}

function Answering({
  leave,
  ready,
  review,
}: {
  leave: () => void;
  ready: boolean;
  review: () => void;
}) {
  const { t } = useAppearance();
  return (
    <>
      <Button tone="outlined" text={t('sheet.cancel')} onPress={leave} />
      <Button tone="filled" text={t('levelUp.reviewAction')} disabled={!ready} onPress={review} />
    </>
  );
}

function Confirming({
  busy,
  back,
  confirm,
}: {
  busy: boolean;
  back: () => void;
  confirm: () => void;
}) {
  const { t } = useAppearance();
  return (
    <>
      <Button tone="outlined" text={t('levelUp.back')} disabled={busy} onPress={back} />
      <Button tone="filled" text={t('levelUp.confirm')} disabled={busy} onPress={confirm} />
    </>
  );
}

interface EditingProps {
  store: LevelUpStore;
  state: LevelUpState;
  view: LevelUpView;
}

function Editing({ store, state, view }: EditingProps) {
  const { palette, t } = useAppearance();
  const open = openDropdown(view, state.picked);
  return (
    <>
      {view.subclassMissing && (
        <Text
          style={[styles.notice, { backgroundColor: palette.selected, color: palette.onSelected }]}
        >
          {t('levelUp.subclassRequired')}
        </Text>
      )}
      {view.classes.length > 1 && (
        <PickField
          label={t('levelUp.classSection')}
          value={state.choices.classRef}
          searchable
          options={view.classes.map((entry) => ({ value: entry.ref, label: entry.label }))}
          choose={store.chooseClass}
        />
      )}
      {levelUpSections(view).map((section) => (
        <Section
          key={section.id}
          section={section}
          open={open === section.id}
          store={store}
          state={state}
          view={view}
        />
      ))}
      {!view.ready && <Text style={{ color: palette.muted }}>{t('levelUp.answer')}</Text>}
    </>
  );
}

function Section({
  section,
  open,
  ...props
}: EditingProps & { section: LevelUpStep; open: boolean }) {
  const { t } = useAppearance();
  const { store, view } = props;

  function toggle() {
    // The class choice has no group of its own, so picking it closes them all.
    if (open) {
      store.open('class');
      return;
    }
    store.open(section.id);
  }

  let note: string | undefined;
  if (section.id === 'hp') {
    note = `+${view.hpGain}`;
  }
  if (section.id === 'subclass') {
    note = view.chosenSubclass?.name ?? t('mobile.choose');
  }
  if (section.id === 'grants' && view.openChoices > 0) {
    note = t('mobile.toMake', { count: view.openChoices });
  }
  if (section.id === 'choices' && view.openPicks > 0) {
    note = t('mobile.toMake', { count: view.openPicks });
  }
  let count;
  if (section.id === 'features') {
    count = view.featureNames.length;
  }
  return (
    <Dropdown title={t(section.label)} note={note} count={count} open={open} toggle={toggle}>
      {section.id === 'hp' && <HitPoints {...props} />}
      {section.id === 'subclass' && <Subclass {...props} />}
      {section.id === 'features' && <Features view={view} />}
      {section.id === 'grants' && <Grants {...props} />}
      {section.id === 'choices' && <Choices {...props} />}
      {section.id === 'spells' && <Spells {...props} />}
    </Dropdown>
  );
}

function HitPoints({ store, state, view }: EditingProps) {
  const { palette, t } = useAppearance();
  const label = t('levelUp.roll', { hitDie: view.plan.hitDie });
  return (
    <View style={styles.body}>
      {state.context?.character.rules.hpType === 'rolled' && (
        <>
          <Text style={{ color: palette.text }}>{label}</Text>
          <TextInput
            accessibilityLabel={label}
            style={[styles.roll, { borderColor: palette.line, color: palette.text }]}
            keyboardType="number-pad"
            cursorColor={palette.primary}
            selectionHandleColor={palette.primary}
            value={state.choices.hpRoll?.toString() ?? ''}
            onChangeText={store.setHpRoll}
          />
        </>
      )}
      <Text style={{ color: palette.muted }}>{view.hpHint}</Text>
    </View>
  );
}

function Subclass({ store, state, view }: EditingProps) {
  const { palette, t } = useAppearance();
  const [query, setQuery] = useState('');
  const plan = view.plan.subclass;
  if (plan === null) {
    return null;
  }
  const picked = state.choices.subclassRef;
  const shown = plan.choices.filter((choice) => matchesName(choice.name, query));
  return (
    <View accessibilityRole="radiogroup">
      <Text style={{ color: palette.muted }}>
        {t('levelUp.subclassOpens', { class: view.plan.className, level: plan.unlockLevel })}
      </Text>
      <SearchField value={query} change={setQuery} />
      {!plan.required && matchesName(t('levelUp.noSubclass'), query) && (
        <OptionRow
          label={t('levelUp.noSubclass')}
          selected={picked === null}
          onPress={() => store.chooseSubclass('')}
        />
      )}
      {shown.map((choice) => (
        <OptionRow
          key={choice.ref}
          label={choice.name}
          selected={picked === choice.ref}
          onPress={() => store.chooseSubclass(choice.ref)}
        />
      ))}
    </View>
  );
}

function Features({ view }: { view: LevelUpView }) {
  const { palette, t } = useAppearance();
  return (
    <View style={styles.body}>
      {view.featureNames.map((name, index) => (
        <Text key={index} style={[styles.feature, { color: palette.text }]}>
          {name}
        </Text>
      ))}
      <Text style={{ color: palette.muted }}>{t('levelUp.featureSync')}</Text>
    </View>
  );
}

function Grants({ store, state, view }: EditingProps) {
  const { palette } = useAppearance();
  if (view.grantClass === null) {
    return null;
  }
  return (
    <View style={styles.body}>
      <GrantsPicker
        classChoice={view.grantClass}
        subclass={view.chosenSubclass}
        level={view.plan.toLevel}
        options={view.grantOptions}
        picks={state.choices.grants.grantPicks}
        asiBonuses={state.choices.grants.asiBonuses}
        change={store.setGrants}
      />
      {view.openSlotsText !== null && (
        <Text accessibilityRole="alert" style={{ color: palette.error }}>
          {view.openSlotsText}
        </Text>
      )}
    </View>
  );
}

function Choices({ store, view }: EditingProps) {
  const { palette, t } = useAppearance();
  return (
    <View style={styles.body}>
      <Text style={{ color: palette.muted }}>{t('levelUp.choicesHint')}</Text>
      {view.choiceSections.map((inputs, index) => (
        <FeatureChoices key={index} inputs={inputs} change={store.setFeatureChoices} />
      ))}
      {view.openPicksText !== null && (
        <Text accessibilityRole="alert" style={{ color: palette.error }}>
          {view.openPicksText}
        </Text>
      )}
    </View>
  );
}

function Spells({ store, view }: EditingProps) {
  const { palette, t } = useAppearance();
  return (
    <View style={styles.body}>
      <SpellPicker
        classChoice={view.plan.classChoice}
        level={view.plan.toLevel}
        options={view.plan.options}
        spells={view.spells.spells}
        cantrips={view.spells.cantrips}
        subclass={view.chosenSubclass ?? undefined}
        bookSpells={view.bookSpells}
        kept={view.keptSpells}
        change={store.setSpells}
      />
      {view.spellsHint !== null && <Text style={{ color: palette.muted }}>{view.spellsHint}</Text>}
      {view.spellExtra && (
        <Text accessibilityRole="alert" style={{ color: palette.error }}>
          {t('levelUp.spellExtra')}
        </Text>
      )}
    </View>
  );
}

/** One line per change; a press goes back to where it was answered. */
function Review({ store, view }: { store: LevelUpStore; view: LevelUpView }) {
  const { palette, t } = useAppearance();
  return (
    <>
      <Text accessibilityRole="header" style={[styles.heading, { color: palette.text }]}>
        {t('levelUp.review')}
      </Text>
      {view.reviewRows.map((row, index) => (
        <Pressable
          key={index}
          accessibilityRole="button"
          style={[styles.row, { borderColor: palette.line }]}
          onPress={() => store.open(row.step)}
        >
          <Text style={[styles.rowLabel, { color: palette.muted }]}>{row.label}</Text>
          <Text style={[styles.rowValue, { color: palette.text }]}>{row.value}</Text>
        </Pressable>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  page: { gap: 12, padding: 16 },
  title: { fontSize: 24 },
  heading: { fontSize: 18, fontWeight: '500' },
  notice: { padding: 12, borderRadius: 8 },
  body: { gap: 8 },
  roll: { minHeight: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 16 },
  feature: { fontSize: 15 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  rowLabel: { flex: 1 },
  rowValue: { flex: 1, textAlign: 'right', fontSize: 16, fontWeight: '500' },
});
