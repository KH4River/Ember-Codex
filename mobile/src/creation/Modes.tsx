import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { setName } from '../../../shared/characters/creationChanges';
import { premadeLine } from '../../../shared/characters/creationSteps';
import { draftName, type CreationMode } from '../../../shared/characters/creationSummary';
import type { QuickBuildChoice } from '../../../shared/characters/quickBuild';
import type { MessageKey } from '../../../shared/i18n/en';
import type { PremadeChoice } from '../../../shared/models/Character';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { PickField } from '../ui/Pick';
import { Card, Heading, Hint } from './parts';
import type { StepProps } from './useCreation';

interface Mode {
  mode: CreationMode;
  title: MessageKey;
  body: MessageKey;
  icon: string;
}

const MODES: readonly Mode[] = [
  {
    mode: 'step-by-step',
    title: 'creation.start.step.title',
    body: 'creation.start.step.body',
    icon: 'checklist',
  },
  {
    mode: 'quick-build',
    title: 'creation.start.quick.title',
    body: 'creation.start.quick.body',
    icon: 'bolt',
  },
  {
    mode: 'premade',
    title: 'creation.start.premade.title',
    body: 'creation.start.premade.body',
    icon: 'groups',
  },
];

/** The unfinished character, if any, above the three ways to start one. */
export function ModeChoice({ store, state }: StepProps) {
  const { palette, t } = useAppearance();
  return (
    <>
      <DraftCard store={store} state={state} />
      {MODES.map(({ mode, title, body, icon }) => (
        <Pressable
          key={mode}
          accessibilityRole="button"
          style={[styles.mode, { backgroundColor: palette.card, borderColor: palette.line }]}
          onPress={() => store.chooseMode(mode)}
        >
          <Icon name={icon} color={palette.primary} />
          <View style={styles.words}>
            <Text style={[styles.name, { color: palette.text }]}>{t(title)}</Text>
            <Hint text={t(body)} />
          </View>
        </Pressable>
      ))}
    </>
  );
}

function DraftCard({ store, state }: StepProps) {
  const { t, translate } = useAppearance();
  const draft = state.offeredDraft;
  if (draft === null) return null;
  return (
    <Card>
      <Heading text={t('creation.draft.title')} />
      <Hint text={t('mobile.draftSaved', { name: draftName(draft.character, translate) })} />
      <View style={styles.answers}>
        <Button text={t('creation.draft.discard')} onPress={store.discardDraft} />
        <Button tone="filled" text={t('creation.draft.resume')} onPress={store.resumeDraft} />
      </View>
    </Card>
  );
}

export function QuickBuild({
  store,
  state,
  choice,
  setChoice,
  canBuild,
  randomize,
}: StepProps & {
  choice: QuickBuildChoice;
  setChoice: (choice: QuickBuildChoice) => void;
  canBuild: boolean;
  randomize: () => void;
}) {
  const { palette, t } = useAppearance();
  return (
    <>
      <Heading text={t('creation.quick.title')} />
      <Hint text={t('creation.quick.body')} />
      <TextInput
        accessibilityLabel={t('creation.quick.name')}
        placeholder={t('creation.quick.name')}
        placeholderTextColor={palette.muted}
        cursorColor={palette.primary}
        selectionHandleColor={palette.primary}
        style={[styles.field, { borderColor: palette.line, color: palette.text }]}
        value={state.character.name}
        onChangeText={(name) => store.edit(setName(name))}
      />
      <PickField
        label={t('creation.quick.class')}
        value={choice.classRef}
        searchable
        options={[
          { value: '', label: t('mobile.choose') },
          ...state.classes.map((entry) => ({ value: entry.ref, label: entry.name })),
        ]}
        choose={(classRef) => setChoice({ ...choice, classRef })}
      />
      <PickField
        label={t('creation.quick.species')}
        value={choice.speciesRef}
        searchable
        options={[
          { value: '', label: t('mobile.choose') },
          ...state.origins.species.map((entry) => ({ value: entry.ref, label: entry.name })),
        ]}
        choose={(speciesRef) => setChoice({ ...choice, speciesRef })}
      />
      <PickField
        label={t('creation.background.label')}
        value={choice.backgroundRef ?? ''}
        options={[
          { value: '', label: t('mobile.chosenForYou') },
          ...state.origins.backgrounds.map((entry) => ({ value: entry.ref, label: entry.name })),
        ]}
        choose={(backgroundRef) => setChoice({ ...choice, backgroundRef: backgroundRef || null })}
      />
      <Button
        tone="outlined"
        text={t('creation.quick.randomize')}
        disabled={!canBuild || state.busy}
        onPress={randomize}
      />
    </>
  );
}

export function Premades({
  state,
  use,
}: Pick<StepProps, 'state'> & { use: (premade: PremadeChoice) => void }) {
  const { palette, t, translate } = useAppearance();
  return (
    <>
      <Heading text={t('creation.premade.title')} />
      <Hint text={t('creation.premade.body')} />
      {state.premades.length === 0 && (
        <View style={[styles.empty, { borderColor: palette.line }]}>
          <Hint text={t('creation.premade.none')} />
        </View>
      )}
      {state.premades.map((premade) => (
        <Card key={premade.ref}>
          <View style={styles.premade}>
            <View style={styles.words}>
              <Text style={[styles.name, { color: palette.text }]}>{premade.name}</Text>
              <Hint text={premadeLine(premade, translate)} />
            </View>
            <Button
              tone="tonal"
              text={t('mobile.use')}
              label={`${t('mobile.use')} ${premade.name}`}
              disabled={state.busy}
              onPress={() => use(premade)}
            />
          </View>
        </Card>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  mode: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 72,
    padding: 12,
    borderWidth: 1,
    borderRadius: 12,
  },
  words: { flex: 1 },
  name: { fontSize: 16, fontWeight: '500' },
  answers: { flexDirection: 'row', justifyContent: 'space-between' },
  field: { minHeight: 56, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 16 },
  premade: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  empty: { padding: 24, borderWidth: 1, borderStyle: 'dashed', borderRadius: 12 },
});
