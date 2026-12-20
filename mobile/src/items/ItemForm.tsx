import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { itemPreview, itemSummary } from '../../../shared/characters/homebrewList';
import { itemFields, type ItemEntry, type ItemFields } from '../../../shared/characters/itemFields';
import { createItemForm } from '../../../shared/characters/itemForm';
import type { CreatedItem, ItemFormOptions } from '../../../shared/models/CustomItem';
import { SwitchRow } from '../creation/parts';
import { database } from '../data/opSqlite';
import { Line } from '../sheet/parts';
import { useOneOpen } from '../sheet/useOneOpen';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { Dropdown } from '../ui/Dropdown';
import { Icon } from '../ui/Icon';
import { LoadingBar } from '../ui/LoadingBar';
import { useReducedMotion } from '../ui/useReducedMotion';
import { EntryPage, Section, type EntryList } from './EntryPage';
import { Adds, Field, Fields, type Edit } from './fields';

/** The effect or action whose page is open. */
interface Page {
  list: EntryList;
  key: string;
}

interface Props {
  close: () => void;
  created: (item: CreatedItem) => void;
}

/** The item form over the screen that asked for it. */
export function ItemForm({ close, created }: Props) {
  const { palette, locale, t, translate } = useAppearance();
  const { top, bottom } = useSafeAreaInsets();
  const [form] = useState(() =>
    createItemForm({ create: (input) => database.api.createCustomItem(input, locale) })
  );
  const { draft, full, problems, saving } = useSyncExternalStore(form.subscribe, form.state);
  const [options, setOptions] = useState<ItemFormOptions | null>(null);
  const [page, setPage] = useState<Page | null>(null);
  // Kept here so that coming back from a page finds the same dropdown open.
  const group = useOneOpen('');
  let animation: 'slide' | 'none' = 'slide';
  if (useReducedMotion()) animation = 'none';

  useEffect(() => {
    database.api.listItemFormOptions().then(setOptions);
  }, []);

  let fields: ItemFields | null = null;
  if (options !== null) fields = itemFields(draft, full, options, translate);
  let entry: ItemEntry | undefined;
  if (page !== null) entry = fields?.[page.list].find((each) => each.key === page.key);

  async function save() {
    const item = await form.save();
    if (item === null) return;
    created(item);
    close();
  }

  function back() {
    if (page !== null) {
      setPage(null);
      return;
    }
    if (!saving) close();
  }

  let title = t('homebrew.itemForm.title');
  if (page?.list === 'effects' && entry !== undefined) {
    title = t('mobile.itemEffect', { name: entry.title });
  }
  if (page?.list === 'actions' && entry !== undefined) {
    title = t('mobile.itemAction', { name: entry.title });
  }

  return (
    <Modal
      animationType={animation}
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={back}
    >
      <KeyboardAvoidingView
        behavior="padding"
        style={[
          styles.page,
          { backgroundColor: palette.surface, paddingTop: top, paddingBottom: bottom },
        ]}
      >
        <View style={styles.head}>
          {page !== null && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('mobile.done')}
              style={styles.back}
              onPress={back}
            >
              <Icon name="arrow_back" color={palette.text} />
            </Pressable>
          )}
          <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
            {title}
          </Text>
        </View>
        {fields === null && <LoadingBar />}
        {fields !== null && entry === undefined && (
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <Item
              fields={fields}
              full={full}
              setFull={form.setFull}
              edit={form.update}
              open={setPage}
              group={group}
            />
            <Preview draft={draft} />
          </ScrollView>
        )}
        {page !== null && entry !== undefined && (
          <ScrollView
            key={page.key}
            contentContainerStyle={styles.body}
            keyboardShouldPersistTaps="handled"
          >
            <EntryPage list={page.list} entry={entry} edit={form.update} />
          </ScrollView>
        )}
        {/* Beside the save button, where a refused save is seen. */}
        {entry === undefined &&
          problems.map((problem) => (
            <Text
              key={problem}
              accessibilityRole="alert"
              style={[styles.problem, { color: palette.error }]}
            >
              {problem}
            </Text>
          ))}
        <View style={[styles.foot, { borderColor: palette.line }]}>
          {entry === undefined && (
            <>
              <Button
                tone="outlined"
                disabled={saving}
                text={t('homebrew.itemForm.cancel')}
                onPress={close}
              />
              <View style={styles.main}>
                <Button
                  tone="filled"
                  disabled={saving || fields === null}
                  text={t('homebrew.itemForm.save')}
                  onPress={save}
                />
              </View>
            </>
          )}
          {entry !== undefined && (
            <>
              <Button
                tone="outlined"
                text={t('homebrew.itemForm.remove')}
                onPress={() => {
                  setPage(null);
                  form.update(entry.remove);
                }}
              />
              <View style={styles.main}>
                <Button tone="filled" text={t('mobile.done')} onPress={back} />
              </View>
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Item({
  fields,
  full,
  setFull,
  edit,
  open,
  group,
}: {
  fields: ItemFields;
  full: boolean;
  setFull: (full: boolean) => void;
  edit: Edit;
  open: (page: Page) => void;
  group: ReturnType<typeof useOneOpen>;
}) {
  const { t } = useAppearance();
  return (
    <>
      <Fields fields={fields.basics} edit={edit} />
      <Fields fields={fields.flags} edit={edit} />
      {[fields.weapon, fields.armour].map((block) => (
        <View key={block.toggle.label} style={styles.block}>
          <Field field={block.toggle} edit={edit} />
          <Fields fields={block.fields} edit={edit} />
        </View>
      ))}
      <SwitchRow label={t('homebrew.itemForm.full')} value={full} change={setFull} />
      <Dropdown
        title={t('homebrew.itemForm.damageModifiers')}
        note={String(fields.damage.count)}
        {...group('damage')}
      >
        <Section section={fields.damage} titled={false} edit={edit} />
      </Dropdown>
      <Entries
        list="effects"
        title={t('homebrew.itemForm.effects')}
        entries={fields.effects}
        group={group('effects')}
        open={open}
      >
        <Adds adds={[fields.addEffect]} edit={edit} />
      </Entries>
      <Entries
        list="actions"
        title={t('homebrew.itemForm.actions')}
        entries={fields.actions}
        group={group('actions')}
        open={open}
      >
        <Adds adds={[fields.addAction]} edit={edit} />
      </Entries>
    </>
  );
}

/** Effects and actions are short rows; each opens its own page. */
function Entries({
  list,
  title,
  entries,
  group,
  open,
  children,
}: {
  list: EntryList;
  title: string;
  entries: ItemEntry[];
  group: { open: boolean; toggle: () => void };
  open: (page: Page) => void;
  children: React.ReactNode;
}) {
  const { palette } = useAppearance();
  return (
    <Dropdown title={title} note={String(entries.length)} {...group}>
      {entries.map((entry) => (
        <Line
          key={entry.key}
          name={entry.title}
          detail={entry.summary}
          press={() => open({ list, key: entry.key })}
        >
          <Icon name="chevron_right" color={palette.muted} />
        </Line>
      ))}
      {children}
    </Dropdown>
  );
}

function Preview({ draft }: { draft: Parameters<typeof itemPreview>[0] }) {
  const { palette, t, translate } = useAppearance();
  if (draft.name === '') return null;
  const preview = itemPreview(draft, translate);
  const summary = itemSummary(draft, translate);
  return (
    <View style={[styles.preview, { borderColor: palette.primary }]}>
      <Text style={{ color: palette.muted }}>{t('homebrew.preview')}</Text>
      <Text style={[styles.name, { color: palette.text }]}>{preview.name}</Text>
      <Text style={{ color: palette.muted }}>{preview.kind}</Text>
      {summary !== '' && <Text style={{ color: palette.muted }}>{summary}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingHorizontal: 16 },
  back: { width: 48, height: 48, marginLeft: -12, justifyContent: 'center', paddingLeft: 12 },
  title: { flex: 1, fontSize: 22 },
  body: { padding: 16, gap: 8 },
  block: { gap: 8 },
  preview: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 2 },
  name: { fontSize: 16, fontWeight: '500' },
  foot: { flexDirection: 'row', gap: 8, padding: 12, borderTopWidth: 1 },
  main: { flex: 1 },
  problem: { paddingHorizontal: 16, paddingVertical: 4 },
});
