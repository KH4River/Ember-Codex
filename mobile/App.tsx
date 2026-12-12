import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Button, StatusBar, StyleSheet, Text, View } from 'react-native';

import type { ImportProgress } from '../shared/packs/importPack';
import { database } from './src/data/opSqlite';
import { MeasureScreen } from './src/dev/MeasureScreen';

interface Summary {
  packs: string[];
  characters: number;
  sqlite: string;
  bootSeconds: number;
}

async function readSummary(bootSeconds: number): Promise<Summary> {
  const packs = await database.api.listPacks();
  const characters = await database.api.listCharacters();
  return {
    packs: packs.map((pack) => pack.name),
    characters: characters.length,
    sqlite: await database.api.sqliteVersion(),
    bootSeconds,
  };
}

export default function App() {
  const [progress, setProgress] = useState<ImportProgress>();
  const [summary, setSummary] = useState<Summary>();
  const [failure, setFailure] = useState<string>();

  const start = useCallback(async () => {
    setFailure(undefined);
    try {
      const from = performance.now();
      await database.boot(setProgress);
      setSummary(await readSummary((performance.now() - from) / 1000));
    } catch (error) {
      setFailure(String(error));
    }
  }, []);

  useEffect(() => {
    start();
  }, [start]);

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="dark-content" />
      <Screen progress={progress} summary={summary} failure={failure} retry={start} />
    </View>
  );
}

function Screen({
  progress,
  summary,
  failure,
  retry,
}: {
  progress?: ImportProgress;
  summary?: Summary;
  failure?: string;
  retry: () => void;
}) {
  const [measuring, setMeasuring] = useState(false);

  if (failure) {
    return (
      <>
        <Text style={styles.line}>{failure}</Text>
        <Button title="Try again" onPress={retry} />
      </>
    );
  }
  if (!summary) {
    return (
      <>
        <ActivityIndicator size="large" />
        <Text style={styles.line}>
          {progress?.phase} {progress?.percent ?? 0}%
        </Text>
      </>
    );
  }
  if (measuring) {
    return <MeasureScreen onClose={() => setMeasuring(false)} />;
  }
  return (
    <>
      {summary.packs.map((name) => (
        <Text key={name} style={styles.line}>
          {name}
        </Text>
      ))}
      <Text style={styles.line}>Characters: {summary.characters}</Text>
      <Text style={styles.line}>SQLite {summary.sqlite}</Text>
      <Text style={styles.line}>Ready in {summary.bootSeconds.toFixed(1)} s</Text>
      <Button title="Measure" onPress={() => setMeasuring(true)} />
    </>
  );
}

const styles = StyleSheet.create({
  // The padding clears the system bars, which the app draws behind.
  screen: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 48,
    backgroundColor: '#ffffff',
  },
  line: { fontSize: 18, color: '#000000', marginVertical: 4, textAlign: 'center' },
});
