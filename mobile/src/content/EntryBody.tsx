import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  menuGroups,
  menuText,
  rowGroups,
  type FormAdd,
  type FormBody,
  type FormPart,
  type FormRow,
  type RowStep,
} from '../../../shared/authoring/form';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { Dropdown } from '../ui/Dropdown';
import { Icon } from '../ui/Icon';
import { BottomSheet } from '../ui/Sheet';
import { useEditor } from './editor';
import { EntryField, EntryFields } from './EntryField';
import { LevelTable } from './LevelTable';

type ListPart = Extract<FormPart, { kind: 'list' }>;

/** A record: its fields, the parts it has, and the menu of those it could
 *  have. One part is open at a time. */
export function EntryBody({
  body,
  at,
  reveal,
}: {
  body: FormBody;
  /** Where the record is in the entry. */
  at: readonly RowStep[];
  /** Scrolls the page to a part just added. */
  reveal?: (y: number) => void;
}) {
  const { edit, open } = useEditor();
  const [openPart, setOpenPart] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);

  function add(part: FormAdd) {
    edit(part.edit);
    setOpenPart(part.key);
    setAdded(part.key);
    if (part.opens !== null) open([...at, part.opens]);
  }

  function toggle(key: string) {
    if (openPart === key) setOpenPart(null);
    else setOpenPart(key);
  }

  function placed(key: string, y: number) {
    if (key !== added) return;
    setAdded(null);
    reveal?.(y);
  }

  return (
    <>
      <EntryFields fields={body.fields} />
      {body.parts.map((part) => (
        <View key={part.key} onLayout={({ nativeEvent }) => placed(part.key, nativeEvent.layout.y)}>
          <Part
            part={part}
            at={at}
            open={openPart === part.key}
            toggle={() => toggle(part.key)}
          />
        </View>
      ))}
      <PartMenu body={body} add={add} />
    </>
  );
}

function Part({
  part,
  at,
  open,
  toggle,
}: {
  part: FormPart;
  at: readonly RowStep[];
  open: boolean;
  toggle: () => void;
}) {
  if (part.kind === 'field') {
    return (
      <View style={styles.single}>
        <View style={styles.wide}>
          <EntryField field={part.field} />
        </View>
        <Remove part={part} />
      </View>
    );
  }
  if (part.kind === 'list') {
    return (
      <Dropdown title={part.title} count={part.rows.length} open={open} toggle={toggle}>
        <Rows part={part} at={at} />
      </Dropdown>
    );
  }
  return (
    <Dropdown title={part.title} open={open} toggle={toggle} aside={<Remove part={part} />}>
      {part.kind === 'levels' && <LevelTable part={part} />}
      {part.kind === 'group' && (
        <View style={styles.group}>
          <EntryBody body={part.body()} at={at} />
        </View>
      )}
    </Dropdown>
  );
}

function Remove({ part: { title, remove } }: { part: FormPart }) {
  const { edit } = useEditor();
  if (remove === null) return null;
  return <Close name={title} press={() => edit(remove)} />;
}

function Close({ name, press }: { name: string; press: () => void }) {
  const { palette, t } = useAppearance();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('authoring.removeNamed', { name })}
      style={styles.close}
      onPress={press}
    >
      <Icon name="close" color={palette.muted} />
    </Pressable>
  );
}

/** A short row shows its fields; a titled one opens its own page. */
function Rows({ part, at }: { part: ListPart; at: readonly RowStep[] }) {
  const { palette } = useAppearance();
  const { edit, open } = useEditor();

  function add({ edit: change, opens }: FormAdd) {
    edit(change);
    if (opens !== null) open([...at, opens]);
  }

  return (
    <>
      {rowGroups(part.rows).map(({ heading, rows }) => (
        <View key={heading}>
          {heading !== null && (
            <Text accessibilityRole="header" style={[styles.heading, { color: palette.muted }]}>
              {heading}
            </Text>
          )}
          {rows.map((row) => {
            const inside = [...at, { part: part.key, row: row.key }];
            if (row.title !== null) {
              return <Record key={row.key} row={row} press={() => open(inside)} />;
            }
            return (
              <View key={row.key} style={[styles.row, { borderColor: palette.line }]}>
                <View style={styles.wide}>
                  <EntryBody body={row.body()} at={inside} />
                </View>
                <Close name={part.title} press={() => edit(row.remove)} />
              </View>
            );
          })}
        </View>
      ))}
      <View style={styles.adds}>
        {part.adds.map((added) => (
          <Button key={added.key} text={`+ ${added.label}`} onPress={() => add(added)} />
        ))}
      </View>
    </>
  );
}

function Record({ row, press }: { row: FormRow; press: () => void }) {
  const { palette } = useAppearance();
  return (
    <Pressable
      accessibilityRole="button"
      style={[styles.record, { borderColor: palette.line }]}
      onPress={press}
    >
      <View style={styles.names}>
        <Text style={[styles.title, { color: palette.text }]}>{row.title}</Text>
        {row.summary !== '' && <Text style={{ color: palette.muted }}>{row.summary}</Text>}
      </View>
      <Icon name="chevron_right" color={palette.muted} />
    </Pressable>
  );
}

/** The button that asks what else the record does, and its sheet. */
function PartMenu({ body, add }: { body: FormBody; add: (part: FormAdd) => void }) {
  const { palette, translate } = useAppearance();
  const [asking, setAsking] = useState(false);
  if (body.adds.length === 0) return null;
  const text = menuText(body, translate);
  return (
    <>
      <Button tone="outlined" text={`+ ${text}`} onPress={() => setAsking(true)} />
      <BottomSheet visible={asking} onClose={() => setAsking(false)}>
        <Text accessibilityRole="header" style={[styles.menuTitle, { color: palette.text }]}>
          {text}
        </Text>
        {menuGroups(body.adds).map((group) => (
          <View key={group.heading}>
            {group.heading !== null && (
              <Text style={[styles.heading, { color: palette.primary }]}>{group.heading}</Text>
            )}
            {group.adds.map((part) => (
              <Pressable
                key={part.key}
                accessibilityRole="button"
                style={[styles.record, { borderColor: palette.line }]}
                onPress={() => {
                  setAsking(false);
                  add(part);
                }}
              >
                <Text style={[styles.title, { color: palette.text }]}>{part.label}</Text>
              </Pressable>
            ))}
          </View>
        ))}
      </BottomSheet>
    </>
  );
}

const styles = StyleSheet.create({
  single: { flexDirection: 'row' },
  wide: { flex: 1, gap: 8 },
  group: { gap: 8 },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  heading: { fontSize: 12, fontWeight: '500', paddingTop: 8, paddingBottom: 4 },
  row: { flexDirection: 'row', borderTopWidth: 1, paddingVertical: 8 },
  record: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
    paddingVertical: 8,
    borderTopWidth: 1,
  },
  names: { flex: 1 },
  title: { fontSize: 16 },
  menuTitle: { fontSize: 18, fontWeight: '500' },
  adds: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
