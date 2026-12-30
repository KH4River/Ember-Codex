import { StyleSheet, Text, View } from 'react-native';

import { recentLog } from '../../../shared/characters/rollLog';
import { clearLog, logDetail, logLabel, logTime } from '../../../shared/characters/sheetLog';
import { experienceNotice, experienceText, identityRows } from '../../../shared/characters/sheetProfile';
import type { SheetStore } from '../../../shared/characters/sheetStore';
import { join } from '../../../shared/characters/sheetText';
import type { SheetData } from '../../../shared/models/Sheet';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { Dropdown } from '../ui/Dropdown';
import { PortraitField } from '../ui/PortraitField';
import { Line } from './parts';
import { useOneOpen } from './useOneOpen';

interface Props {
  sheet: SheetData;
  store: SheetStore;
  openExperience: () => void;
}

/** Who the character is and the rolls so far. */
export function CharacterView({ sheet, store, openExperience }: Props) {
  const { t, translate } = useAppearance();
  let press: (() => void) | undefined = openExperience;
  // Milestone levelling has no total to change.
  if (sheet.character.experiencePoints === null) press = undefined;
  const group = useOneOpen('identity');
  const identity = identityRows(sheet, translate);
  return (
    <View style={styles.list}>
      <Dropdown title={t('portrait.title')} count={0} {...group('portrait')}>
        <PortraitField
          src={sheet.character.image.src}
          save={(src) => void store.setPortrait({ src, altText: sheet.character.image.altText })}
        />
      </Dropdown>
      {identity.length > 0 && (
        <Dropdown title={t('sheet.identity')} count={0} {...group('identity')}>
          {identity.map((row) => (
            <Line key={row.label} name={row.label} detail={row.value} />
          ))}
        </Dropdown>
      )}
      <Dropdown title={t('sheet.rollLog')} count={0} {...group('log')}>
        <Log sheet={sheet} store={store} />
      </Dropdown>
      <Line
        name={t('sheet.experience')}
        value={experienceText(sheet, translate)}
        detail={experienceNotice(sheet, translate) ?? undefined}
        press={press}
      />
    </View>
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

const styles = StyleSheet.create({
  list: { padding: 16, gap: 8 },
});
