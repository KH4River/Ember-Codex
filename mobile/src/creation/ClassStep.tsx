import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  addClass,
  chooseFirstClass,
  removeClass,
  setClass,
  setClassLevel,
  setFeatureChoices,
  setGrants,
  setSpells,
  setSubclass,
} from '../../../shared/characters/creationChanges';
import { classRowView, keptFeature } from '../../../shared/characters/creationClass';
import { openProficiencyCount } from '../../../shared/characters/creationDetails';
import { stepProficiencies } from '../../../shared/characters/stepProficiencies';
import { openPickCount } from '../../../shared/characters/creationFeatureChoices';
import { grantRows, openGrantCount } from '../../../shared/characters/creationGrants';
import { heroStartNotice } from '../../../shared/characters/creationHero';
import {
  availableClasses,
  bookSpellsFor,
  canAddClass,
  classFeatureChoices,
  featFeatureChoices,
  prerequisiteHint,
  showsSpells,
} from '../../../shared/characters/creationPools';
import {
  classChoiceFor,
  classTextFor,
  emptyClassOptions,
  spellOptionsFor,
  spellSubclassFor,
  subclassChoiceFor,
  totalLevel,
} from '../../../shared/characters/creationSources';
import { proseSections } from '../../../shared/characters/prose';
import type {
  CharacterClass,
  CharacterFeatureChoice,
  ClassChoice,
  FeatureDetail,
} from '../../../shared/models/Character';
import { useOneOpen } from '../sheet/useOneOpen';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { Dropdown } from '../ui/Dropdown';
import { OptionRow, PickField } from '../ui/Pick';
import { FeatureChoices } from './FeatureChoices';
import { GrantsPicker } from './GrantsPicker';
import { Card, Hint } from './parts';
import { Proficiencies } from './Proficiencies';
import { SpellPicker } from './SpellPicker';
import type { StepProps } from './useCreation';

type Group = ReturnType<typeof useOneOpen>;

/** One card per class, then what each one gives and asks to be chosen. */
export function ClassStep({ store, state }: StepProps) {
  const { t } = useAppearance();
  const group = useOneOpen(null);
  const { classes } = state.character;
  if (state.classes.length === 0) {
    return <Hint text={t('creation.class.none')} />;
  }
  if (classes.length === 0) {
    return (
      <Card>
        <PickField
          label={t('creation.firstClass')}
          value={t('mobile.choose')}
          searchable
          options={state.classes.map((entry) => ({ value: entry.ref, label: entry.name }))}
          choose={(ref) => store.edit(chooseFirstClass(ref))}
        />
      </Card>
    );
  }
  return (
    <>
      {classes.map((entry, index) => (
        <ClassCard key={entry.class} store={store} state={state} entry={entry} index={index} />
      ))}
      <AddClass store={store} state={state} />
      {classes.map((entry) => (
        <ClassGives key={entry.class} store={store} state={state} entry={entry} group={group} />
      ))}
      <FeatChoices store={store} state={state} group={group} />
      <Skills store={store} state={state} group={group} />
    </>
  );
}

function ClassCard({
  store,
  state,
  entry,
  index,
}: StepProps & { entry: CharacterClass; index: number }) {
  const { t, translate } = useAppearance();
  const { character } = state;
  const row = classRowView(state.classes, entry.class, entry.level);
  const hero = heroStartNotice(state.classes, entry.class, entry.subclass, totalLevel(character));
  const hint = prerequisiteHint(state, character, entry, translate);
  return (
    <Card>
      <PickField
        label={t('creation.class.label')}
        value={entry.class}
        searchable
        options={availableClasses(state, character, index).map((choice) => ({
          value: choice.ref,
          label: choice.name,
        }))}
        choose={(ref) => store.edit(setClass(index, ref))}
      />
      <Level
        level={entry.level}
        canRaise={entry.level < 20 && totalLevel(character) < 20}
        change={(level) => store.edit(setClassLevel(index, level))}
      />
      {row.subclasses.length > 0 && (
        <PickField
          label={t('creation.class.subclass')}
          value={entry.subclass ?? ''}
          searchable
          options={[
            { value: '', label: t('creation.class.noSubclass') },
            ...row.subclasses.map((subclass) => ({
              value: subclass.ref,
              name: subclass.name,
              label: t('creation.class.subclassOption', {
                name: subclass.name,
                level: subclass.unlockLevel,
              }),
            })),
          ]}
          choose={(ref) => store.edit(setSubclass(index, ref || null))}
        />
      )}
      {row.unlockLevel !== null && (
        <Hint text={t('creation.class.unlock', { level: row.unlockLevel })} />
      )}
      {hero !== null && (
        <Hint text={t('creation.class.heroStart', { name: hero.name, level: hero.level })} />
      )}
      {hint !== null && <Hint text={hint} />}
      {character.classes.length > 1 && (
        <Button text={t('creation.class.remove')} onPress={() => store.edit(removeClass(index))} />
      )}
    </Card>
  );
}

function Level({
  level,
  canRaise,
  change,
}: {
  level: number;
  canRaise: boolean;
  change: (level: number) => void;
}) {
  const { palette, t } = useAppearance();
  return (
    <View style={styles.stepper}>
      <Button
        tone="outlined"
        text="−"
        label={t('mobile.lowerLevel')}
        disabled={level <= 1}
        onPress={() => change(level - 1)}
      />
      <View style={styles.level}>
        <Hint text={t('creation.class.level')} />
        <Text style={[styles.number, { color: palette.text }]}>{level}</Text>
      </View>
      <Button
        tone="outlined"
        text="+"
        label={t('mobile.raiseLevel')}
        disabled={!canRaise}
        onPress={() => change(level + 1)}
      />
    </View>
  );
}

function AddClass({ store, state }: StepProps) {
  const { palette, t } = useAppearance();
  const can = canAddClass(state, state.character);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: !can }}
        disabled={!can}
        style={[styles.add, { borderColor: palette.line }, !can && styles.disabled]}
        onPress={() => store.edit(addClass())}
      >
        <Text style={{ color: palette.primary }}>{t('creation.addClass')}</Text>
      </Pressable>
      <Hint text={t('creation.totalLevel', { total: totalLevel(state.character) })} />
    </>
  );
}

function ClassGives({
  store,
  state,
  entry,
  group,
}: StepProps & { entry: CharacterClass; group: Group }) {
  const { t } = useAppearance();
  const choice = classChoiceFor(state, entry.class);
  if (choice === undefined) {
    return null;
  }
  const features = classTextFor(state, entry);
  let suffix = '';
  if (state.character.classes.length > 1) {
    suffix = ` · ${choice.name}`;
  }
  let spellsNote: string | undefined;
  if (!showsSpells(state, entry)) {
    spellsNote = t('mobile.notCaster');
  }
  return (
    <>
      <Dropdown
        title={`${t('creation.classFeatures.title')}${suffix}`}
        count={features.length}
        {...group(`features ${entry.class}`)}
      >
        <ClassFeatures features={features} />
      </Dropdown>
      <ClassChoices
        store={store}
        state={state}
        entry={entry}
        choice={choice}
        title={`${t('mobile.choices')}${suffix}`}
        group={group}
      />
      <Dropdown
        title={`${t('sheet.spells')}${suffix}`}
        note={spellsNote}
        {...group(`spells ${entry.class}`)}
      >
        <SpellPicker
          classChoice={choice}
          level={entry.level}
          options={spellOptionsFor(state, entry)}
          spells={state.character.spells}
          cantrips={state.character.cantrips}
          subclass={spellSubclassFor(state, state.character, entry)}
          bookSpells={bookSpellsFor(state, state.character, entry)}
          change={(selection) => store.edit(setSpells(selection))}
        />
      </Dropdown>
    </>
  );
}

function ClassFeatures({ features }: { features: FeatureDetail[] }) {
  const { palette, t } = useAppearance();
  const [picked, setPicked] = useState<string>();
  const shown = keptFeature(features, picked);
  const selected = features.find((feature) => feature.ref === shown);

  function levelOf(feature: FeatureDetail): string | undefined {
    if (feature.level === null) {
      return undefined;
    }
    return t('list.level', { level: feature.level });
  }

  if (features.length === 0) {
    return <Hint text={t('creation.classFeatures.none')} />;
  }
  return (
    <View style={styles.body}>
      <View accessibilityRole="radiogroup">
        {features.map((feature) => (
          <OptionRow
            key={feature.ref}
            label={feature.name}
            hint={levelOf(feature)}
            selected={feature.ref === shown}
            onPress={() => setPicked(feature.ref)}
          />
        ))}
      </View>
      {proseSections(selected?.description ?? null).map((section, index) => (
        <Text key={index} style={{ color: palette.text }}>
          {section.label !== null && <Text style={styles.label}>{section.label}. </Text>}
          {section.body}
        </Text>
      ))}
    </View>
  );
}

/** The class's grant slots and the choices its features declare. */
function ClassChoices({
  store,
  state,
  entry,
  choice,
  title,
  group,
}: StepProps & { entry: CharacterClass; choice: ClassChoice; title: string; group: Group }) {
  const { translate } = useAppearance();
  const grants = {
    classChoice: choice,
    subclass: subclassChoiceFor(state, entry),
    level: entry.level,
    options: state.classOptions[entry.class] ?? emptyClassOptions(),
    picks: state.character.grantPicks,
    asiBonuses: state.character.asiBonuses,
  };
  const inputs = classFeatureChoices(state, state.character, entry);
  const missing = openGrantCount(grantRows(grants, translate)) + openPickCount(inputs, translate);
  return (
    <ToMake title={title} missing={missing} {...group(`choices ${entry.class}`)}>
      <GrantsPicker {...grants} change={(selection) => store.edit(setGrants(selection))} />
      <FeatureChoices inputs={inputs} describe={false} change={choose(store)} />
    </ToMake>
  );
}

function FeatChoices({ store, state, group }: StepProps & { group: Group }) {
  const { t, translate } = useAppearance();
  const inputs = featFeatureChoices(state, state.character);
  if (inputs.features.length === 0) {
    return null;
  }
  return (
    <ToMake
      title={t('creation.featureChoices.title')}
      missing={openPickCount(inputs, translate)}
      {...group('feats')}
    >
      <FeatureChoices inputs={inputs} change={choose(store)} />
    </ToMake>
  );
}

function Skills({ store, state, group }: StepProps & { group: Group }) {
  const { t, translate } = useAppearance();
  const { skills, tools } = stepProficiencies(state, 'class', translate);
  return (
    <ToMake
      title={t('mobile.skillsProficiencies')}
      missing={openProficiencyCount([skills, tools])}
      {...group('skills')}
    >
      <Proficiencies store={store} state={state} step="class" />
    </ToMake>
  );
}

function choose(store: StepProps['store']) {
  return (choices: CharacterFeatureChoice[]) => store.edit(setFeatureChoices(choices));
}

/** A dropdown that says how many choices in it are still open. */
function ToMake({
  title,
  missing,
  open,
  toggle,
  children,
}: {
  title: string;
  missing: number;
  open: boolean;
  toggle: () => void;
  children: ReactNode;
}) {
  const { t } = useAppearance();
  let note: string | undefined;
  if (missing > 0) {
    note = t('mobile.toMake', { count: missing });
  }
  return (
    <Dropdown title={title} note={note} open={open} toggle={toggle}>
      {children}
    </Dropdown>
  );
}

const styles = StyleSheet.create({
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  level: { flex: 1, alignItems: 'center' },
  number: { fontSize: 18, fontVariant: ['tabular-nums'] },
  add: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 12,
  },
  disabled: { opacity: 0.4 },
  body: { gap: 8 },
  label: { fontWeight: '500' },
});
