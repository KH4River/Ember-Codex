import { StyleSheet, Text, View } from 'react-native';

import {
  chosenOptionNames,
  featureText,
  type SheetInfo,
} from '../../../shared/characters/sheetInfo';
import {
  experienceText,
  identityRows,
  trainingRows,
} from '../../../shared/characters/sheetProfile';
import type { SheetStore } from '../../../shared/characters/sheetStore';
import { featureGroups } from '../../../shared/characters/sheetViews';
import type { SheetData, SheetFeatureContent } from '../../../shared/models/Sheet';
import { useAppearance } from '../ui/appearance';
import { Dropdown } from '../ui/Dropdown';
import { Line } from './parts';
import { useOneOpen } from './useOneOpen';
import { Uses } from './Uses';

/** Limited uses first, then the features by where they come from. */
export function FeaturesView({
  sheet,
  store,
  showInfo,
}: {
  sheet: SheetData;
  store: SheetStore;
  showInfo: (info: SheetInfo) => void;
}) {
  const { palette, t, translate } = useAppearance();
  const group = useOneOpen(null);
  const groups = featureGroups(sheet, translate);
  const training = trainingRows(sheet, translate);
  const identity = identityRows(sheet, translate);

  function show(feature: SheetFeatureContent) {
    const sections = featureText(sheet, feature).flatMap((part) => {
      if (part.title === null) return part.sections;
      return [{ label: part.title, body: '' }, ...part.sections];
    });
    showInfo({ name: feature.name, body: feature.description ?? '', sections });
  }

  return (
    <View style={styles.list}>
      <Uses sheet={sheet} store={store} />
      {groups.length === 0 && (
        <Text style={{ color: palette.muted }}>{t('mobile.noFeatures')}</Text>
      )}
      {groups.map((entry) => (
        <Dropdown
          key={entry.label}
          title={entry.label}
          count={entry.rows.length}
          {...group(entry.label)}
        >
          {entry.rows.map((feature) => (
            <Line
              key={feature.ref}
              name={feature.name}
              detail={chosenOptionNames(sheet, feature)}
              press={() => show(feature)}
            />
          ))}
        </Dropdown>
      ))}
      {training.length > 0 && (
        <Dropdown title={t('sheet.proficiencies')} count={0} {...group('training')}>
          {training.map((row) => (
            <Line key={row.label} name={row.label} detail={row.values.join(', ')} />
          ))}
        </Dropdown>
      )}
      {identity.length > 0 && (
        <Dropdown title={t('sheet.identity')} count={0} {...group('identity')}>
          {identity.map((row) => (
            <Line key={row.label} name={row.label} detail={row.value} />
          ))}
        </Dropdown>
      )}
      <Line name={t('sheet.experience')} value={experienceText(sheet, translate)} />
    </View>
  );
}

const styles = StyleSheet.create({
  list: { padding: 16, gap: 8 },
});
