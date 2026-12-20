import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { textInfo } from '../../../shared/characters/sheetInfo';
import { damageLabel, join } from '../../../shared/characters/sheetText';
import type { SheetData, SheetMetamagicContent } from '../../../shared/models/Sheet';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import type { RollFlow } from '../../../shared/characters/rollFlow';
import { Icon } from '../ui/Icon';
import {
  castLevelFor,
  metamagicOptions,
  metamagicPools,
  noSlots,
  type MetamagicOption,
  type SpellCast,
} from '../../../shared/characters/sheetSpells';
import { TextBody } from './TextSheet';

/** What a cast has to ask: the slot it spends, for some spells the damage type,
 *  and the Metamagic of a character that has it. */
export function CastSheet({
  sheet,
  cast,
  level,
  flow,
  close,
}: {
  sheet: SheetData;
  cast: SpellCast;
  level: number;
  flow: RollFlow;
  close: () => void;
}) {
  const { palette, t, translate } = useAppearance();
  const types = cast.spell.damageTypeChoices ?? [];
  const [slot, setSlot] = useState(() => castLevelFor(cast.castLevels, level));
  const [type, setType] = useState(() => flow.damageType(cast.action.ref));
  const [metamagic, setMetamagic] = useState<SheetMetamagicContent | null>(null);
  const options = metamagicOptions(sheet, cast.action);
  const empty = noSlots(cast);
  let pool = t('sheet.slotLevel');
  if (cast.action.slotPool === 'pact') {
    pool = t('sheet.pactSlot');
  }

  function confirm() {
    close();
    flow.cast({ cast, level: slot, damageType: type, metamagic });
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
      {options.length > 0 && (
        <Metamagic
          pools={join(...metamagicPools(sheet, cast.action))}
          options={options}
          chosen={metamagic}
          choose={setMetamagic}
        />
      )}
      <View style={styles.actions}>
        <Button text={t('sheet.cancel')} onPress={close} />
        <Button tone="filled" text={t('sheet.cast')} disabled={empty} onPress={confirm} />
      </View>
    </>
  );
}

/** One option or none; an option the points cannot pay is dimmed, and its text
 *  still opens. */
function Metamagic({
  pools,
  options,
  chosen,
  choose,
}: {
  pools: string;
  options: MetamagicOption[];
  chosen: SheetMetamagicContent | null;
  choose: (option: SheetMetamagicContent | null) => void;
}) {
  const { palette, t } = useAppearance();
  return (
    <View accessibilityRole="radiogroup" style={styles.metamagics}>
      {pools !== '' && <Text style={[styles.title, { color: palette.muted }]}>{pools}</Text>}
      <Choice name={t('mobile.noMetamagic')} chosen={chosen === null} press={() => choose(null)} />
      {options.map(({ option, affordable }) => (
        <Option
          key={option.ref}
          option={option}
          affordable={affordable}
          chosen={chosen?.ref === option.ref}
          press={() => choose(option)}
        />
      ))}
    </View>
  );
}

function Option({
  option,
  affordable,
  chosen,
  press,
}: {
  option: SheetMetamagicContent;
  affordable: boolean;
  chosen: boolean;
  press: () => void;
}) {
  const { palette, t } = useAppearance();
  const [explained, setExplained] = useState(false);
  return (
    <View>
      <View style={styles.option}>
        <Choice
          name={join(option.name, t('sheet.metamagic.cost', { cost: option.cost }))}
          detail={option.description}
          chosen={chosen}
          disabled={!affordable}
          press={press}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('mobile.about', { name: option.name })}
          accessibilityState={{ expanded: explained }}
          style={styles.info}
          onPress={() => setExplained(!explained)}
        >
          <Icon name="info" color={palette.muted} />
        </Pressable>
      </View>
      {explained && <TextBody info={textInfo(option.name, option.description)} />}
    </View>
  );
}

function Choice({
  name,
  detail,
  chosen,
  disabled = false,
  press,
}: {
  name: string;
  detail?: string | null;
  chosen: boolean;
  disabled?: boolean;
  press: () => void;
}) {
  const { palette } = useAppearance();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: chosen, disabled }}
      disabled={disabled}
      style={[
        styles.choice,
        { borderColor: palette.line },
        chosen && { borderColor: palette.primary },
        disabled && styles.disabled,
      ]}
      onPress={press}
    >
      <Text style={[styles.choiceName, { color: palette.text }]}>{name}</Text>
      {detail != null && detail !== '' && (
        <Text numberOfLines={1} style={[styles.title, { color: palette.muted }]}>
          {detail}
        </Text>
      )}
    </Pressable>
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
  name: { fontSize: 16, fontWeight: '500' },
  title: { fontSize: 12, fontWeight: '500', paddingBottom: 4 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  metamagics: { gap: 8 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  choice: {
    flexGrow: 1,
    flexShrink: 1,
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderWidth: 1,
    borderRadius: 12,
  },
  choiceName: { fontSize: 14, fontWeight: '500' },
  disabled: { opacity: 0.4 },
  info: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
});
