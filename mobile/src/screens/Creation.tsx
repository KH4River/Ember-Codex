import { useEffect, useState, type ComponentType } from 'react';
import { BackHandler, ScrollView, StyleSheet, Text, View } from 'react-native';

import { missingRequirements, softFindings } from '../../../shared/characters/creationRequirements';
import {
  backStep,
  createLabel,
  creationScreen,
  nextPosition,
  openForm,
  startPosition,
  type CreationPosition,
  type CreationScreen,
  type CreationStepId,
} from '../../../shared/characters/creationSteps';
import { hasContent } from '../../../shared/characters/creationSummary';
import { canQuickBuild, type QuickBuildChoice } from '../../../shared/characters/quickBuild';
import { AbilitiesStep } from '../creation/AbilitiesStep';
import { ClassStep } from '../creation/ClassStep';
import { DetailsStep } from '../creation/DetailsStep';
import { GearStep } from '../creation/GearStep';
import { ModeChoice, Premades, QuickBuild } from '../creation/Modes';
import { OriginStep } from '../creation/OriginStep';
import { Hint } from '../creation/parts';
import { Review } from '../creation/Review';
import { RulesStep } from '../creation/RulesStep';
import { StepHeader } from '../creation/StepHeader';
import { useCreation, type StepProps } from '../creation/useCreation';
import type { Place } from '../navigation/stack';
import { useAppearance } from '../ui/appearance';
import { BottomStrip } from '../ui/BottomStrip';
import { Button } from '../ui/Button';
import { LoadingBar } from '../ui/LoadingBar';

type BodyProps = StepProps & { go: (position: CreationPosition) => void };

const STEP_BODIES: Record<CreationStepId, ComponentType<BodyProps>> = {
  rules: RulesStep,
  class: ClassStep,
  origin: OriginStep,
  abilities: AbilitiesStep,
  gear: GearStep,
  details: DetailsStep,
};

/** A new character, or the stored one with this uuid. */
export function Creation({
  uuid,
  place,
  go,
  leave,
  saved,
}: {
  uuid: string | null;
  place: Place;
  go: (place: Place) => void;
  leave: () => void;
  /** Takes the screen's place with the saved character's sheet. */
  saved: (uuid: string) => void;
}) {
  const { palette, t } = useAppearance();
  const { store, state } = useCreation(uuid);
  const screen = creationScreen(store.isNew, state);
  const form = openForm(state.mode, screen);
  // Null until a press moves: the start depends on what has loaded.
  const [moved, setMoved] = useState<CreationPosition | null>(null);
  const position = moved ?? startPosition(store.isNew, screen);
  const [choice, setChoice] = useState<QuickBuildChoice>({ classRef: '', speciesRef: '' });
  const inSteps = !screen.choosingMode && form === null;
  const canBuild = canQuickBuild(state.character.name, choice);
  const ready = !state.contentLoading;

  function back() {
    // Leaving mid-save would let the finished save replace the wrong screen.
    if (state.busy) return;
    const step = backStep(store.isNew, state.mode, screen, position);
    if (step === 'leave') {
      leave();
    } else if (step === 'closeForm') {
      store.toggleRebuild();
    } else if (step === 'chooseMode') {
      setMoved(null);
      store.changeMode();
    } else {
      setMoved(step.to);
    }
  }

  // The system back walks the steps once something has been pressed here.
  const walking = moved !== null || (store.isNew && !screen.choosingMode);
  useEffect(() => {
    if (!walking) {
      return;
    }
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => listener.remove();
  });

  /** A built character is shown from its review. */
  function build(run: () => void) {
    setMoved(null);
    run();
  }

  return (
    <>
      {ready && inSteps && <StepHeader sheet={state} position={position} go={setMoved} />}
      <ScrollView
        key={`${form}-${position}`}
        style={styles.screen}
        contentContainerStyle={styles.page}
        keyboardShouldPersistTaps="handled"
      >
        {(!ready || state.busy) && <LoadingBar />}
        {screen.choosingMode && (
          <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
            {t('creation.crumb.new')}
          </Text>
        )}
        <Messages state={state} />
        {ready && !hasContent(state) && <NoContent go={go} />}
        {screen.choosingMode && <ModeChoice store={store} state={state} />}
        {ready && form === 'quick-build' && (
          <QuickBuild
            store={store}
            state={state}
            choice={choice}
            setChoice={setChoice}
            canBuild={canBuild}
            randomize={() => build(() => store.randomize(choice))}
          />
        )}
        {ready && form === 'premade' && (
          <Premades state={state} use={(premade) => build(() => store.usePremade(premade))} />
        )}
        {ready && inSteps && (
          <Steps store={store} state={state} screen={screen} position={position} go={setMoved} />
        )}
      </ScrollView>
      <BottomStrip current={place} go={go}>
        <View style={styles.nav}>
          <Button
            large
            tone="outlined"
            text={t(screen.choosingMode ? 'sheet.cancel' : 'levelUp.back')}
            disabled={state.busy}
            onPress={back}
          />
        </View>
        {form === 'quick-build' && (
          <View style={styles.nav}>
            <Button
              large
              tone="filled"
              text={t('mobile.build')}
              disabled={!canBuild || state.busy}
              onPress={() => build(() => store.quickBuild(choice))}
            />
          </View>
        )}
        {inSteps && position !== 'review' && (
          <View style={styles.nav}>
            <Button
              large
              tone="filled"
              text={t(nextPosition(position) === 'review' ? 'creation.step.review' : 'mobile.next')}
              onPress={() => setMoved(nextPosition(position))}
            />
          </View>
        )}
        {inSteps && position === 'review' && (
          <View style={styles.nav}>
            <Save store={store} state={state} saved={saved} />
          </View>
        )}
      </BottomStrip>
    </>
  );
}

/** What stopped the last press, what it did and what it substituted. */
function Messages({ state }: Pick<StepProps, 'state'>) {
  const { palette } = useAppearance();
  return (
    <View accessibilityLiveRegion="polite">
      {state.problems.map((problem) => (
        <Text key={problem} style={{ color: palette.error }}>
          {problem}
        </Text>
      ))}
      {state.notice !== null && <Text style={{ color: palette.text }}>{state.notice}</Text>}
      {state.notes.map((note) => (
        <Hint key={note} text={note} />
      ))}
    </View>
  );
}

function NoContent({ go }: { go: (place: Place) => void }) {
  const { t } = useAppearance();
  return (
    <View>
      <Hint text={t('creation.noContent.body')} />
      <Button
        tone="outlined"
        text={t('creation.noContent.install')}
        onPress={() => go({ name: 'library' })}
      />
    </View>
  );
}

function Steps({
  store,
  state,
  screen,
  position,
  go,
}: StepProps & {
  screen: CreationScreen;
  position: CreationPosition;
  go: (position: CreationPosition | null) => void;
}) {
  const { t } = useAppearance();
  if (position !== 'review') {
    const Body = STEP_BODIES[position];
    return <Body store={store} state={state} go={go} />;
  }

  function buildAgain() {
    go(null);
    store.toggleRebuild();
  }

  function changeMode() {
    go(null);
    store.changeMode();
  }

  return (
    <>
      <Review state={state} edit={go} />
      {store.isNew && screen.hasResult && (
        <Button tone="outlined" text={t('creation.buildAgain')} onPress={buildAgain} />
      )}
      {store.isNew && <Button text={t('creation.changeMode')} onPress={changeMode} />}
    </>
  );
}

function Save({ store, state, saved }: StepProps & { saved: (uuid: string) => void }) {
  const { translate } = useAppearance();
  const ready = hasContent(state) && missingRequirements(state, translate).length === 0;

  async function save() {
    const written = await store.save();
    if (written !== null) {
      saved(written);
    }
  }

  return (
    <Button
      large
      tone="filled"
      text={createLabel(store.isNew, softFindings(state, translate), state.busy, translate)}
      disabled={!ready || state.busy}
      onPress={save}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  page: { gap: 12, padding: 16 },
  title: { fontSize: 24 },
  nav: { flex: 1, paddingLeft: 12, paddingVertical: 8 },
});
