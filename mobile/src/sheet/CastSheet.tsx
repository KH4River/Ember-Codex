import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { spellStep } from '../../../shared/characters/sheetPlay';
import { damageLabel } from '../../../shared/characters/sheetText';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import type { RollFlow } from '../../../shared/characters/rollFlow';
import { castLevelFor, type SpellCast } from './spellList';

/** What a cast has to ask: the slot it spends and, for some spells, the damage
 *  type. */
export function CastSheet({
  cast,
  level,
  flow,
  close,
}: {
  cast: SpellCast;
  level: number;
  flow: RollFlow;
  close: () => void;
}) {
  const { palette, t, translate } = useAppearance();
  const types = cast.spell.damageTypeChoices ?? [];
  const [slot, setSlot] = useState(() => castLevelFor(cast.castLevels, level));
  const [type, setType] = useState(() => flow.damageType(cast.action.ref) ?? types[0] ?? null);
  const empty = cast.needsSlot && cast.castLevels.length === 0;
  let pool = t('sheet.slotLevel');
  if (cast.action.slotPool === 'pact') {
    pool = t('sheet.pactSlot');
  }

  function confirm() {
    const play = spellStep(cast.action, cast.spell.level, slot, type);
    close();
    if (type !== null) flow.chooseDamageType(cast.action.ref, type);
    if (play !== null) flow.start(play);
  }

  return (
    <>
      <Text accessibilityRole="header" style={[styles.name, { color: palette.text }]}>
        {cast.spell.name}
      </Text>
      {cast.needsSlot && !empty && (
        <Choices
          title={pool}
          options={cast.castLevels}
          chosen={slot}
          text={(each) => t('sheet.level', { level: each })}
          choose={setSlot}
        />
      )}
      {empty && <Text style={{ color: palette.muted }}>{t('mobile.noSlots')}</Text>}
      {type !== null && (
        <Choices
          title={t('sheet.metamagic.damageType')}
          options={types}
          chosen={type}
          text={(each) => damageLabel(each, translate)}
          choose={setType}
        />
      )}
      <View style={styles.actions}>
        <Button text={t('sheet.cancel')} onPress={close} />
        <Button tone="filled" text={t('sheet.cast')} disabled={empty} onPress={confirm} />
      </View>
    </>
  );
}

function Choices<T extends string | number>({
  title,
  options,
  chosen,
  text,
  choose,
}: {
  title: string;
  options: T[];
  chosen: T;
  text: (option: T) => string;
  choose: (option: T) => void;
}) {
  const { palette } = useAppearance();
  return (
    <View>
      <Text style={[styles.title, { color: palette.muted }]}>{title}</Text>
      <View accessibilityRole="radiogroup" style={styles.options}>
        {options.map((option) => {
          let tone: 'tonal' | 'outlined' = 'outlined';
          if (option === chosen) {
            tone = 'tonal';
          }
          return (
            <Button key={option} tone={tone} text={text(option)} onPress={() => choose(option)} />
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  name: { fontSize: 18, fontWeight: '500' },
  title: { fontSize: 12, fontWeight: '500', paddingBottom: 4 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actions: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
});
