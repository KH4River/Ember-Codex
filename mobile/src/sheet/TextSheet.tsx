import { StyleSheet, Text, View } from 'react-native';

import type { SheetInfo } from '../../../shared/characters/sheetInfo';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';

/** The full text behind a name. */
export function TextSheet({ info, close }: { info: SheetInfo; close: () => void }) {
  const { palette, t } = useAppearance();
  return (
    <>
      <Text accessibilityRole="header" style={[styles.name, { color: palette.text }]}>
        {info.name}
      </Text>
      <TextBody info={info} />
      <Button text={t('sheet.close')} onPress={close} />
    </>
  );
}

export function TextBody({ info }: { info: SheetInfo }) {
  const { palette, t } = useAppearance();
  if (info.sections.length === 0) {
    return (
      <Text style={[styles.body, { color: palette.text }]}>{info.body || t('sheet.noText')}</Text>
    );
  }
  return info.sections.map((section, index) => (
    <View key={index}>
      {section.label !== null && (
        <Text style={[styles.label, { color: palette.muted }]}>{section.label}</Text>
      )}
      <Text style={[styles.body, { color: palette.text }]}>{section.body}</Text>
    </View>
  ));
}

const styles = StyleSheet.create({
  name: { fontSize: 18, fontWeight: '500' },
  label: { fontSize: 12, fontWeight: '500' },
  body: { fontSize: 14, lineHeight: 20 },
});
