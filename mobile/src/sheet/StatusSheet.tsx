import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import {
  addCondition,
  endEffect,
  endTurn,
  removeCondition,
  resetTurns,
} from '../../../shared/characters/sheetCombat';
import { endConcentration } from '../../../shared/characters/sheetConcentration';
import { spentAfter } from '../../../shared/characters/sheetRest';
import {
  conditionLabel,
  conditionTiming,
  effectTiming,
} from '../../../shared/characters/sheetText';
import type { SheetData } from '../../../shared/models/Sheet';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import type { SheetStore } from '../../../shared/characters/sheetStore';

interface Props {
  sheet: SheetData;
  store: SheetStore;
}

/** Everything that is active, and the turn counter. Each action takes effect
 *  at once. Adding a condition swaps the content for the list to pick from. */
export function StatusSheet({ sheet, store }: Props) {
  const [picking, setPicking] = useState(false);
  if (picking) {
    return <ConditionPicker sheet={sheet} store={store} done={() => setPicking(false)} />;
  }
  return (
    <>
      <Concentration sheet={sheet} store={store} />
      <Conditions sheet={sheet} store={store} add={() => setPicking(true)} />
      <Effects sheet={sheet} store={store} />
      <Turn sheet={sheet} store={store} />
    </>
  );
}

function Concentration({ sheet, store }: Props) {
  const { t, translate } = useAppearance();
  const held = sheet.concentration;
  return (
    <Section title={t('sheet.concentration')}>
      {held === null && <Empty text={t('mobile.noConcentration')} />}
      {held !== null && (
        <Row name={held.name}>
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

function Conditions({ sheet, store, add }: Props & { add: () => void }) {
  const { palette, t, translate } = useAppearance();
  return (
    <Section title={t('sheet.conditions')}>
      {sheet.conditions.length === 0 && <Empty text={t('sheet.noCondition')} />}
      {sheet.conditions.map((entry) => {
        const name = conditionLabel(entry.condition, translate);
        return (
          <Row key={entry.condition} name={name} note={conditionTiming(entry, translate)}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('mobile.removeNamed', { name })}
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
  const applied = new Set(sheet.conditions.map((entry) => entry.condition));
  const offered = sheet.conditionContent.filter((entry) => !applied.has(entry.ref));

  function pick(ref: string) {
    store.update((past) => addCondition(past, ref));
    done();
  }

  return (
    <Section title={t('mobile.addCondition')}>
      {offered.map((entry) => (
        <Pressable
          key={entry.ref}
          accessibilityRole="button"
          style={styles.row}
          onPress={() => pick(entry.ref)}
        >
          <Text style={[styles.name, { color: palette.text }]}>
            {conditionLabel(entry.ref, translate)}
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
        <Row key={effect.id} name={effect.name} note={effectTiming(effect, translate)}>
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

  function end() {
    store.update((past) => endTurn(past, translate, Date.now));
    store.spend(spentAfter('endTurn', store.state().spent));
  }

  return (
    <Section title={t('sheet.turn')}>
      <Row name={t('sheet.turnNumber', { turn: sheet.combat.turn })}>
        <Button text={t('sheet.resetTurn')} onPress={() => store.update(resetTurns)} />
        <Button tone="filled" text={t('sheet.endTurn')} onPress={end} />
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

function Row({ name, note, children }: { name: string; note?: string; children: ReactNode }) {
  const { palette } = useAppearance();
  // Wide enough for a short name at any text size; the buttons wrap instead.
  const nameWidth = 72 * useWindowDimensions().fontScale;
  return (
    <View style={styles.row}>
      <View style={[styles.named, { minWidth: nameWidth }]}>
        <Text style={[styles.name, { color: palette.text }]}>{name}</Text>
        {note !== undefined && <Text style={[styles.note, { color: palette.muted }]}>{note}</Text>}
      </View>
      <View style={styles.buttons}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 12, fontWeight: '500', paddingBottom: 4 },
  empty: { fontSize: 14, paddingVertical: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48 },
  named: { flex: 1, paddingVertical: 4 },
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
