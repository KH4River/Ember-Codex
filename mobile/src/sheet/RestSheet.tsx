import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { RollFlow } from '../../../shared/characters/rollFlow';
import { canChangePrepared } from '../../../shared/characters/preparedChange';
import { canAct } from '../../../shared/characters/sheetHp';
import { hitDicePool, type HitDiceSpend } from '../../../shared/characters/sheetHitDice';
import { usesText } from '../../../shared/characters/sheetResources';
import {
  restActions,
  restActionUsed,
  runRestAction,
} from '../../../shared/characters/sheetRest';
import type { SheetStore } from '../../../shared/characters/sheetStore';
import { actionText } from '../../../shared/characters/sheetViews';
import type { MessageKey } from '../../../shared/i18n/en';
import type { RestTrigger, SheetData } from '../../../shared/models/Sheet';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { Line, Stepper } from './parts';

/** A short rest asks how many hit dice to spend; a long rest only for a yes.
 *  Either one offers the features it can run. */
export function RestSheet({
  rest,
  sheet,
  store,
  flow,
  close,
  done,
}: {
  rest: 'short' | 'long';
  sheet: SheetData;
  store: SheetStore;
  flow: RollFlow;
  close: () => void;
  done: (message: MessageKey) => void;
}) {
  const { palette, t } = useAppearance();
  const [dice, setDice] = useState<HitDiceSpend>({});
  const short = rest === 'short';
  let trigger: RestTrigger = 'long_rest';
  if (short) trigger = 'short_rest';

  function confirm() {
    close();
    if (short) {
      flow.shortRest(dice);
      done('sheet.rest.shortDone');
    } else {
      flow.longRest();
      done('sheet.rest.longDone');
    }
  }

  return (
    <>
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
        {t(short ? 'sheet.shortRest' : 'sheet.longRest')}
      </Text>
      {short && <Text style={[styles.words, { color: palette.text }]}>{t('mobile.hitDiceToSpend')}</Text>}
      {short &&
        hitDicePool(sheet).map((row) => (
          <View key={row.sides} style={styles.dice}>
            <Text style={[styles.words, { color: palette.text }]}>
              d{row.sides} ({usesText(row.total, row.spent)})
            </Text>
            <Stepper
              value={dice[row.sides] ?? 0}
              min={0}
              max={row.left}
              change={(count) => setDice({ ...dice, [row.sides]: count })}
            />
          </View>
        ))}
      {!canAct(sheet) && <Text style={{ color: palette.muted }}>{t('sheet.rest.needHitPoint')}</Text>}
      {!short && <Text style={{ color: palette.muted }}>{t('mobile.longRestHint')}</Text>}
      {!short && canChangePrepared(sheet) && (
        <Text style={{ color: palette.muted }}>{t('prepared.afterRest')}</Text>
      )}
      <Features trigger={trigger} sheet={sheet} store={store} />
      <View style={styles.row}>
        <Button text={t('sheet.cancel')} onPress={close} />
        <Button tone="filled" text={t('mobile.rest')} disabled={!canAct(sheet)} onPress={confirm} />
      </View>
    </>
  );
}

function Features({
  trigger,
  sheet,
  store,
}: {
  trigger: RestTrigger;
  sheet: SheetData;
  store: SheetStore;
}) {
  const { palette, t, render } = useAppearance();
  const actions = restActions(sheet, trigger);
  if (actions.length === 0) return null;
  return (
    <View>
      <Text style={[styles.hint, { color: palette.muted }]}>{t('sheet.rest.features')}</Text>
      {actions.map((action) => {
        const used = restActionUsed(sheet, action);
        let text = t('sheet.use');
        if (used) text = t('mobile.used');
        return (
          <Line
            key={action.ref}
            name={render(action.name)}
            detail={actionText(sheet, action, render) ?? undefined}
          >
            <Button
              tone="tonal"
              text={text}
              label={`${text}: ${render(action.name)}`}
              disabled={used}
              onPress={() => store.update((past) => runRestAction(past, action))}
            />
          </Line>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 16, fontWeight: '500' },
  dice: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  words: { flex: 1, fontSize: 14 },
  hint: { fontSize: 12 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
});
