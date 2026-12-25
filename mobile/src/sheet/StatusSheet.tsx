import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import {
  addCondition,
  endEffect,
  removeCondition,
  resetTurns,
} from '../../../shared/characters/sheetCombat';
import { endConcentration } from '../../../shared/characters/sheetConcentration';
import { finishTurn } from '../../../shared/characters/sheetRest';
import { conditionName, conditionTiming, effectTiming } from '../../../shared/characters/sheetText';
import { activeEffectSummary } from '../../../shared/characters/sheetEffectText';
import { conditionInfo, type SheetInfo } from '../../../shared/characters/sheetInfo';
import { concentrationTrack, offeredConditions } from '../../../shared/characters/sheetStatus';
import type { SheetData } from '../../../shared/models/Sheet';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import type { SheetStore } from '../../../shared/characters/sheetStore';
import { TextSheet } from './TextSheet';

interface Props {
  sheet: SheetData;
  store: SheetStore;
}

/** Everything that is active, and the turn counter. Each action takes effect
 *  at once. Adding a condition swaps the content for the list to pick from. */
export function StatusSheet({ sheet, store }: Props) {
  const [picking, setPicking] = useState(false);
  const [reading, setReading] = useState<SheetInfo | null>(null);
  if (reading !== null) {
    return <TextSheet info={reading} close={() => setReading(null)} />;
  }
  if (picking) {
    return <ConditionPicker sheet={sheet} store={store} done={() => setPicking(false)} />;
  }
  return (
    <>
      <Concentration sheet={sheet} store={store} />
      <Conditions sheet={sheet} store={store} add={() => setPicking(true)} read={setReading} />
      <Effects sheet={sheet} store={store} />
      <Turn sheet={sheet} store={store} />
    </>
  );
}

function Concentration({ sheet, store }: Props) {
  const { t, translate } = useAppearance();
  const held = sheet.concentration;
  const track = concentrationTrack(sheet, translate);
  return (
    <Section title={t('sheet.concentration')}>
      {held === null && <Empty text={t('mobile.noConcentration')} />}
      {held !== null && (
        <Row
          name={held.name}
          notes={[track?.left, held.note]}
          extra={track !== null && <Marks marks={track.marks} />}
        >
          <Button
            text={t('mobile.end')}
            label={t('mobile.endNamed', { name: held.name })}
            onPress={() => store.update((past) => endConcentration(past, translate, Date.now))}
          />
        </Row>
      )}
    </Section>
  );
}

/** One mark per round the concentration lasts, the spent ones hollow. */
function Marks({ marks }: { marks: { spent: boolean }[] }) {
  const { palette } = useAppearance();
  return (
    <View style={styles.marks} importantForAccessibility="no-hide-descendants">
      {marks.map((mark, index) => (
        <View
          key={index}
          style={[
            styles.mark,
            { borderColor: palette.primary },
            !mark.spent && { backgroundColor: palette.primary },
          ]}
        />
      ))}
    </View>
  );
}

function Conditions({
  sheet,
  store,
  add,
  read,
}: Props & { add: () => void; read: (info: SheetInfo) => void }) {
  const { palette, t, translate } = useAppearance();
  return (
    <Section title={t('sheet.conditions')}>
      {sheet.conditions.length === 0 && <Empty text={t('sheet.noCondition')} />}
      {sheet.conditions.map((entry) => {
        const name = conditionName(sheet, entry.condition, translate);
        return (
          <Row
            key={entry.condition}
            name={name}
            notes={[conditionTiming(entry, translate)]}
            press={() => read(conditionInfo(sheet, entry.condition, translate))}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('sheet.removeItem', { name })}
              style={styles.close}
              onPress={() => store.update((past) => removeCondition(past, entry.condition))}
            >
              <Icon name="close" color={palette.text} />
            </Pressable>
          </Row>
        );
      })}
      <View style={styles.add}>
        <Button text={t('mobile.addCondition')} onPress={add} />
      </View>
    </Section>
  );
}

function ConditionPicker({ sheet, store, done }: Props & { done: () => void }) {
  const { palette, t, translate } = useAppearance();
  const offered = offeredConditions(sheet);

  function pick(ref: string) {
    store.update((past) => addCondition(past, ref, translate, Date.now));
    done();
  }

  return (
    <Section title={t('mobile.addCondition')}>
      {offered.map((ref) => (
        <Pressable
          key={ref}
          accessibilityRole="button"
          style={styles.row}
          onPress={() => pick(ref)}
        >
          <Text style={[styles.name, { color: palette.text }]}>
            {conditionName(sheet, ref, translate)}
          </Text>
        </Pressable>
      ))}
      <View style={styles.add}>
        <Button text={t('sheet.cancel')} onPress={done} />
      </View>
    </Section>
  );
}

function Effects({ sheet, store }: Props) {
  const { t, translate } = useAppearance();
  return (
    <Section title={t('sheet.activeEffects')}>
      {sheet.activeEffects.length === 0 && <Empty text={t('sheet.noActiveEffect')} />}
      {sheet.activeEffects.map((effect) => (
        <Row
          key={effect.id}
          name={effect.name}
          badge={effect.concentration ? t('sheet.concentration') : undefined}
          notes={[
            effectTiming(effect, translate),
            activeEffectSummary(sheet, effect, translate),
            effect.note,
          ]}
        >
          <Button
            text={t('mobile.end')}
            label={t('mobile.endNamed', { name: effect.name })}
            onPress={() => store.update((past) => endEffect(past, effect.id, translate, Date.now))}
          />
        </Row>
      ))}
    </Section>
  );
}

function Turn({ sheet, store }: Props) {
  const { t, translate } = useAppearance();

  return (
    <Section title={t('sheet.turn')}>
      <Row name={t('sheet.turnNumber', { turn: sheet.combat.turn })}>
        <Button text={t('sheet.resetTurn')} onPress={() => store.update(resetTurns)} />
        <Button
          tone="filled"
          text={t('sheet.endTurn')}
          onPress={() => finishTurn(store, translate, Date.now)}
        />
      </Row>
    </Section>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const { palette } = useAppearance();
  return (
    <View>
      <Text accessibilityRole="header" style={[styles.title, { color: palette.muted }]}>
        {title}
      </Text>
      {children}
    </View>
  );
}

function Empty({ text }: { text: string }) {
  const { palette } = useAppearance();
  return <Text style={[styles.empty, { color: palette.muted }]}>{text}</Text>;
}

function Row({
  name,
  badge,
  notes = [],
  extra,
  press,
  children,
}: {
  name: string;
  badge?: string;
  notes?: (string | null | undefined)[];
  extra?: ReactNode;
  press?: () => void;
  children: ReactNode;
}) {
  const { palette } = useAppearance();
  // Wide enough for a short name at any text size; the buttons wrap instead.
  const nameWidth = 72 * useWindowDimensions().fontScale;
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole={press && 'button'}
        disabled={press === undefined}
        style={[styles.named, { minWidth: nameWidth }]}
        onPress={press}
      >
        <Text style={[styles.name, { color: palette.text }]}>{name}</Text>
        {badge !== undefined && (
          <Text
            style={[styles.badge, { backgroundColor: palette.selected, color: palette.onSelected }]}
          >
            {badge}
          </Text>
        )}
        {notes.filter(Boolean).map((note, index) => (
          <Text key={index} style={[styles.note, { color: palette.muted }]}>
            {note}
          </Text>
        ))}
        {extra}
      </Pressable>
      <View style={styles.buttons}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 12, fontWeight: '500', paddingBottom: 4 },
  empty: { fontSize: 14, paddingVertical: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48 },
  named: { flex: 1, minHeight: 48, justifyContent: 'center', paddingVertical: 4 },
  badge: {
    alignSelf: 'flex-start',
    fontSize: 12,
    paddingHorizontal: 8,
    borderRadius: 999,
    overflow: 'hidden',
  },
  marks: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, paddingTop: 4 },
  mark: { width: 8, height: 8, borderRadius: 4, borderWidth: 1 },
  name: { fontSize: 16 },
  note: { fontSize: 12, fontVariant: ['tabular-nums'] },
  buttons: {
    flexShrink: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 8,
  },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  /** Pulled out by the text button's padding and border, so its words line up
   *  with the section's. */
  add: { alignSelf: 'flex-start', marginLeft: -17 },
});
