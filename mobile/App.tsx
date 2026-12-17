import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import type { AppSettings } from '../shared/models/AppSettings';
import { DEFAULT_ACCENT, DEFAULT_SCHEME } from '../shared/models/Theme';
import { switchLanguage } from '../shared/i18n/switchLanguage';
import type { ImportProgress } from '../shared/packs/importPack';
import { database } from './src/data/opSqlite';
import { MeasureScreen } from './src/dev/MeasureScreen';
import { back, open, replace, type Place } from './src/navigation/stack';
import { Characters } from './src/screens/Characters';
import { Creation } from './src/screens/Creation';
import { Hub } from './src/screens/Hub';
import { Items } from './src/screens/Items';
import { LevelUp } from './src/screens/LevelUp';
import { Library } from './src/screens/Library';
import { Settings, type SettingsChange } from './src/screens/Settings';
import { Sheet } from './src/screens/Sheet';
import { THEMES, type Palette } from './src/theme/themes.generated';
import { appearance, AppearanceContext, useAppearance } from './src/ui/appearance';
import { BottomStrip } from './src/ui/BottomStrip';
import { Button } from './src/ui/Button';

/** What the screens use until the stored settings are read. */
const FIRST: AppSettings = { uiLocale: 'en', uiScheme: DEFAULT_SCHEME, uiAccent: DEFAULT_ACCENT };

export default function App() {
  const [settings, setSettings] = useState(FIRST);
  const [bootSeconds, setBootSeconds] = useState<number>();
  const [progress, setProgress] = useState<ImportProgress>();
  const [failure, setFailure] = useState<string>();
  const system = useColorScheme();

  const start = useCallback(async () => {
    setFailure(undefined);
    try {
      const from = performance.now();
      await database.boot(setProgress);
      const seconds = (performance.now() - from) / 1000;
      setSettings(await database.api.getSettings());
      setBootSeconds(seconds);
    } catch (error) {
      setFailure(String(error));
    }
  }, []);

  useEffect(() => {
    start();
  }, [start]);

  const change = useSettingsChange(setSettings);
  const mode = resolveMode(settings.uiScheme, system);
  const look = appearance(THEMES[settings.uiAccent][mode], settings.uiLocale);

  return (
    <SafeAreaProvider>
      <AppearanceContext.Provider value={look}>
        <StatusBar barStyle={mode === 'dark' ? 'light-content' : 'dark-content'} />
        <Frame palette={look.palette}>
          {bootSeconds === undefined ? (
            <Preparing progress={progress} failure={failure} retry={start} />
          ) : (
            <Screens
              bootSeconds={bootSeconds}
              settings={settings}
              change={change}
              adopt={async () => setSettings(await database.api.getSettings())}
            />
          )}
        </Frame>
      </AppearanceContext.Provider>
    </SafeAreaProvider>
  );
}

/** Shows a choice at once and stores it. */
function useSettingsChange(
  set: (update: (past: AppSettings) => AppSettings) => void
): SettingsChange {
  return {
    scheme(uiScheme) {
      set((past) => ({ ...past, uiScheme }));
      database.api.setUiScheme(uiScheme);
    },
    accent(uiAccent) {
      set((past) => ({ ...past, uiAccent }));
      database.api.setUiAccent(uiAccent);
    },
    language(uiLocale) {
      set((past) => ({ ...past, uiLocale }));
      switchLanguage(database.api, uiLocale).catch((error) => console.warn(error));
    },
  };
}

function resolveMode(
  scheme: AppSettings['uiScheme'],
  system: ReturnType<typeof useColorScheme>
): 'dark' | 'light' {
  if (scheme !== 'system') {
    return scheme;
  }
  if (system === 'light') {
    return 'light';
  }
  return 'dark';
}

/** The themed page, clear of the status bar and any side cutout. */
function Frame({ palette, children }: { palette: Palette; children: React.ReactNode }) {
  const { top, left, right } = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.page,
        {
          backgroundColor: palette.surface,
          paddingTop: top,
          paddingLeft: left,
          paddingRight: right,
        },
      ]}
    >
      {children}
    </View>
  );
}

function Preparing({
  progress,
  failure,
  retry,
}: {
  progress?: ImportProgress;
  failure?: string;
  retry: () => void;
}) {
  const { palette, t } = useAppearance();
  if (failure) {
    return (
      <View style={styles.middle}>
        <Text style={[styles.line, { color: palette.error }]}>{failure}</Text>
        <Pressable accessibilityRole="button" style={styles.retry} onPress={retry}>
          <Text style={[styles.line, { color: palette.primary }]}>{t('mobile.tryAgain')}</Text>
        </Pressable>
      </View>
    );
  }
  return (
    <View style={styles.middle}>
      <ActivityIndicator size="large" color={palette.primary} />
      <Text style={[styles.line, { color: palette.text }]}>
        {progress?.phase} {progress?.percent ?? 0}%
      </Text>
    </View>
  );
}

function Screens({
  bootSeconds,
  settings,
  change,
  adopt,
}: {
  bootSeconds: number;
  settings: AppSettings;
  change: SettingsChange;
  adopt: () => Promise<void>;
}) {
  const { t } = useAppearance();
  const [visited, setVisited] = useState<Place[]>([{ name: 'hub' }]);
  const current = visited[visited.length - 1];
  const go = useCallback((place: Place) => setVisited((past) => open(past, place)), []);

  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (visited.length === 1) {
        return false;
      }
      setVisited(back);
      return true;
    });
    return () => listener.remove();
  }, [visited]);

  // Creation, the sheet and the level-up draw their own strips, with controls in them.
  if (current.name === 'create' || current.name === 'edit') {
    let uuid: string | null = null;
    if (current.name === 'edit') {
      uuid = current.uuid;
    }
    return (
      <Creation
        key={uuid ?? 'new'}
        uuid={uuid}
        place={current}
        go={go}
        leave={() => setVisited(back)}
        saved={(written) => setVisited((past) => replace(past, { name: 'sheet', uuid: written }))}
      />
    );
  }
  if (current.name === 'levelUp') {
    return (
      <LevelUp
        key={current.uuid}
        uuid={current.uuid}
        go={go}
        leave={() => setVisited(back)}
        saved={(uuid) => setVisited((past) => replace(past, { name: 'sheet', uuid }))}
      />
    );
  }
  if (current.name === 'sheet') {
    return <Sheet key={current.uuid} uuid={current.uuid} go={go} />;
  }

  return (
    <>
      <View style={styles.content}>
        {current.name === 'settings' && <Settings settings={settings} change={change} />}
        {current.name !== 'settings' && (
          <Content screen={current.name} go={go} bootSeconds={bootSeconds} adopt={adopt} />
        )}
      </View>
      <BottomStrip current={current} go={go}>
        {current.name === 'characters' && (
          <Button
            tone="filled"
            text={t('creation.crumb.new')}
            onPress={() => go({ name: 'create' })}
          />
        )}
      </BottomStrip>
    </>
  );
}

function Content({
  screen,
  go,
  bootSeconds,
  adopt,
}: {
  screen: 'hub' | 'characters' | 'library' | 'items' | 'measure';
  adopt: () => Promise<void>;
  go: (place: Place) => void;
  bootSeconds: number;
}) {
  if (screen === 'characters') {
    return (
      <Characters
        open={(uuid) => go({ name: 'sheet', uuid })}
        levelUp={(uuid) => go({ name: 'levelUp', uuid })}
        edit={(uuid) => go({ name: 'edit', uuid })}
        adopt={adopt}
      />
    );
  }
  if (screen === 'library') {
    return <Library />;
  }
  if (screen === 'items') {
    return <Items />;
  }
  if (screen === 'measure') {
    // The measurement screen is a throwaway drawn in the platform's own colours.
    return (
      <View style={styles.measure}>
        <MeasureScreen bootSeconds={bootSeconds} onClose={() => go({ name: 'hub' })} />
      </View>
    );
  }
  return <Hub go={go} />;
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  content: { flex: 1 },
  middle: { flex: 1, justifyContent: 'center', paddingHorizontal: 24 },
  line: { fontSize: 18, marginVertical: 8, textAlign: 'center' },
  retry: { minHeight: 48, justifyContent: 'center' },
  measure: { flex: 1, backgroundColor: '#ffffff' },
});
