import { StyleSheet, Text, View } from 'react-native';

import type { PackDetails } from '../../../shared/models/Authoring';
import { useAppearance } from '../ui/appearance';
import { TextBox } from './TextBox';

/** The name and terms of a pack of the player's. */
export function PackFields({
  details,
  change,
}: {
  details: PackDetails;
  change: (change: Partial<PackDetails>) => void;
}) {
  const { palette, t } = useAppearance();
  return (
    <View style={styles.fields}>
      <TextBox
        label={t('authoring.packName')}
        required
        value={details.name}
        change={(name) => change({ name })}
      />
      <TextBox
        label={t('authoring.version')}
        value={details.version}
        change={(version) => change({ version })}
      />
      <TextBox
        label={t('authoring.licence')}
        value={details.license ?? ''}
        change={(license) => change({ license })}
      />
      <TextBox
        label={t('authoring.credit')}
        value={details.attribution ?? ''}
        change={(attribution) => change({ attribution })}
      />
      <Text style={{ color: palette.muted }}>{t('authoring.packHint')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({ fields: { gap: 8 } });
