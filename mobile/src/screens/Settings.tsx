import { useEffect, useState, useSyncExternalStore } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { createRollDefaults, defaultPreference } from '../../../shared/characters/rollDefaults';
import { ACCENT_LABELS } from '../../../shared/i18n/themeLabels';
import { ADVANTAGE_PREFERENCES, ROLL_KINDS } from '../../../shared/models/Advantage';
import type { AppSettings } from '../../../shared/models/AppSettings';
import type { Accent, Scheme } from '../../../shared/models/Theme';
import { database } from '../data/opSqlite';
import type { Place } from '../navigation/stack';
import { Line } from '../sheet/parts';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';

const SCHEMES: Scheme[] = ['dark', 'system', 'light'];
const LANGUAGES = [
  ['en', 'English'],
  ['es', 'Español'],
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
      <Group title={t('settings.schemeField')}>
        {SCHEMES.map((scheme) => (
          <Choice
            key={scheme}
            text={t(`scheme.${scheme}`)}
            chosen={scheme === settings.uiScheme}
            choose={() => change.scheme(scheme)}
          />
        ))}
      </Group>
      <Group title={t('settings.themeField')}>
        {(Object.keys(ACCENT_LABELS) as Accent[]).map((accent) => (
          <Choice
            key={accent}
            text={t(ACCENT_LABELS[accent])}
            chosen={accent === settings.uiAccent}
            choose={() => change.accent(accent)}
          />
        ))}
      </Group>
      <Group title={t('settings.language')}>
        {LANGUAGES.map(([locale, name]) => (
          <Choice
            key={locale}
            text={name}
            chosen={locale === settings.uiLocale}
            choose={() => change.language(locale)}
          />
        ))}
      </Group>
      <RollDefaults />
      <Button
        tone="outlined"
        text={t('settings.credits')}
        onPress={() => go({ name: 'credits' })}
      />
    </ScrollView>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  const { palette } = useAppearance();
  return (
    <View style={styles.group}>
      <Text style={[styles.heading, { color: palette.muted }]}>{title}</Text>
      <View style={styles.choices}>{children}</View>
    </View>
  );
}

function Choice({ text, chosen, choose }: { text: string; chosen: boolean; choose: () => void }) {
  return <Button tone={chosen ? 'filled' : 'outlined'} text={text} onPress={choose} />;
}

/** The advantage habit of each kind of roll, for characters with none of
 *  their own. A tap moves to the next choice. */
function RollDefaults() {
  const { palette, t } = useAppearance();
  const [store] = useState(() => createRollDefaults(database.api));
  const defaults = useSyncExternalStore(store.subscribe, store.state);

  useEffect(() => {
    store.load();
  }, [store]);

  return (
    <View>
      <Text style={[styles.heading, { color: palette.muted }]}>{t('advantage.title')}</Text>
      <Text style={[styles.hint, { color: palette.muted }]}>{t('advantage.hint')}</Text>
      {ROLL_KINDS.map((kind) => {
        const current = defaultPreference(defaults, kind);
        const at = ADVANTAGE_PREFERENCES.indexOf(current);
        const next = ADVANTAGE_PREFERENCES[(at + 1) % ADVANTAGE_PREFERENCES.length];
        return (
          <Line
            key={kind}
            name={t(`advantage.kind.${kind}`)}
            value={t(`advantage.${current}`)}
            press={() => store.choose(kind, next)}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { padding: 16, gap: 24 },
  title: { fontSize: 24 },
  group: { gap: 8 },
  heading: { fontSize: 13, fontWeight: '500' },
  hint: { fontSize: 13, paddingBottom: 8 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
