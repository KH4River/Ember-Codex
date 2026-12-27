import { useRef, type ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppearance } from '../ui/appearance';
import { Icon } from '../ui/Icon';
import { keyboardFirst } from '../ui/keyboardFirst';
import { useReducedMotion } from '../ui/useReducedMotion';

/** The whole screen a form takes, with its pages one over the other. */
export function FormShell({ back, children }: { back: () => void; children: ReactNode }) {
  const { palette } = useAppearance();
  const { top, bottom } = useSafeAreaInsets();
  let animation: 'slide' | 'none' = 'slide';
  if (useReducedMotion()) animation = 'none';
  return (
    <Modal
      animationType={animation}
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => keyboardFirst(back)}
    >
      <KeyboardAvoidingView
        behavior="padding"
        style={[styles.shell, { backgroundColor: palette.surface, paddingTop: top }]}
      >
        <View style={styles.shell}>{children}</View>
        {/* The keyboard sets the padding of the view around this. */}
        <View style={{ height: bottom }} />
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** One page of the form. Those under it stay as they were left, so going back
 *  finds the same place. */
export function FormPage({
  title,
  above = [],
  hidden,
  back,
  problems = [],
  foot,
  children,
}: {
  title: string;
  /** The records it is inside, outermost first. */
  above?: string[];
  hidden: boolean;
  back?: () => void;
  problems?: string[];
  foot: ReactNode;
  children: (reveal: (y: number) => void) => ReactNode;
}) {
  const { palette, t } = useAppearance();
  const scroll = useRef<ScrollViewInstance>(null);
  let reader: 'auto' | 'no-hide-descendants' = 'auto';
  if (hidden) reader = 'no-hide-descendants';
  return (
    <View
      importantForAccessibility={reader}
      style={[StyleSheet.absoluteFill, { backgroundColor: palette.surface }]}
    >
      <View style={styles.head}>
        {back !== undefined && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('authoring.done')}
            style={styles.back}
            onPress={back}
          >
            <Icon name="arrow_back" color={palette.text} />
          </Pressable>
        )}
        <View style={styles.names}>
          {above.length > 0 && (
            <Text numberOfLines={1} ellipsizeMode="head" style={{ color: palette.muted }}>
              {above.join(' › ')}
            </Text>
          )}
          <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
            {title}
          </Text>
        </View>
      </View>
      <ScrollView
        ref={scroll}
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
      >
        {children((y) => scroll.current?.scrollTo({ y }))}
      </ScrollView>
      {problems.length > 0 && <Refusal problems={problems} />}
      <View style={[styles.foot, { borderColor: palette.line }]}>{foot}</View>
    </View>
  );
}

/** Beside the save button, where a refused save is seen. */
function Refusal({ problems }: { problems: string[] }) {
  const { palette, t } = useAppearance();
  const ink = { color: palette.onErrorContainer };
  return (
    <ScrollView
      accessibilityRole="alert"
      style={[styles.refusal, { backgroundColor: palette.errorContainer }]}
      contentContainerStyle={styles.refusalText}
    >
      <Text style={[styles.strong, ink]}>{t('authoring.notSaved')}</Text>
      {problems.map((problem) => (
        <Text key={problem} style={ink}>
          {problem}
        </Text>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  shell: { flex: 1 },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    paddingHorizontal: 16,
    paddingVertical: 4,
  },
  back: { width: 48, height: 48, marginLeft: -12, justifyContent: 'center', paddingLeft: 12 },
  names: { flex: 1 },
  title: { fontSize: 22 },
  body: { padding: 16, gap: 8 },
  strong: { fontSize: 16, fontWeight: '500' },
  foot: { flexDirection: 'row', gap: 8, padding: 12, borderTopWidth: 1 },
  refusal: { flexGrow: 0, flexShrink: 0, maxHeight: '35%', marginHorizontal: 12, borderRadius: 12 },
  refusalText: { padding: 12, gap: 4 },
});
