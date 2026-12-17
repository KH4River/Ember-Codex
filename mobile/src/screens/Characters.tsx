import { useEffect, useState, useSyncExternalStore } from 'react';
import { FlatList, Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import type { CharacterSummary } from '../../../shared/models/Character';
import {
  createCharacterList,
  lineText,
  noticeText,
  type CharacterList,
} from '../../../shared/characters/characterList';
import {
  classText,
  matching,
  previewStatsOf,
  type previewStats,
} from '../../../shared/characters/listRows';
import { canLevelUpAt } from '../../../shared/characters/sheetProfile';
import { database } from '../data/opSqlite';
import { jsonFiles } from '../platform/jsonFiles';
import { useAppearance } from '../ui/appearance';
import { Icon } from '../ui/Icon';
import { Button } from '../ui/Button';
import { BottomSheet } from '../ui/Sheet';

export function Characters({
  open,
  levelUp,
  edit,
  adopt,
  backupOpen,
  closeBackup,
}: {
  open: (uuid: string) => void;
  levelUp: (uuid: string) => void;
  edit: (uuid: string) => void;
  /** Takes up the settings a restored backup carried. */
  adopt: () => Promise<void>;
  /** The menu's Backup tile asks for the backup actions. */
  backupOpen: boolean;
  closeBackup: () => void;
}) {
  const { palette, t } = useAppearance();
  const { locale } = useAppearance();
  const [list] = useState(() =>
    createCharacterList(database.api, { files: jsonFiles, locale: () => locale, adopt })
  );
  const state = useSyncExternalStore(list.subscribe, list.state);
  const { characters, confirmingRemoval, pendingImport, busy } = state;
  const [query, setQuery] = useState('');
  const [menu, setMenu] = useState<CharacterSummary | null>(null);

  useEffect(() => {
    list.load();
  }, [list]);

  const [stats, setStats] = useState<Awaited<ReturnType<typeof previewStatsOf>>>();
  useEffect(() => {
    if (characters !== null) {
      previewStatsOf(database.api, characters).then(setStats);
    }
  }, [characters]);

  // A failed load leaves nothing to show; a failed action is reported above the list.
  const failed = characters === null && state.problems.length > 0;
  const loaded = characters ?? undefined;
  const shown = matching(loaded ?? [], query);

  return (
    <View style={styles.screen}>
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
        {t('list.title')}
      </Text>
      <View style={[styles.search, { borderColor: palette.line }]}>
        <View style={styles.lead}>
          <Icon name="search" color={palette.muted} />
        </View>
        <TextInput
          style={[styles.field, { color: palette.text }]}
          placeholder={t('mobile.search')}
          placeholderTextColor={palette.muted}
          cursorColor={palette.primary}
          selectionHandleColor={palette.primary}
          value={query}
          onChangeText={setQuery}
        />
        {query !== '' && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('mobile.clear')}
            style={styles.action}
            onPress={() => setQuery('')}
          >
            <Icon name="close" color={palette.muted} />
          </Pressable>
        )}
      </View>
      {failed && (
        <View style={styles.notice}>
          <Text style={{ color: palette.error }}>{t('mobile.loadFailed')}</Text>
          <Pressable accessibilityRole="button" style={styles.action} onPress={list.load}>
            <Text style={{ color: palette.primary }}>{t('mobile.tryAgain')}</Text>
          </Pressable>
        </View>
      )}
      <Actions list={list} busy={busy} />
      <Report list={list} />
      <FlatList
        data={shown}
        keyExtractor={(character) => character.uuid}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => (
          <Row character={item} numbers={stats?.get(item.uuid)} open={open} openMenu={setMenu} />
        )}
        ListEmptyComponent={loaded && <Empty stored={loaded.length} query={query.trim()} />}
      />
      <BottomSheet visible={backupOpen} onClose={closeBackup}>
        <BackupMenu list={list} busy={busy} close={closeBackup} />
      </BottomSheet>
      <BottomSheet visible={menu !== null} onClose={() => setMenu(null)}>
        {menu !== null && (
          <RowMenu
            character={menu}
            list={list}
            edit={edit}
            levelUp={levelUp}
            close={() => setMenu(null)}
          />
        )}
      </BottomSheet>
      <BottomSheet visible={confirmingRemoval !== null} onClose={list.cancelRemoval}>
        {confirmingRemoval !== null && (
          <>
            <Text style={[styles.question, { color: palette.text }]}>
              {t('list.confirmRemove', { name: confirmingRemoval.name })}
            </Text>
            <View style={styles.answers}>
              <Button text={t('sheet.cancel')} onPress={list.cancelRemoval} />
              <Button
                tone="filled"
                text={t('list.remove')}
                onPress={() => list.remove(confirmingRemoval)}
              />
            </View>
          </>
        )}
      </BottomSheet>
      <BottomSheet visible={pendingImport !== null} onClose={list.cancelImport}>
        {pendingImport !== null && (
          <>
            <Text style={[styles.question, { color: palette.text }]}>
              {t('list.exists.body', { name: pendingImport.installed.name })}
            </Text>
            <Text style={{ color: palette.muted }}>{t('list.keepBothHint')}</Text>
            <View style={styles.answers}>
              <Button text={t('sheet.cancel')} onPress={list.cancelImport} />
              <Button tone="outlined" text={t('list.keepBoth')} onPress={list.keepBoth} />
              <Button tone="filled" text={t('list.replace')} onPress={list.replaceInstalled} />
            </View>
          </>
        )}
      </BottomSheet>
    </View>
  );
}

/** What can be done with one character, from its row. */
function RowMenu({
  character,
  list,
  edit,
  levelUp,
  close,
}: {
  character: CharacterSummary;
  list: CharacterList;
  edit: (uuid: string) => void;
  levelUp: (uuid: string) => void;
  close: () => void;
}) {
  const { palette, t } = useAppearance();
  function run(action: () => void) {
    close();
    action();
  }
  return (
    <>
      <Text style={[styles.question, { color: palette.text }]}>{character.name}</Text>
      <Button
        tone="outlined"
        text={t('sheet.edit')}
        onPress={() => run(() => edit(character.uuid))}
      />
      {canLevelUpAt(character.level) && (
        <Button
          tone="outlined"
          text={t('sheet.levelUp')}
          onPress={() => run(() => levelUp(character.uuid))}
        />
      )}
      <Button
        tone="outlined"
        text={t('list.export')}
        onPress={() => run(() => list.exportCharacter(character))}
      />
      <Button
        tone="outlined"
        text={t('list.remove')}
        onPress={() => run(() => list.askToRemove(character))}
      />
    </>
  );
}

/** Everything out to one file, or back from one. */
function BackupMenu({
  list,
  busy,
  close,
}: {
  list: CharacterList;
  busy: boolean;
  close: () => void;
}) {
  const { palette, t } = useAppearance();
  function run(action: () => void) {
    close();
    action();
  }
  return (
    <>
      <Text accessibilityRole="header" style={[styles.question, { color: palette.text }]}>
        {t('list.backup.title')}
      </Text>
      <Button
        tone="outlined"
        disabled={busy}
        text={t('list.backup.do')}
        onPress={() => run(list.exportBackup)}
      />
      <Button
        tone="outlined"
        disabled={busy}
        text={t('list.backup.restore')}
        onPress={() => run(list.restoreBackup)}
      />
    </>
  );
}

/** The files that come in and go out: one character, or everything. */
function Actions({ list, busy }: { list: CharacterList; busy: boolean }) {
  const { t } = useAppearance();
  return (
    <View style={styles.actions}>
      <Button tone="outlined" disabled={busy} text={t('list.import')} onPress={list.importPicked} />
      <Button tone="text" disabled={busy} text={t('list.backup.do')} onPress={list.exportBackup} />
      <Button
        tone="text"
        disabled={busy}
        text={t('list.backup.restore')}
        onPress={list.restoreBackup}
      />
    </View>
  );
}

/** What the last action said: its result, its warnings and what stopped it. */
function Report({ list }: { list: CharacterList }) {
  const { palette, translate } = useAppearance();
  const { notice, warnings, problems, characters } = useSyncExternalStore(
    list.subscribe,
    list.state
  );
  if (characters === null) return null;
  return (
    <View accessibilityLiveRegion="polite">
      {notice !== null && (
        <Text style={{ color: palette.text }}>{noticeText(notice, translate)}</Text>
      )}
      {warnings.map((line, index) => (
        <Text key={index} style={{ color: palette.muted }}>
          {lineText(line, translate)}
        </Text>
      ))}
      {problems.map((line, index) => (
        <Text key={index} style={{ color: palette.error }}>
          {lineText(line, translate)}
        </Text>
      ))}
    </View>
  );
}

function Empty({ stored, query }: { stored: number; query: string }) {
  const { palette, t } = useAppearance();
  if (stored === 0) {
    return (
      <View style={[styles.empty, { borderColor: palette.line }]}>
        <Text style={{ color: palette.muted }}>{t('list.empty')}</Text>
      </View>
    );
  }
  return (
    <Text style={[styles.noMatch, { color: palette.muted }]}>{t('mobile.noMatch', { query })}</Text>
  );
}

function Row({
  character,
  numbers,
  open,
  openMenu,
}: {
  character: CharacterSummary;
  numbers: ReturnType<typeof previewStats> | undefined;
  open: (uuid: string) => void;
  openMenu: (character: CharacterSummary) => void;
}) {
  const { palette, t } = useAppearance();
  const line = [
    t('list.level', { level: character.level }),
    classText(character),
    character.species,
  ].join(' · ');
  return (
    <Pressable
      accessibilityRole="button"
      style={[styles.row, { borderColor: palette.line }]}
      onPress={() => open(character.uuid)}
    >
      <Portrait character={character} />
      <View style={styles.names}>
        <Text numberOfLines={1} style={[styles.name, { color: palette.text }]}>
          {character.name}
        </Text>
        <Text style={{ color: palette.muted }}>{line}</Text>
        {numbers !== undefined && (
          <Text style={[styles.numbers, { color: palette.muted }]}>
            {t('sheet.ac')} {numbers.armourClass} · {t('sheet.hp')} {numbers.hp} / {numbers.maxHp}
          </Text>
        )}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t('mobile.menu')} ${character.name}`}
        style={styles.more}
        onPress={() => openMenu(character)}
      >
        <Icon name="more_vert" color={palette.muted} />
      </Pressable>
    </Pressable>
  );
}

function Portrait({ character }: { character: CharacterSummary }) {
  const { palette } = useAppearance();
  const [broken, setBroken] = useState(false);
  const frame = [styles.portrait, { borderColor: palette.line, backgroundColor: palette.raised }];
  if (character.imageSrc && !broken) {
    return (
      <Image
        source={{ uri: character.imageSrc }}
        accessibilityLabel={character.imageAltText ?? character.name}
        style={frame}
        onError={() => setBroken(true)}
      />
    );
  }
  return (
    <View style={[frame, styles.placeholder]}>
      <Icon name="person" color={palette.muted} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 16 },
  title: { fontSize: 24, paddingVertical: 12 },
  search: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 8 },
  lead: { paddingLeft: 12 },
  field: { flex: 1, minHeight: 48, paddingHorizontal: 8, fontSize: 16 },
  action: { minHeight: 48, minWidth: 48, justifyContent: 'center', paddingHorizontal: 12 },
  notice: { paddingVertical: 8, gap: 4 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 72,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  portrait: { width: 40, height: 40, borderRadius: 20, borderWidth: 2 },
  placeholder: { alignItems: 'center', justifyContent: 'center' },
  names: { flex: 1 },
  more: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  question: { fontSize: 16 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingVertical: 8 },
  answers: { flexDirection: 'row', justifyContent: 'space-between' },
  name: { fontSize: 16, fontWeight: '500' },
  numbers: { fontVariant: ['tabular-nums'] },
  empty: { marginTop: 16, padding: 24, borderWidth: 1, borderStyle: 'dashed', borderRadius: 12 },
  noMatch: { paddingVertical: 16 },
});
