import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppearance } from './appearance';
import { keyboardFirst } from './keyboardFirst';
import { useReducedMotion } from './useReducedMotion';

/** The one bottom sheet: the menu and every prompt. The scrim and the system
 *  back close it. */
export function BottomSheet({
  visible,
  onClose,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const { palette, t } = useAppearance();
  const { bottom } = useSafeAreaInsets();
  let animation: 'slide' | 'none' = 'slide';
  if (useReducedMotion()) {
    animation = 'none';
  }
  return (
    <Modal
      visible={visible}
      transparent
      animationType={animation}
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => keyboardFirst(onClose)}
    >
      <Pressable
        style={[StyleSheet.absoluteFill, styles.scrim]}
        accessibilityLabel={t('sheet.close')}
        onPress={onClose}
      />
      {/* The keyboard pushes the sheet up rather than covering it. */}
      <KeyboardAvoidingView behavior="padding" style={styles.above} pointerEvents="box-none">
        <View style={[styles.sheet, { backgroundColor: palette.card, borderColor: palette.line }]}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[styles.content, { paddingBottom: bottom + 16 }]}
          >
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  // Behind the sheet too, so its rounded corners show the dimmed page.
  scrim: { backgroundColor: 'rgba(0, 0, 0, 0.45)' },
  above: { flex: 1 },
  sheet: {
    marginTop: 'auto',
    maxHeight: '90%',
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
  },
  content: { padding: 16, gap: 12 },
});
