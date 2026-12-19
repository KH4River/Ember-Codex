import { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';

import { pickPortrait } from '../platform/portraitFiles';
import { useAppearance } from './appearance';
import { Button } from './Button';
import { Icon } from './Icon';

/** The character's picture with the buttons that choose or remove it. `save`
 *  takes the new source, or null to take it away. */
export function PortraitField({
  src,
  save,
}: {
  src: string | null;
  save: (next: string | null) => void;
}) {
  const { palette, t } = useAppearance();
  const [failed, setFailed] = useState<string | null>(null);
  const shown = src !== null && src !== '' && src !== failed;
  let chooseText = t('portrait.choose');
  if (shown) chooseText = t('portrait.change');

  async function choose() {
    const next = await pickPortrait();
    if (next !== null) save(next);
  }

  return (
    <View style={styles.row}>
      <View style={[styles.frame, { borderColor: palette.line, backgroundColor: palette.raised }]}>
        {shown && (
          <Image
            source={{ uri: src }}
            accessibilityLabel={t('portrait.title')}
            style={styles.image}
            onError={() => setFailed(src)}
          />
        )}
        {!shown && <Icon name="person" color={palette.muted} size={32} />}
      </View>
      <View style={styles.buttons}>
        <Button text={chooseText} tone="outlined" onPress={() => void choose()} />
        {shown && <Button text={t('portrait.remove')} onPress={() => save(null)} />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 8 },
  frame: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  image: { width: 72, height: 72 },
  buttons: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
