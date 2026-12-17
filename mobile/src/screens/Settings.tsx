import { useEffect, useState, useSyncExternalStore } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { createRollDefaults, defaultPreference } from '../../../shared/characters/rollDefaults';
import { ACCENT_COLOURS, ACCENT_LABELS } from '../../../shared/i18n/themeLabels';
import { ADVANTAGE_PREFERENCES, ROLL_KINDS } from '../../../shared/models/Advantage';
import type { AppSettings } from '../../../shared/models/AppSettings';
import type { Accent, Scheme } from '../../../shared/models/Theme';
import { database } from '../data/opSqlite';
import type { Place } from '../navigation/stack';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { Dropdown } from '../ui/Dropdown';

const SCHEMES: Scheme[] = ['dark', 'system', 'light'];
const LANGUAGE_NAMES = { en: 'English', es: 'Español' } as const;
const LANGUAGES = [
  ['en', LANGUAGE_NAMES.en],
  ['es', LANGUAGE_NAMES.es],
] as const;

export interface SettingsChange {
  scheme: (scheme: Scheme) => void;
  accent: (accent: Accent) => void;
  language: (locale: AppSettings['uiLocale']) => void;
}

/** Every choice applies at once; there is nothing to save. */
export function Settings({
  settings,
  change,
  go,
}: {
  settings: AppSettings;
  change: SettingsChange;
  go: (place: Place) => void;
}) {
  const { palette, t } = useAppearance();
  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
        {t('settings.title')}
      </Text>
      <Section title={t('settings.schemeField')} note={t(`scheme.${settings.uiScheme}`)}>
        <Segments
          options={SCHEMES.map((scheme) => [scheme, t(`scheme.${scheme}`)])}
          chosen={settings.uiScheme}
          choose={change.scheme}
        />
      </Section>
      <Section
        title={t('settings.themeField')}
        note={t(ACCENT_LABELS[settings.uiAccent])}
        aside={<Dot accent={settings.uiAccent} />}
      >
        <Themes chosen={settings.uiAccent} choose={change.accent} />
      </Section>
      <Section title={t('settings.language')} note={LANGUAGE_NAMES[settings.uiLocale]}>
        <Segments options={LANGUAGES} chosen={settings.uiLocale} choose={change.language} />
      </Section>
      <RollDefaults />
      <Button
        tone="outlined"
        text={t('settings.credits')}
        onPress={() => go({ name: 'credits' })}
      />
    </ScrollView>
  );
}

/** A part of the page that starts folded away. */
function Section({
  title,
  note,
  aside,
  children,
}: {
  title: string;
  note?: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dropdown title={title} note={note} aside={aside} open={open} toggle={() => setOpen(!open)}>
      {children}
    </Dropdown>
  );
}

/** Every option on view, the chosen one filled. */
function Segments<T extends string>({
  options,
  chosen,
  choose,
}: {
  options: readonly (readonly [T, string])[];
  chosen: T;
  choose: (value: T) => void;
}) {
  return (
    <View style={styles.segments}>
      {options.map(([value, text]) => (
        <View
          key={value}
          style={styles.segment}
          accessibilityState={{ selected: value === chosen }}
        >
          <Button
            tone={value === chosen ? 'filled' : 'outlined'}
            text={text}
            onPress={() => choose(value)}
          />
        </View>
      ))}
    </View>
  );
}

function Dot({ accent }: { accent: Accent }) {
  const { palette } = useAppearance();
  return (
    <View
      style={[styles.dot, { backgroundColor: ACCENT_COLOURS[accent], borderColor: palette.muted }]}
    />
  );
}

function Themes({ chosen, choose }: { chosen: Accent; choose: (accent: Accent) => void }) {
  const { palette, t } = useAppearance();
  return (
    <View style={styles.themes}>
      {(Object.keys(ACCENT_LABELS) as Accent[]).map((accent) => (
        <Pressable
          key={accent}
          accessibilityRole="button"
          accessibilityState={{ selected: accent === chosen }}
          style={[
            styles.theme,
            { borderColor: palette.line },
            accent === chosen && { borderColor: palette.primary, backgroundColor: palette.raised },
          ]}
          onPress={() => choose(accent)}
        >
          <Dot accent={accent} />
          <Text style={[styles.themeName, { color: palette.text }]}>
            {t(ACCENT_LABELS[accent])}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

/** The advantage habit of each kind of roll, for characters with none of
 *  their own. */
function RollDefaults() {
  const { palette, t } = useAppearance();
  const [store] = useState(() => createRollDefaults(database.api));
  const defaults = useSyncExternalStore(store.subscribe, store.state);

  useEffect(() => {
    store.load();
  }, [store]);

  return (
    <Section title={t('advantage.title')}>
      <Text style={[styles.hint, { color: palette.muted }]}>{t('advantage.hint')}</Text>
      {ROLL_KINDS.map((kind) => (
        <View key={kind} style={styles.habit}>
          <Text style={{ color: palette.text }}>{t(`advantage.kind.${kind}`)}</Text>
          <Segments
            options={ADVANTAGE_PREFERENCES.map((preference) => [
              preference,
              t(`advantage.${preference}`),
            ])}
            chosen={defaultPreference(defaults, kind)}
            choose={(preference) => store.choose(kind, preference)}
          />
        </View>
      ))}
    </Section>
  );
}

const styles = StyleSheet.create({
  screen: { padding: 16, gap: 12 },
  title: { fontSize: 24 },
  hint: { fontSize: 13, paddingBottom: 8 },
  segments: { flexDirection: 'row', gap: 8 },
  segment: { flex: 1 },
  themes: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  theme: {
    flexBasis: '45%',
    flexGrow: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderRadius: 12,
  },
  themeName: { flexShrink: 1, fontSize: 14 },
  dot: { width: 20, height: 20, borderRadius: 10, borderWidth: 2 },
  habit: { gap: 6, paddingVertical: 6 },
});
