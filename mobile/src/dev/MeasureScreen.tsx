import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Button,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewInstance,
} from 'react-native';

import { database } from '../data/opSqlite';
import { BENCH_KEY, benchPack } from './benchPack';
import { createGapMeter } from './gapMeter';
import { ensureBenchCharacter, measureDuring, type Measurement } from './measurements';

const NAMES = Array.from({ length: 200 }, (_, index) => `Row ${index + 1}`);
const ROW_HEIGHT = 32;

interface Report extends Measurement {
  job: string;
  worstGapMs: number;
  bytes?: number;
}

async function exportEverything(): Promise<number> {
  const bundle = await database.api.exportBundle();
  return new TextEncoder().encode(bundle).length;
}

async function importBench(): Promise<void> {
  const result = await database.api.importPack(benchPack(2000), { mode: 'replace' });
  if (result.status !== 'ok') {
    throw new Error(`Import ${result.status}`);
  }
}

async function removeBench(): Promise<void> {
  await database.api.removePack(BENCH_KEY);
}

async function measure(
  job: string,
  run: () => Promise<number | void>,
  save: boolean
): Promise<Report> {
  const uuid = await ensureBenchCharacter(database.api);
  const meter = createGapMeter(() => performance.now());
  let bytes: number | undefined;
  let frame = requestAnimationFrame(function tick() {
    meter.tick();
    frame = requestAnimationFrame(tick);
  });
  try {
    const result = await measureDuring(
      database.api,
      uuid,
      async () => {
        bytes = (await run()) ?? undefined;
      },
      () => performance.now(),
      { save }
    );
    return { ...result, job, bytes, worstGapMs: meter.worst() };
  } finally {
    cancelAnimationFrame(frame);
  }
}

export function MeasureScreen({
  bootSeconds,
  onClose,
}: {
  bootSeconds: number;
  onClose: () => void;
}) {
  const [running, setRunning] = useState<string>();
  const [reports, setReports] = useState<Report[]>([]);
  const [failure, setFailure] = useState<string>();

  async function start(job: string, run: () => Promise<number | void>, save = true) {
    setRunning(job);
    setFailure(undefined);
    try {
      const report = await measure(job, run, save);
      setReports((previous) => [report, ...previous]);
    } catch (error) {
      setFailure(String(error));
    }
    setRunning(undefined);
  }

  const busy = running !== undefined;
  return (
    <View style={styles.screen}>
      <Button
        title="Export everything"
        disabled={busy}
        onPress={() => start('Export', exportEverything)}
      />
      <Button
        title="Export with no save waiting"
        disabled={busy}
        onPress={() => start('Export, no save', exportEverything, false)}
      />
      <Button
        title="Import bench pack of 2000 spells"
        disabled={busy}
        onPress={() => start('Import', importBench)}
      />
      <Button
        title="Remove bench pack"
        disabled={busy}
        onPress={() => start('Remove', removeBench)}
      />
      <Button title="Back" disabled={busy} onPress={onClose} />
      <Text style={styles.line}>Ready in {bootSeconds.toFixed(1)} s</Text>
      {failure && <Text style={styles.line}>{failure}</Text>}
      {busy && <Running job={running} />}
      {!busy && (
        <ScrollView>
          {reports.map((report, index) => (
            <Text key={reports.length - index} style={styles.line} selectable>
              {describe(report)}
            </Text>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

/** Something that moves only while the JavaScript thread keeps drawing. */
function Running({ job }: { job: string }) {
  const list = useRef<ScrollViewInstance>(null);

  useEffect(() => {
    let offset = 0;
    let frame = requestAnimationFrame(function scroll() {
      offset = (offset + 2) % (NAMES.length * ROW_HEIGHT);
      list.current?.scrollTo({ y: offset, animated: false });
      frame = requestAnimationFrame(scroll);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <>
      <ActivityIndicator size="large" />
      <Text style={styles.line}>{job} running</Text>
      <ScrollView ref={list}>
        {NAMES.map((name) => (
          <Text key={name} style={styles.row}>
            {name}
          </Text>
        ))}
      </ScrollView>
    </>
  );
}

function describe(report: Report): string {
  const lines = [
    report.job,
    `${report.seconds.toFixed(1)} s`,
    `worst read ${Math.round(report.worstReadMs)} ms`,
    `worst frame gap ${Math.round(report.worstGapMs)} ms`,
  ];
  if (report.writeWaitMs !== undefined) {
    lines.push(`write wait ${Math.round(report.writeWaitMs)} ms`);
  }
  if (report.bytes !== undefined) {
    lines.push(`${report.bytes} bytes`);
  }
  return lines.join('\n');
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignSelf: 'stretch', gap: 8 },
  line: { fontSize: 18, color: '#000000', marginVertical: 8, textAlign: 'center' },
  row: { height: ROW_HEIGHT, fontSize: 16, color: '#000000', textAlign: 'center' },
});
