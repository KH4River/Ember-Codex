import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  ASI_CHOICE,
  asiAbilityLabel,
  grantRows,
  pickAsiAbility,
  pickAsiChoice,
  pickAsiMode,
  pickFeat,
  pickWeapon,
  takenByOtherBonus,
  type GrantInfo,
  type GrantInputs,
  type GrantRow,
} from '../../../shared/characters/creationGrants';
import type { GrantSelection } from '../../../shared/characters/grants';
import { abilityShortLabel } from '../../../shared/i18n/vocabulary';
import { ABILITY_CODES } from '../../../shared/models/Character';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { PickField } from '../ui/Pick';
import { BottomSheet } from '../ui/Sheet';

/** The picks one class level opens: a fighting style, weapon masteries, an
 *  ability score increase or feat, and an epic boon. */
export function GrantsPicker({
  change,
  ...inputs
}: GrantInputs & { change: (selection: GrantSelection) => void }) {
  const { palette, t, translate } = useAppearance();
  const [info, setInfo] = useState<GrantInfo | null>(null);
  const rows = grantRows(inputs, translate);
  return (
    <View style={styles.list}>
      {rows.length === 0 && (
        <Text style={{ color: palette.muted }}>
          {t('creation.grants.none', { level: inputs.level })}
        </Text>
      )}
      {rows.map((row) => (
        <View key={row.key} style={[styles.grant, { borderColor: palette.line }]}>
          <View style={styles.head}>
            <View style={styles.words}>
              <Text style={[styles.kind, { color: palette.text }]}>{row.kindLabel}</Text>
              <Text style={[styles.meta, { color: palette.muted }]}>
                {t('creation.grants.meta', { level: row.slot.level, pick: row.slot.pickNo })}
              </Text>
            </View>
            {row.info !== null && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('creation.grants.explain', { name: row.info.name })}
                style={styles.explain}
                onPress={() => setInfo(row.info)}
              >
                <Text style={[styles.mark, { color: palette.primary }]}>?</Text>
              </Pressable>
            )}
          </View>
          <Choice row={row} inputs={inputs} change={change} />
        </View>
      ))}
      <BottomSheet visible={info !== null} onClose={() => setInfo(null)}>
        <Text style={[styles.kind, { color: palette.text }]}>{info?.name}</Text>
        <Text style={{ color: palette.text }}>{info?.text}</Text>
        <Button text={t('creation.grants.close')} onPress={() => setInfo(null)} />
      </BottomSheet>
    </View>
  );
}

interface ChoiceProps {
  row: GrantRow;
  inputs: GrantInputs;
  change: (selection: GrantSelection) => void;
}

function Choice(props: ChoiceProps) {
  if (props.row.slot.kind === 'weapon_mastery') {
    return <Weapon {...props} />;
  }
  if (props.row.slot.kind === 'asi_or_feat') {
    return <Increase {...props} />;
  }
  return <Feat {...props} />;
}

function Weapon({ row, inputs, change }: ChoiceProps) {
  const { palette, t } = useAppearance();
  if (inputs.options.weapons.length === 0) {
    return <Text style={{ color: palette.muted }}>{t('creation.grants.noWeapons')}</Text>;
  }
  return (
    <PickField
      label={t('creation.grants.weapon')}
      value={row.pick?.item ?? ''}
      disabled={row.locked}
      options={[
        { value: '', label: t('creation.grants.chooseWeapon') },
        ...inputs.options.weapons.map((weapon) => ({ value: weapon.ref, label: weapon.name })),
      ]}
      choose={(ref) => change(pickWeapon(inputs, row.slot, ref))}
    />
  );
}

function Feat({ row, inputs, change }: ChoiceProps) {
  const { palette, t } = useAppearance();
  if (row.feats.length === 0) {
    return (
      <Text style={{ color: palette.muted }}>
        {t('creation.grants.noFeats', { kind: row.kindLabel })}
      </Text>
    );
  }
  return (
    <PickField
      label={t('creation.grants.feat')}
      value={row.pick?.feat ?? ''}
      options={[
        { value: '', label: t('creation.grants.chooseFeat') },
        ...row.feats.map((feat) => ({ value: feat.ref, label: feat.name })),
      ]}
      choose={(ref) => change(pickFeat(inputs, row.slot, ref))}
    />
  );
}

function Increase({ row, inputs, change }: ChoiceProps) {
  const { t } = useAppearance();
  return (
    <>
      <PickField
        label={t('creation.grants.choice')}
        value={row.asiChoice}
        options={[
          { value: '', label: t('creation.grants.chooseAsi') },
          { value: ASI_CHOICE, label: t('creation.grants.asi') },
          ...row.feats.map((feat) => ({ value: feat.ref, label: feat.name })),
        ]}
        choose={(choice) => change(pickAsiChoice(inputs, row.slot, choice))}
      />
      {row.isAsi && <Bonuses row={row} inputs={inputs} change={change} />}
    </>
  );
}

/** +2 to one score or +1 to two, then which. */
function Bonuses({ row, inputs, change }: ChoiceProps) {
  const { palette, t, translate } = useAppearance();
  if (row.bonuses.length === 0) {
    return (
      <View style={styles.modes}>
        <Button
          tone="outlined"
          text={t('creation.grants.plusTwo')}
          onPress={() => change(pickAsiMode(inputs, row.slot, 'plus-two'))}
        />
        <Button
          tone="outlined"
          text={t('creation.grants.twoOnes')}
          onPress={() => change(pickAsiMode(inputs, row.slot, 'two-ones'))}
        />
      </View>
    );
  }

  function label(index: number): string {
    if (row.isPlusTwo) {
      return t('creation.grants.ability');
    }
    return asiAbilityLabel(index, translate);
  }

  function choose(index: number, value: string) {
    const selection = pickAsiAbility(inputs, row.slot, index, value);
    if (selection !== null) {
      change(selection);
    }
  }

  return (
    <>
      {row.bonuses.map((bonus, index) => (
        <View key={bonus.ability} style={styles.bonus}>
          <View style={styles.words}>
            <PickField
              label={label(index)}
              value={bonus.ability}
              options={ABILITY_CODES.map((code) => ({
                value: code,
                label: abilityShortLabel(code, code, translate),
                disabled: takenByOtherBonus(row, index, code),
              }))}
              choose={(value) => choose(index, value)}
            />
          </View>
          <Text style={[styles.points, { color: palette.text }]}>+{bonus.bonus}</Text>
        </View>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  list: { gap: 12 },
  grant: { gap: 8, paddingTop: 8, borderTopWidth: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  words: { flex: 1 },
  kind: { fontSize: 16, fontWeight: '500' },
  meta: { fontSize: 13 },
  explain: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  mark: { fontSize: 20, fontWeight: '500' },
  modes: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  bonus: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  points: { fontSize: 16, fontWeight: '500', fontVariant: ['tabular-nums'] },
});
