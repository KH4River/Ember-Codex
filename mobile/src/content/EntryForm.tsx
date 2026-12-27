import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { contextMaker } from '../../../shared/authoring/context';
import {
  canStartFrom,
  createEntryForm,
  entryBody,
  fixedPack,
  formTitle,
  hasUnsaved,
  packOptions,
  tableOptions,
  type EntryForm as Form,
  type EntryFormState,
  type EntryStart,
  type SavedEntry,
} from '../../../shared/authoring/entryForm';
import {
  isLongList,
  openedRows,
  pathAround,
  type FormBody,
  type FormRow,
  type RowStep,
} from '../../../shared/authoring/form';
import { entryPreview } from '../../../shared/authoring/preview';
import type { ContentKind } from '../../../shared/models/Authoring';
import { database } from '../data/opSqlite';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { LoadingBar } from '../ui/LoadingBar';
import { PickField } from '../ui/Pick';
import { BottomSheet } from '../ui/Sheet';
import { EditorContext, type Editor } from './editor';
import { EntryBody } from './EntryBody';
import { EntryPreview } from './EntryPreview';
import { FormPage, FormShell } from './FormPage';
import { PackFields } from './PackFields';

interface Props {
  kind: ContentKind;
  start: EntryStart;
  close: () => void;
  /** Told the entry and the name of the pack that took it. */
  saved: (entry: SavedEntry, pack: string) => void;
}

/** The form of one entry, over the screen that asked for it. A record inside
 *  the entry opens as a page of its own. */
export function EntryForm({ kind, start, close, saved }: Props) {
  const { locale, t, translate } = useAppearance();
  const [form] = useState(() =>
    createEntryForm(database.api, kind, start, () => locale, translate)
  );
  const state = useSyncExternalStore(form.subscribe, form.state);
  const { draft, options, saving } = state;
  const [path, setPath] = useState<RowStep[]>([]);
  const [asking, setAsking] = useState<'leave' | 'remove' | null>(null);
  const makeContext = useMemo(() => {
    if (options === null) return null;
    return contextMaker(options, translate);
  }, [options, translate]);

  useEffect(() => {
    form.open();
  }, [form]);

  let body: FormBody | null = null;
  if (makeContext !== null) body = entryBody(kind, draft, makeContext(kind, draft));
  let opened: FormRow[] = [];
  if (body !== null) opened = openedRows(body, path);
  const pages = recordPages(opened, path);
  const page = pages[pages.length - 1];
  const title = formTitle(state, translate);

  const editor: Editor = {
    edit: form.edit,
    open: setPath,
    tables: tableOptions(state),
    sameTableAs: form.sameTableAs,
  };

  function goBack() {
    setPath(pathAround(opened, path));
  }

  function leave() {
    if (saving) return;
    if (hasUnsaved(state)) setAsking('leave');
    else close();
  }

  function back() {
    if (page === undefined) leave();
    else goBack();
  }

  function remove(row: FormRow) {
    setAsking(null);
    goBack();
    form.edit(row.remove);
  }

  function askToRemove(row: FormRow) {
    if (row.asks) setAsking('remove');
    else remove(row);
  }

  async function save() {
    const entry = await form.save();
    if (entry === null) return;
    saved(entry, form.state().savedIn ?? '');
    close();
  }

  let saveText = t('authoring.save');
  if (saving) saveText = t('authoring.saving');

  return (
    <EditorContext.Provider value={editor}>
      <FormShell back={back}>
        <FormPage
          title={title}
          hidden={page !== undefined}
          problems={state.problems}
          foot={
            <>
              <Button
                tone="outlined"
                disabled={saving}
                text={t('authoring.cancel')}
                onPress={leave}
              />
              <View style={styles.main}>
                <Button
                  tone="filled"
                  disabled={saving || body === null}
                  text={saveText}
                  onPress={save}
                />
              </View>
            </>
          }
        >
          {(reveal) => (
            <>
              {body === null && <LoadingBar />}
              {body !== null && (
                <>
                  <Target form={form} state={state} />
                  <EntryBody body={body} at={[]} reveal={reveal} />
                  {draft.name !== '' && <Reading state={state} body={body} />}
                </>
              )}
            </>
          )}
        </FormPage>
        {pages.map(({ row, at }, depth) => (
          <FormPage
            key={at.map((step) => `${step.part}/${step.row}`).join('/')}
            title={row.title ?? ''}
            above={[draft.name || title, ...titles(pages.slice(0, depth))]}
            hidden={depth < pages.length - 1}
            back={goBack}
            foot={
              <>
                <Button
                  tone="outlined"
                  text={t('authoring.remove')}
                  onPress={() => askToRemove(row)}
                />
                <View style={styles.main}>
                  <Button tone="filled" text={t('authoring.done')} onPress={goBack} />
                </View>
              </>
            }
          >
            {(reveal) => <EntryBody body={row.body()} at={at} reveal={reveal} />}
          </FormPage>
        ))}
        <Question
          visible={asking === 'leave'}
          text={t('authoring.leaveAsk')}
          keep={t('authoring.keepEditing')}
          go={t('authoring.leave')}
          onKeep={() => setAsking(null)}
          onGo={close}
        />
        {page !== undefined && (
          <Question
            visible={asking === 'remove'}
            text={t('authoring.removeAsk', { name: page.row.title ?? '' })}
            keep={t('authoring.keep')}
            go={t('authoring.remove')}
            onKeep={() => setAsking(null)}
            onGo={() => remove(page.row)}
          />
        )}
      </FormShell>
    </EditorContext.Provider>
  );
}

interface RecordPage {
  row: FormRow;
  at: RowStep[];
}

/** The open records that have a page: a short row shows in the one around it. */
function recordPages(opened: FormRow[], path: RowStep[]): RecordPage[] {
  return opened
    .map((row, index) => ({ row, at: path.slice(0, index + 1) }))
    .filter(({ row }) => row.title !== null);
}

function titles(pages: RecordPage[]): string[] {
  return pages.map(({ row }) => row.title ?? '');
}

/** Where the entry goes, and what it starts from. */
function Target({ form, state }: { form: Form; state: EntryFormState }) {
  const { palette, t, translate } = useAppearance();
  const pack = fixedPack(state, translate);
  const starts = [{ value: '', label: t('authoring.blank') }, ...state.starts];
  return (
    <>
      {pack !== null && (
        <Text style={{ color: palette.muted }}>{t('authoring.savedIn', { pack })}</Text>
      )}
      {pack === null && (
        <PickField
          label={t('authoring.saveIn')}
          value={state.pack ?? ''}
          options={packOptions(state, translate)}
          choose={form.choosePack}
        />
      )}
      {state.pack === null && (
        <View style={[styles.block, { borderColor: palette.line }]}>
          <PackFields details={state.newPack} change={form.nameNewPack} />
        </View>
      )}
      {canStartFrom(state) && (
        <PickField
          label={t('authoring.startFrom')}
          value={state.startedFrom}
          options={starts}
          searchable={isLongList({ options: starts })}
          choose={form.startFrom}
        />
      )}
    </>
  );
}

/** How the entry reads so far. */
function Reading({ state, body }: { state: EntryFormState; body: FormBody }) {
  const { palette, t } = useAppearance();
  const preview = entryPreview(state.draft, body);
  return (
    <View style={[styles.block, { borderColor: palette.line }]}>
      <Text style={{ color: palette.muted }}>{t('authoring.preview')}</Text>
      <Text style={[styles.name, { color: palette.text }]}>{preview.name}</Text>
      <EntryPreview preview={preview} />
    </View>
  );
}

/** Asks before something written is lost. */
function Question({
  visible,
  text,
  keep,
  go,
  onKeep,
  onGo,
}: {
  visible: boolean;
  text: string;
  keep: string;
  go: string;
  onKeep: () => void;
  onGo: () => void;
}) {
  const { palette } = useAppearance();
  return (
    <BottomSheet visible={visible} onClose={onKeep}>
      <Text style={[styles.question, { color: palette.text }]}>{text}</Text>
      <View style={styles.answers}>
        <Button text={go} onPress={onGo} />
        <Button tone="filled" text={keep} onPress={onKeep} />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  main: { flex: 1 },
  block: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 6 },
  name: { fontSize: 16, fontWeight: '500' },
  question: { fontSize: 16 },
  answers: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
});
