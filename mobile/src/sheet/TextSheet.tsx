import { StyleSheet, Text } from 'react-native';

import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';

/** The full text behind a name. */
export function TextSheet({
  name,
  body,
  close,
}: {
  name: string;
  body: string | null;
  close: () => void;
}) {
  const { palette, t } = useAppearance();
  return (
    <>
      <Text accessibilityRole="header" style={[styles.name, { color: palette.text }]}>
        {name}
      </Text>
      <Text style={[styles.body, { color: palette.text }]}>{body ?? t('sheet.noText')}</Text>
      <Button text={t('sheet.close')} onPress={close} />
    </>
  );
}

const styles = StyleSheet.create({
  name: { fontSize: 18, fontWeight: '500' },
  body: { fontSize: 14, lineHeight: 20 },
});
