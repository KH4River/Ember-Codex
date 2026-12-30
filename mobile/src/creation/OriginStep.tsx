import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  applyBonus,
  bonusView,
  chooseDistribution,
  chosenOriginFeat,
  givePlusTwo,
  originFeatRows,
  toggleBonus,
  type BonusMemory,
  type BonusResult,
  type BonusRow,
  type BonusState,
} from '../../../shared/characters/creationBackground';
import {
  setBackground,
  setBackgroundAsi,
  setFeatureChoices,
  setOriginFeats,
  setSpecies,
} from '../../../shared/characters/creationChanges';
import {
  backgroundFeatureChoices,
  offeredOriginFeats,
  speciesFeatureChoices,
} from '../../../shared/characters/creationPools';
import { backgroundDetail } from '../../../shared/characters/creationSources';
import { chooseSpecies, sizeName, speciesView } from '../../../shared/characters/creationSpecies';
import { plainProse } from '../../../shared/characters/prose';
import { languageLabel, skillLabel, toolLabel } from '../../../shared/i18n/vocabulary';
import type { FeatureDetail } from '../../../shared/models/Character';
import { useOneOpen } from '../sheet/useOneOpen';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { Dropdown } from '../ui/Dropdown';
import { Icon } from '../ui/Icon';
import { OptionRow, PickField } from '../ui/Pick';
import { FeatureChoices } from './FeatureChoices';
import { Heading, Hint, TwoWay } from './parts';
import { Proficiencies } from './Proficiencies';
import type { StepProps } from './useCreation';

/** Species and background, one open at a time. */
export function OriginStep(props: StepProps) {
  const { t } = useAppearance();
  const group = useOneOpen('species');
  const [memory, setMemory] = useState<BonusMemory>({ chosen: null, warning: null });
  const { character, origins } = props.state;
  const species = origins.species.find((entry) => entry.ref === character.species);
  const background = origins.backgrounds.find((entry) => entry.ref === character.background);
  return (
    <>
      <Dropdown
        title={t('creation.species.title')}
        note={species?.name ?? t('mobile.choose')}
        {...group('species')}
      >
        <Species {...props} />
      </Dropdown>
      <Dropdown
        title={t('creation.background.title')}
        note={background?.name ?? t('mobile.choose')}
        {...group('background')}
      >
        <Background {...props} memory={memory} setMemory={setMemory} />
      </Dropdown>
    </>
  );
}

function Species({ store, state }: StepProps) {
  const { t } = useAppearance();
  const { character, origins, speciesDetail } = state;
  if (origins.species.length === 0) {
    return <Hint text={t('creation.species.none')} />;
  }
  const variants = origins.species.find((entry) => entry.ref === character.species)?.variants ?? [];

  function choose(ref: string) {
    const selection = chooseSpecies(ref);
    store.edit(setSpecies(selection.species, selection.variant));
  }

  function chooseVariant(ref: string) {
    store.edit(setSpecies(character.species, ref || null));
  }

  return (
    <View style={styles.body}>
      <PickField
        label={t('creation.species.label')}
        value={character.species}
        searchable
        options={origins.species.map((entry) => ({ value: entry.ref, label: entry.name }))}
        choose={choose}
      />
      {variants.length > 0 && (
        <PickField
          label={t('creation.species.variant')}
          value={character.variant ?? ''}
          options={[
            { value: '', label: t('creation.species.noVariant') },
            ...variants.map((entry) => ({ value: entry.ref, label: entry.name })),
          ]}
          choose={chooseVariant}
        />
      )}
      {speciesDetail === null && character.species === '' && (
        <Hint text={t('creation.species.choose')} />
      )}
      {speciesDetail === null && character.species !== '' && (
        <Hint text={t('creation.species.missing')} />
      )}
      {speciesDetail !== null && <Traits state={state} />}
      <FeatureChoices
        inputs={speciesFeatureChoices(state, character)}
        change={(choices) => store.edit(setFeatureChoices(choices))}
      />
    </View>
  );
}

function Traits({ state }: Pick<StepProps, 'state'>) {
  const { t, translate } = useAppearance();
  const { character, origins, speciesDetail } = state;
  if (speciesDetail === null) return null;
  const view = speciesView(
    origins.species,
    character.species,
    character.variant,
    speciesDetail,
    translate
  );
  const size = `${t('creation.species.size')}: ${sizeName(speciesDetail.size, translate)}`;
  const speed = t('creation.species.speedValue', { speed: speciesDetail.speed });
  return (
    <>
      <Hint text={`${size} · ${t('creation.species.speed')}: ${speed}`} />
      <Features title={t('creation.species.traits')} features={speciesDetail.features} />
      {view.variant !== null && (
        <Features
          title={t('creation.species.variantTraits', { name: view.variant.name })}
          features={view.variant.features}
        />
      )}
      <Lines
        title={t('creation.species.languages')}
        lines={view.languages.map((language) => language.name)}
      />
      <Lines
        title={t('creation.species.grantedSpells')}
        lines={view.grantedSpells.map((grant) => `${grant.name} (${grant.label})`)}
      />
    </>
  );
}

interface BackgroundProps extends StepProps {
  memory: BonusMemory;
  setMemory: (memory: BonusMemory) => void;
}

function Background(props: BackgroundProps) {
  const { t, translate } = useAppearance();
  const { store, state } = props;
  const { character, origins } = state;
  if (origins.backgrounds.length === 0) {
    return <Hint text={t('creation.background.none')} />;
  }
  const detail = backgroundDetail(state, character);
  return (
    <View style={styles.body}>
      <PickField
        label={t('creation.background.label')}
        value={character.background}
        options={origins.backgrounds.map((entry) => ({ value: entry.ref, label: entry.name }))}
        choose={(ref) => store.edit(setBackground(ref))}
      />
      <Bonuses {...props} />
      <OriginFeat store={store} state={state} />
      <Lines
        title={t('creation.background.skills')}
        lines={(detail?.skills ?? []).map((entry) => skillLabel(entry.ref, entry.name, translate))}
      />
      <Lines
        title={t('creation.background.tools')}
        lines={(detail?.tools ?? []).map((entry) => toolLabel(entry.ref, entry.name, translate))}
      />
      <Proficiencies store={store} state={state} step="origin" />
      <Features title={t('creation.background.featuresTitle')} features={detail?.features ?? []} />
      <FeatureChoices
        inputs={backgroundFeatureChoices(state, character)}
        change={(choices) => store.edit(setFeatureChoices(choices))}
      />
      <Lines
        title={t('creation.background.languagesTitle')}
        lines={(detail?.languages ?? []).map((entry) =>
          languageLabel(entry.ref, entry.name, translate)
        )}
      />
    </View>
  );
}

/** +2/+1 or +1/+1/+1 among the background's abilities. */
function Bonuses({ store, state, memory, setMemory }: BackgroundProps) {
  const { palette, t, translate } = useAppearance();
  const { character } = state;
  const bonusState: BonusState = {
    abilities: character.abilities,
    backgroundAbilities: backgroundDetail(state, character)?.abilities ?? [],
    asi: character.backgroundAsi,
    chosen: memory.chosen,
  };
  const view = bonusView(bonusState, translate);

  function apply(result: BonusResult) {
    const next = applyBonus(memory, result);
    setMemory(next.memory);
    if (next.asi !== null) store.edit(setBackgroundAsi(next.asi));
  }

  if (bonusState.backgroundAbilities.length === 0) {
    return <Hint text={t('creation.background.chooseFirst')} />;
  }
  return (
    <View style={styles.body}>
      <Heading text={t('creation.background.asiTitle')} />
      {memory.warning !== null && (
        <Text accessibilityRole="alert" style={{ color: palette.error }}>
          {memory.warning}
        </Text>
      )}
      {view.legacy && (
        <>
          <Hint text={t('creation.background.legacy')} />
          <Button
            tone="outlined"
            text={t('creation.background.keep')}
            onPress={() => apply(chooseDistribution(bonusState, '2/1', translate))}
          />
          <Button
            tone="outlined"
            text={t('creation.background.even')}
            onPress={() => apply(chooseDistribution(bonusState, '1/1/1', translate))}
          />
        </>
      )}
      <TwoWay
        options={[
          { value: '2/1', label: '+2 / +1', disabled: !view.canPlusTwo },
          { value: '1/1/1', label: '+1 / +1 / +1', disabled: !view.canEven },
        ]}
        value={view.distribution}
        choose={(next) => apply(chooseDistribution(bonusState, next, translate))}
      />
      {view.rows.map((row) => (
        <CheckRow
          key={row.ability}
          row={row}
          toggle={() => apply(toggleBonus(bonusState, row.ability, !row.checked, translate))}
        />
      ))}
      {view.plusTwo.length > 0 && (
        <View accessibilityRole="radiogroup">
          <Hint text={t('creation.background.whichPlusTwo')} />
          {view.plusTwo.map((row) => (
            <OptionRow
              key={row.ability}
              label={row.name}
              selected={row.checked}
              disabled={row.disabled}
              onPress={() => apply(givePlusTwo(bonusState, row.ability, translate))}
            />
          ))}
        </View>
      )}
    </View>
  );
}

function CheckRow({ row, toggle }: { row: BonusRow; toggle: () => void }) {
  const { palette } = useAppearance();
  let mark = 'check_box_outline_blank';
  let ink = palette.muted;
  if (row.checked) {
    mark = 'check_box';
    ink = palette.primary;
  }
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: row.checked, disabled: row.disabled }}
      disabled={row.disabled}
      style={[styles.check, row.disabled && styles.disabled]}
      onPress={toggle}
    >
      <Text style={[styles.checkLabel, { color: palette.text }]}>{row.name}</Text>
      <Icon name={mark} color={ink} />
    </Pressable>
  );
}

function OriginFeat({ store, state }: StepProps) {
  const { t } = useAppearance();
  const feats = offeredOriginFeats(state, state.character);
  const chosen = chosenOriginFeat(state.character.originFeats);
  const feat = feats.find((entry) => entry.ref === chosen);
  return (
    <>
      <PickField
        label={t('creation.background.originFeatLabel')}
        value={chosen ?? ''}
        options={[
          { value: '', label: t('creation.background.noFeat') },
          ...feats.map((entry) => ({ value: entry.ref, label: entry.name })),
        ]}
        choose={(ref) => store.edit(setOriginFeats(originFeatRows(ref || null)))}
      />
      {feat !== undefined && <Hint text={plainProse(feat.description ?? t('creation.grants.noDescription'))} />}
    </>
  );
}

function Features({ title, features }: { title: string; features: readonly FeatureDetail[] }) {
  const { palette } = useAppearance();
  if (features.length === 0) return null;
  return (
    <View style={styles.list}>
      <Heading text={title} />
      {features.map((feature) => (
        <View key={feature.ref}>
          <Text style={[styles.name, { color: palette.text }]}>{feature.name}</Text>
          <Hint text={feature.description ?? ''} />
        </View>
      ))}
    </View>
  );
}

function Lines({ title, lines }: { title: string; lines: string[] }) {
  if (lines.length === 0) return null;
  return (
    <View style={styles.list}>
      <Heading text={title} />
      <Hint text={lines.join(', ')} />
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: 12 },
  list: { gap: 4 },
  name: { fontSize: 15, fontWeight: '500' },
  check: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  checkLabel: { flex: 1, fontSize: 16 },
  disabled: { opacity: 0.4 },
});
