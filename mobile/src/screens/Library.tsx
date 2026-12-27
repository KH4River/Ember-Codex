import { useEffect, useState, useSyncExternalStore } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { lineText } from '../../../shared/characters/characterList';
import {
  countLine,
  createPacksStore,
  hasOwnDetails,
  packLabel,
  packsNoticeText,
  suggestedKey,
  totalsText,
  type ImportReport,
  type PacksState,
  type PacksStore,
} from '../../../shared/packs/packsStore';
import type { PackSummary } from '../../../shared/models/PackSummary';
import { PackFields } from '../content/PackFields';
import { database } from '../data/opSqlite';
import { jsonFiles } from '../platform/jsonFiles';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { ProgressBar } from '../ui/LoadingBar';
import { BottomSheet } from '../ui/Sheet';

/** The installed content packs: import, translate, export and remove. */
export function Library() {
  const { palette, locale, t, translate } = useAppearance();
  const [store] = useState(() => createPacksStore(database.api, jsonFiles, () => locale));
  const state = useSyncExternalStore(store.subscribe, store.state);
  const { packs, busy, problems, notice, importProgress, lastImport, confirmingRemoval } = state;

  useEffect(() => {
    store.load();
  }, [store]);

  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
        {t('packs.title')}
      </Text>
      <View style={styles.row}>
        <Button
          tone="filled"
          disabled={busy}
          text={t('packs.import')}
          onPress={store.importPicked}
        />
        <Button
          tone="outlined"
          disabled={busy}
          text={t('packs.importTranslation')}
          onPress={store.importTranslation}
        />
        <Button
          tone="outlined"
          disabled={busy}
          text={t('authoring.createPack')}
          onPress={store.newPack}
        />
      </View>
      <View accessibilityLiveRegion="polite">
        {busy && importProgress !== null && (
          <>
            <Text style={{ color: palette.text }}>
              {importProgress.phase} {importProgress.percent}%
            </Text>
            <ProgressBar percent={importProgress.percent} />
            <Text style={{ color: palette.muted }}>
              {t('packs.progress.rows', { count: importProgress.rowsWritten })}
            </Text>
          </>
        )}
        {notice !== null && (
          <Text style={{ color: palette.text }}>{packsNoticeText(notice, translate)}</Text>
        )}
        {problems.map((line, index) => (
          <Text key={index} style={{ color: palette.error }}>
            {lineText(line, translate)}
          </Text>
        ))}
      </View>
      {lastImport !== null && <Report report={lastImport} />}
      {packs.map((pack) => (
        <Pack key={pack.slug} pack={pack} store={store} busy={busy} />
      ))}
      {packs.length === 0 && (
        <>
          <Text style={{ color: palette.muted }}>{t('packs.empty')}</Text>
          <Button
            tone="outlined"
            disabled={busy}
            text={t('packs.importOne')}
            onPress={store.importPicked}
          />
        </>
      )}
      <Questions store={store} state={state} />
      <Details store={store} state={state} />
      <BottomSheet visible={confirmingRemoval !== null} onClose={store.cancelRemoval}>
        {confirmingRemoval !== null && (
          <>
            <Text style={[styles.question, { color: palette.text }]}>
              {t('packs.confirmRemove', { slug: confirmingRemoval.slug })}
            </Text>
            <View style={styles.answers}>
              <Button text={t('packs.cancel')} onPress={store.cancelRemoval} />
              <Button
                tone="filled"
                disabled={busy}
                text={t('packs.remove')}
                onPress={() => store.remove(confirmingRemoval)}
              />
            </View>
          </>
        )}
      </BottomSheet>
    </ScrollView>
  );
}

function Pack({ pack, store, busy }: { pack: PackSummary; store: PacksStore; busy: boolean }) {
  const { palette, t, translate } = useAppearance();
  return (
    <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.line }]}>
      <Text style={[styles.name, { color: palette.text }]}>{packLabel(pack, translate)}</Text>
      <Text style={{ color: palette.muted }}>
        {t('packs.meta', { slug: pack.slug, version: pack.version, date: pack.importedAt })}
      </Text>
      {pack.supersededBy !== null && (
        <Text style={{ color: palette.muted }}>
          {t('packs.superseded', { slug: pack.supersededBy })}
        </Text>
      )}
      <View style={styles.row}>
        {hasOwnDetails(pack) && (
          <Button
            disabled={busy}
            text={t('authoring.editDetails')}
            onPress={() => store.editDetails(pack)}
          />
        )}
        <Button
          disabled={busy}
          text={t('packs.export')}
          onPress={() => store.exportPack(pack.slug)}
        />
        <Button disabled={busy} text={t('packs.remove')} onPress={() => store.askToRemove(pack)} />
      </View>
    </View>
  );
}

/** What the last import did, or why the file was refused. */
function Report({ report }: { report: ImportReport }) {
  const { palette, t, translate } = useAppearance();
  if (report.status === 'refused') {
    return (
      <View>
        <Text style={{ color: palette.text }}>{t('packs.nothing')}</Text>
        {report.reasons.map((reason) => (
          <Text key={reason} style={{ color: palette.error }}>
            {reason}
          </Text>
        ))}
      </View>
    );
  }
  return (
    <View>
      <Text style={{ color: palette.text }}>
        {t('packs.imported', { name: report.name ?? '' })}
      </Text>
      <Text style={{ color: palette.text }}>{totalsText(report, translate)}</Text>
      {report.counts.map((count) => (
        <Text key={count.table} style={{ color: palette.muted }}>
          {countLine(count, translate)}
        </Text>
      ))}
      {report.warnings.length > 0 && (
        <Text accessibilityRole="header" style={[styles.name, { color: palette.text }]}>
          {t('packs.skipped')}
        </Text>
      )}
      {report.warnings.map((warning) => (
        <Text key={warning} style={{ color: palette.muted }}>
          {warning}
        </Text>
      ))}
    </View>
  );
}

/** The name and terms of a pack of the player's, new or already there. */
function Details({ store, state }: { store: PacksStore; state: PacksState }) {
  const { palette, t } = useAppearance();
  const { writing, busy } = state;
  let title = t('authoring.editDetails');
  if (writing?.slug === null) title = t('authoring.createPack');
  return (
    <BottomSheet visible={writing !== null} onClose={store.cancelDetails}>
      {writing !== null && (
        <>
          <Text accessibilityRole="header" style={[styles.name, { color: palette.text }]}>
            {title}
          </Text>
          <PackFields details={writing.details} change={store.writeDetails} />
          {writing.problems.map((problem) => (
            <Text key={problem} accessibilityRole="alert" style={{ color: palette.error }}>
              {problem}
            </Text>
          ))}
          <View style={styles.answers}>
            <Button text={t('authoring.cancel')} onPress={store.cancelDetails} />
            <Button
              tone="filled"
              disabled={busy}
              text={t('authoring.save')}
              onPress={store.saveDetails}
            />
          </View>
        </>
      )}
    </BottomSheet>
  );
}

/** Asked when the file's pack is already installed. */
function Questions({ store, state }: { store: PacksStore; state: PacksState }) {
  const { palette, t } = useAppearance();
  const { pendingImport, newKey, busy } = state;
  return (
    <BottomSheet visible={pendingImport !== null} onClose={store.cancelImport}>
      {pendingImport !== null && (
        <>
          <Text style={[styles.question, { color: palette.text }]}>
            {t('packs.exists.body', {
              name: pendingImport.installed.name,
              slug: pendingImport.installed.slug,
            })}
          </Text>
          <Button
            tone="filled"
            disabled={busy}
            text={t('packs.replace', { slug: pendingImport.installed.slug })}
            onPress={store.replaceInstalled}
          />
          <TextInput
            accessibilityLabel={t('packs.newKey')}
            placeholder={suggestedKey(pendingImport.installed)}
            placeholderTextColor={palette.muted}
            autoCapitalize="none"
            autoCorrect={false}
            style={[styles.field, { color: palette.text, borderColor: palette.line }]}
            value={newKey}
            onChangeText={store.setNewKey}
          />
          <Text style={{ color: palette.muted }}>{t('packs.newKeyHint')}</Text>
          <View style={styles.answers}>
            <Button text={t('packs.cancel')} onPress={store.cancelImport} />
            <Button
              tone="outlined"
              disabled={busy}
              text={t('packs.keepBoth')}
              onPress={store.keepBoth}
            />
          </View>
        </>
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  screen: { padding: 16, gap: 12 },
  title: { fontSize: 24 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  card: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 4 },
  name: { fontSize: 16, fontWeight: '500' },
  question: { fontSize: 16 },
  answers: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  field: { minHeight: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 16 },
});
