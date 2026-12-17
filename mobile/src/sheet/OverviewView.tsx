import { StyleSheet, Text, View } from 'react-native';

import { deriveSheet } from '../../../shared/characters/derive';
import { recentLog } from '../../../shared/characters/rollLog';
import type { RollFlow } from '../../../shared/characters/rollFlow';
import { clearLog, logDetail, logLabel, logTime } from '../../../shared/characters/sheetLog';
import {
  rollPreferenceRows,
  setRollPreference,
  type PreferenceChoice,
} from '../../../shared/characters/sheetPreferences';
import type { SheetStore } from '../../../shared/characters/sheetStore';
import { extraSpeedText, join, senseText } from '../../../shared/characters/sheetText';
import { abilityGroups, passiveRows } from '../../../shared/characters/sheetViews';
import type { RollPreferences } from '../../../shared/models/Advantage';
import type { SheetData } from '../../../shared/models/Sheet';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { Dropdown } from '../ui/Dropdown';
import { Line } from './parts';
import { useOneOpen } from './useOneOpen';

interface Props {
  sheet: SheetData;
  store: SheetStore;
  flow: RollFlow;
  defaults: RollPreferences;
}

function signed(value: number): string {
  if (value < 0) return String(value);
  return `+${value}`;
}

/** Abilities with their saves and skills, what the character notices, the rolls
 *  so far and its advantage habits. */
export function OverviewView({ sheet, store, flow, defaults }: Props) {
  const { t } = useAppearance();
  const group = useOneOpen('abilities');
  return (
    <View style={styles.list}>
      <Dropdown title={t('sheet.abilities')} count={0} {...group('abilities')}>
        <Abilities sheet={sheet} flow={flow} />
      </Dropdown>
      <Dropdown title={t('sheet.passives')} count={0} {...group('passives')}>
        <Passives sheet={sheet} />
      </Dropdown>
      <Dropdown title={t('sheet.rollLog')} count={0} {...group('log')}>
        <Log sheet={sheet} store={store} />
      </Dropdown>
      <Dropdown title={t('mobile.advantage')} count={0} {...group('advantage')}>
        <Habits sheet={sheet} store={store} defaults={defaults} />
      </Dropdown>
    </View>
  );
}

function Abilities({ sheet, flow }: { sheet: SheetData; flow: RollFlow }) {
  const { palette, t, translate } = useAppearance();
  const derived = deriveSheet(sheet);
  const abilities = abilityGroups(sheet, derived, translate).map((ability) => (
    <View key={ability.ability} style={styles.ability}>
      <Text style={[styles.heading, { color: palette.primary }]}>
        {ability.name} {ability.score}
      </Text>
      <Line
        name={t('mobile.check')}
        value={signed(ability.modifier)}
        label={t('mobile.rollCheck', { name: ability.name })}
        press={() => flow.abilityCheck(ability.ability)}
      />
      <Line
        name={t('sheet.save')}
        detail={ability.proficient ? t('sheet.proficientHint') : undefined}
        value={signed(ability.save)}
        label={t('mobile.rollSave', { name: ability.name })}
        press={() => flow.savingThrow(ability.ability)}
      />
      {ability.skills.map((skill) => (
        <Line
          key={skill.ref}
          name={skill.label}
          detail={skill.proficient || skill.expertise ? skill.proficiencyHint : undefined}
          value={signed(skill.modifier)}
          press={() => flow.skillCheck(skill)}
        />
      ))}
    </View>
  ));
  return (
    <>
      <Line name={t('sheet.proficiency')} value={signed(derived.proficiencyBonus)} />
      {abilities}
    </>
  );
}

function Passives({ sheet }: { sheet: SheetData }) {
  const { t, translate } = useAppearance();
  const derived = deriveSheet(sheet);
  const speeds = extraSpeedText(derived, translate);
  const senses = senseText(derived, translate);
  return (
    <>
      {passiveRows(derived, translate).map((row) => (
        <Line key={row.ref} name={row.name} value={String(row.value)} accent={row.spotlight} />
      ))}
      {speeds !== '' && <Line name={t('sheet.speeds')} detail={speeds} />}
      {senses !== '' && <Line name={t('sheet.senses')} detail={senses} />}
    </>
  );
}

function Log({ sheet, store }: { sheet: SheetData; store: SheetStore }) {
  const { palette, t, stored } = useAppearance();
  const entries = recentLog(sheet.rollLog, Date.now());
  if (entries.length === 0) {
    return <Text style={{ color: palette.muted }}>{t('mobile.noLog')}</Text>;
  }
  return (
    <>
      {entries.map((entry, index) => (
        <Line
          key={index}
          name={logLabel(entry, stored)}
          detail={join(logTime(entry), logDetail(entry, stored))}
          value={entry.total === null ? undefined : String(entry.total)}
        />
      ))}
      <Button text={t('sheet.clearLog')} onPress={() => store.update(clearLog)} />
    </>
  );
}

function Habits({
  sheet,
  store,
  defaults,
}: {
  sheet: SheetData;
  store: SheetStore;
  defaults: RollPreferences;
}) {
  const { translate } = useAppearance();

  function next(value: PreferenceChoice, options: { value: PreferenceChoice }[]) {
    const at = options.findIndex((option) => option.value === value);
    return options[(at + 1) % options.length].value;
  }

  return rollPreferenceRows(sheet, defaults, translate).map((row) => (
    <Line
      key={row.kind}
      name={row.label}
      detail={row.options.find((option) => option.value === row.value)?.label}
      press={() =>
        store.update((past) => setRollPreference(past, row.kind, next(row.value, row.options)))
      }
    />
  ));
}

const styles = StyleSheet.create({
  list: { padding: 16, gap: 8 },
  ability: { paddingTop: 8 },
  heading: { fontSize: 15, fontWeight: '500' },
});
