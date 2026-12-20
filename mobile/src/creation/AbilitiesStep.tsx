import { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { POINT_BUY_BUDGET } from '../../../shared/characters/abilityScores';
import {
  ABILITY_METHODS,
  abilityCards,
  manualScore,
  pointBuyStep,
  pointBuyTally,
  rolledScores,
  standardOptions,
  standardScore,
  type AbilityCard,
} from '../../../shared/characters/creationAbilities';
import { setAbilities } from '../../../shared/characters/creationChanges';
import type { MessageKey } from '../../../shared/i18n/en';
import type {
  AbilityMethod,
  CharacterAbility,
  CharacterBackgroundAsi,
} from '../../../shared/models/Character';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { PickField } from '../ui/Pick';
import { Hint } from './parts';
import type { StepProps } from './useCreation';

const METHOD_HINTS: Record<AbilityMethod, MessageKey> = {
  standard: 'creation.abilities.hint.standard',
  'point-buy': 'creation.abilities.hint.pointBuy',
  manual: 'creation.abilities.hint.manual',
};

export function AbilitiesStep({ store, state }: StepProps) {
  const { t, translate } = useAppearance();
  const { abilities, backgroundAsi, asiBonuses } = state.character;
  const method = state.rules.abilityMethod;
  // The catalogue names all six codes, so no stored names are needed.
  const cards = abilityCards({ abilities, backgroundAsi, asiBonuses }, {}, translate);
  const tally = pointBuyTally(abilities);

  function change(next: CharacterAbility[] | null) {
    if (next !== null) store.edit(setAbilities(next));
  }

  return (
    <>
      <PickField
        label={t('creation.abilities.method')}
        value={method}
        options={ABILITY_METHODS.map((option) => ({
          value: option.value,
          label: t(option.labelKey),
          hint: t(METHOD_HINTS[option.value]),
        }))}
        choose={(value) => store.setAbilityMethod(value as AbilityMethod)}
      />
      {method === 'point-buy' && (
        <Hint text={t('creation.abilities.points', { ...tally, budget: POINT_BUY_BUDGET })} />
      )}
      {method === 'manual' && (
        <Button
          tone="outlined"
          text={t('creation.abilities.roll')}
          onPress={() => change(rolledScores(abilities))}
        />
      )}
      <View style={styles.grid}>
        {cards.map((card) => (
          <Tile
            key={card.ability}
            card={card}
            method={method}
            abilities={abilities}
            backgroundAsi={backgroundAsi}
            change={change}
          />
        ))}
      </View>
    </>
  );
}

interface TileProps {
  card: AbilityCard;
  method: AbilityMethod;
  abilities: CharacterAbility[];
  backgroundAsi: CharacterBackgroundAsi[];
  change: (next: CharacterAbility[] | null) => void;
}

/** The modifier large, the final score under it, then how the base is set. */
function Tile(props: TileProps) {
  const { palette, t } = useAppearance();
  const { card, method } = props;
  return (
    <View style={[styles.tile, { backgroundColor: palette.card, borderColor: palette.line }]}>
      <View style={styles.head}>
        <Text style={[styles.code, { color: palette.muted }]}>{card.shortName}</Text>
        {card.proficient && (
          <View accessible accessibilityLabel={t('creation.abilities.saveProficiency')}>
            <Icon name="shield" color={palette.primary} size={18} />
          </View>
        )}
      </View>
      <Text style={[styles.modifier, { color: palette.text }]}>{card.modifier}</Text>
      <Text style={[styles.final, { color: palette.text }]}>{card.finalScore}</Text>
      {card.backgroundBonus > 0 && (
        <Hint text={t('creation.abilities.backgroundBonus', { bonus: card.backgroundBonus })} />
      )}
      {card.asiBonus > 0 && (
        <Hint text={t('creation.abilities.asiBonus', { bonus: card.asiBonus })} />
      )}
      {method === 'standard' && <Standard {...props} />}
      {method === 'point-buy' && <PointBuy {...props} />}
      {method === 'manual' && <Manual {...props} />}
    </View>
  );
}

function Standard({ card, abilities, change }: TileProps) {
  const { t, translate } = useAppearance();
  return (
    <View style={styles.wide}>
      <PickField
        label={t('creation.abilities.scoreLabel', { ability: card.shortName })}
        value={`${card.base}`}
        options={standardOptions(abilities, card.ability, translate)}
        choose={(value) => change(standardScore(abilities, card.ability, value))}
      />
    </View>
  );
}

function PointBuy({ card, abilities, change }: TileProps) {
  const { palette, t } = useAppearance();
  return (
    <>
      <View style={styles.stepper}>
        <Button
          tone="outlined"
          text="−"
          label={t('creation.abilities.lower', { ability: card.name })}
          disabled={!card.canLower}
          onPress={() => change(pointBuyStep(abilities, card.ability, -1))}
        />
        <Text style={[styles.base, { color: palette.text }]}>{card.base}</Text>
        <Button
          tone="outlined"
          text="+"
          label={t('creation.abilities.raise', { ability: card.name })}
          disabled={!card.canRaise}
          onPress={() => change(pointBuyStep(abilities, card.ability, 1))}
        />
      </View>
      <Hint text={t('mobile.abilityCost', { cost: card.cost })} />
    </>
  );
}

/** The box may be empty while typing; the score changes once it reads as one. */
function Manual({ card, abilities, backgroundAsi, change }: TileProps) {
  const { palette, t } = useAppearance();
  const [text, setText] = useState(`${card.base}`);

  useEffect(() => {
    setText(`${card.base}`);
  }, [card.base]);

  function type(value: string) {
    setText(value);
    change(manualScore(abilities, backgroundAsi, card.ability, value));
  }

  return (
    <TextInput
      accessibilityLabel={t('creation.abilities.scoreLabel', { ability: card.name })}
      style={[styles.field, { borderColor: palette.line, color: palette.text }]}
      keyboardType="number-pad"
      maxLength={2}
      selectTextOnFocus
      cursorColor={palette.primary}
      selectionHandleColor={palette.primary}
      value={text}
      onChangeText={type}
      onBlur={() => setText(`${card.base}`)}
    />
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
  tile: {
    width: '48%',
    alignItems: 'center',
    gap: 4,
    padding: 8,
    borderWidth: 1,
    borderRadius: 12,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  code: { fontSize: 14, fontWeight: '500' },
  modifier: { fontSize: 32, fontVariant: ['tabular-nums'] },
  final: { fontSize: 16, fontVariant: ['tabular-nums'] },
  wide: { alignSelf: 'stretch' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  base: { minWidth: 24, textAlign: 'center', fontSize: 16, fontVariant: ['tabular-nums'] },
  field: {
    alignSelf: 'stretch',
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 8,
    textAlign: 'center',
    fontSize: 16,
  },
});
