import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
  type FlatListInstance,
} from 'react-native';

import {
  contentGroups,
  createContentStore,
  emptyText,
  isEditable,
  kindOptions,
  openedPreview,
  shownOptions,
  type ContentGroup,
  type ContentRow,
  type ContentState,
  type ContentStore,
  type OpenedEntry,
} from '../../../shared/authoring/contentStore';
import type { EntryStart, SavedEntry } from '../../../shared/authoring/entryForm';
import { isLongList } from '../../../shared/authoring/form';
import type { ContentKind } from '../../../shared/models/Authoring';
import { EntryForm } from '../content/EntryForm';
import { EntryPreview } from '../content/EntryPreview';
import { database } from '../data/opSqlite';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { LoadingBar } from '../ui/LoadingBar';
import { PickField } from '../ui/Pick';
import { SearchField } from '../ui/SearchField';
import { BottomSheet } from '../ui/Sheet';

interface OpenForm {
  kind: ContentKind;
  start: EntryStart;
}

/** Everything that can be made or copied, by kind; pressing one previews it. */
export function ContentList() {
  const { palette, locale, t, translate } = useAppearance();
  const [store] = useState(() => createContentStore(database.api, () => locale));
  const state = useSyncExternalStore(store.subscribe, store.state);
  const [choosing, setChoosing] = useState(false);
  const [writing, setWriting] = useState<OpenForm | null>(null);
  const { opened } = state;
  const list = useRef<FlatListInstance>(null);

  useEffect(() => {
    store.read();
  }, [store]);

  function write(form: OpenForm) {
    setChoosing(false);
    store.say(null);
    store.close();
    setWriting(form);
  }

  /** Goes back up to where the list says it was saved. */
  async function listed(entry: SavedEntry, pack: string) {
    await store.listed(entry, pack);
    list.current?.scrollToOffset({ offset: 0 });
  }

  return (
    <>
      <FlatList
        ref={list}
        data={contentGroups(state, translate).flatMap(groupLines)}
        keyExtractor={lineKey}
        renderItem={({ item }) => <ListLine line={item} store={store} />}
        contentContainerStyle={styles.screen}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={<Top state={state} store={store} make={() => setChoosing(true)} />}
        ListFooterComponent={<End state={state} />}
      />
      <BottomSheet visible={choosing} onClose={() => setChoosing(false)}>
        <Text accessibilityRole="header" style={[styles.sheetTitle, { color: palette.text }]}>
          {t('authoring.new')}
        </Text>
        {kindOptions(translate).map(({ kind, label }) => (
          <Pressable
            key={kind}
            accessibilityRole="button"
            style={styles.kind}
            onPress={() => write({ kind, start: { mode: 'new' } })}
          >
            <Text style={[styles.name, { color: palette.text }]}>{label}</Text>
          </Pressable>
        ))}
      </BottomSheet>
      <BottomSheet visible={opened !== null} onClose={store.close}>
        {opened !== null && <Opened opened={opened} state={state} store={store} write={write} />}
      </BottomSheet>
      {writing !== null && (
        <EntryForm
          kind={writing.kind}
          start={writing.start}
          close={() => setWriting(null)}
          saved={listed}
        />
      )}
    </>
  );
}

function Top({
  state,
  store,
  make,
}: {
  state: ContentState;
  store: ContentStore;
  make: () => void;
}) {
  const { palette, t, translate } = useAppearance();
  const packs = shownOptions(state, translate);
  return (
    <View style={styles.top}>
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
        {t('authoring.title')}
      </Text>
      <Button tone="filled" text={`+ ${t('authoring.new')}`} onPress={make} />
      {state.notice !== null && (
        <Text accessibilityLiveRegion="polite" style={{ color: palette.text }}>
          {translate(state.notice)}
        </Text>
      )}
      <PickField
        label={t('authoring.show')}
        value={state.shown}
        options={packs}
        searchable={isLongList({ options: packs })}
        choose={store.show}
      />
      <SearchField value={state.query} change={store.search} />
    </View>
  );
}

function End({ state }: { state: ContentState }) {
  const { palette, translate } = useAppearance();
  if (!state.loaded) return <LoadingBar />;
  return <Text style={{ color: palette.muted }}>{emptyText(state, translate)}</Text>;
}

type Line =
  | { is: 'group'; group: ContentGroup }
  | { is: 'section'; title: string }
  | { is: 'row'; row: ContentRow };

/** A group as the lines of one long list, so only those in sight are drawn. */
function groupLines(group: ContentGroup): Line[] {
  const head: Line = { is: 'group', group };
  if (!group.open) return [head];
  return [
    head,
    ...group.sections.flatMap(({ title, rows }): Line[] => {
      const lines = rows.map((row): Line => ({ is: 'row', row }));
      if (title === null) return lines;
      return [{ is: 'section', title }, ...lines];
    }),
  ];
}

function lineKey(line: Line): string {
  if (line.is === 'group') return line.group.kind;
  if (line.is === 'section') return `section/${line.title}`;
  return `${line.row.kind}/${line.row.ref}`;
}

function ListLine({ line, store }: { line: Line; store: ContentStore }) {
  const { palette } = useAppearance();
  if (line.is === 'group') {
    const { kind, title, open } = line.group;
    let arrow = 'expand_more';
    if (open) arrow = 'expand_less';
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={[styles.group, { borderColor: palette.line }]}
        onPress={() => store.toggleKind(kind)}
      >
        <Text style={[styles.groupTitle, { color: palette.text }]}>{title}</Text>
        <Icon name={arrow} color={palette.muted} />
      </Pressable>
    );
  }
  if (line.is === 'section') {
    return (
      <Text accessibilityRole="header" style={[styles.section, { color: palette.primary }]}>
        {line.title}
      </Text>
    );
  }
  const { ref, kind, name, detail } = line.row;
  return (
    <Pressable accessibilityRole="button" style={styles.row} onPress={() => store.open(ref, kind)}>
      <Text style={[styles.name, { color: palette.text }]}>{name}</Text>
      {detail !== null && <Text style={{ color: palette.muted }}>{detail}</Text>}
    </Pressable>
  );
}

/** The chosen entry, and what can be done with it. */
function Opened({
  opened,
  state,
  store,
  write,
}: {
  opened: OpenedEntry;
  state: ContentState;
  store: ContentStore;
  write: (form: OpenForm) => void;
}) {
  const { palette, t, translate } = useAppearance();
  const { kind, ref, name } = opened.summary;
  const ink = { color: palette.text };
  const copy = () => write({ kind, start: { mode: 'copy', ref } });

  if (state.confirming) {
    return (
      <>
        <Text style={[styles.name, ink]}>{t('authoring.deleteAsk', { name })}</Text>
        <View style={styles.answers}>
          <Button text={t('authoring.cancel')} onPress={store.keep} />
          <Delete press={store.remove} />
        </View>
      </>
    );
  }
  if (state.refused.length > 0) {
    return (
      <>
        <Text style={[styles.name, ink]}>{t('authoring.deleteRefused', { name })}</Text>
        {state.refused.map((reason) => (
          <Text key={reason} style={ink}>
            {reason}
          </Text>
        ))}
        <Button tone="filled" text={t('authoring.close')} onPress={store.keep} />
      </>
    );
  }
  return (
    <>
      <Text accessibilityRole="header" style={[styles.title, ink]}>
        {name}
      </Text>
      {isEditable(state, opened.summary) && (
        <View style={styles.actions}>
          <Button
            tone="filled"
            text={t('authoring.edit')}
            onPress={() => write({ kind, start: { mode: 'edit', ref } })}
          />
          <Button tone="outlined" text={t('authoring.copy')} onPress={copy} />
          <Delete press={store.askDelete} />
        </View>
      )}
      {!isEditable(state, opened.summary) && (
        <>
          <Button tone="filled" text={t('authoring.copy')} onPress={copy} />
          <Text style={{ color: palette.muted }}>{t('authoring.readOnly')}</Text>
        </>
      )}
      <EntryPreview preview={openedPreview(opened, translate)} />
    </>
  );
}

function Delete({ press }: { press: () => void }) {
  const { palette, t } = useAppearance();
  return (
    <Pressable accessibilityRole="button" style={styles.delete} onPress={press}>
      <Text style={[styles.deleteText, { color: palette.error }]}>{t('authoring.delete')}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { padding: 16 },
  top: { gap: 12, paddingBottom: 12 },
  title: { fontSize: 24 },
  sheetTitle: { fontSize: 18, fontWeight: '500' },
  group: { flexDirection: 'row', alignItems: 'center', minHeight: 52, borderTopWidth: 1 },
  groupTitle: { flex: 1, fontSize: 16, fontWeight: '500' },
  section: { fontSize: 14, fontWeight: '500', paddingTop: 8 },
  row: { minHeight: 48, justifyContent: 'center', paddingVertical: 6, paddingLeft: 12 },
  kind: { minHeight: 48, justifyContent: 'center' },
  name: { fontSize: 16 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  answers: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  delete: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 16 },
  deleteText: { fontSize: 14, fontWeight: '500' },
});
