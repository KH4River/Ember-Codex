import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { signed } from '../../../shared/characters/derive';
import { damageForStep } from '../../../shared/characters/sheetOutcomes';
import { restActionUsed } from '../../../shared/characters/sheetRest';
import { adjustResource, resourceMax } from '../../../shared/characters/sheetResources';
import { canAct } from '../../../shared/characters/sheetHp';
import { join } from '../../../shared/characters/sheetText';
import { actionText, resourceForAction } from '../../../shared/characters/sheetViews';
import type { ActionDetail, ActionStep, SheetData } from '../../../shared/models/Sheet';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import {
  actionSubtitle,
  reactionLabel,
  rowButtons,
  rowPress,
  type RowButtons,
} from '../../../shared/characters/sheetActions';
import type { RollFlow } from '../../../shared/characters/rollFlow';
import type { SpellCast } from '../../../shared/characters/sheetSpells';
import type { SheetStore } from '../../../shared/characters/sheetStore';

export type ShowText = (name: string, body: string | null) => void;
export type OpenCast = (cast: SpellCast, level: number) => void;
export type OpenDamage = (action: ActionDetail, steps: ActionStep[]) => void;

interface Props {
  sheet: SheetData;
  store: SheetStore;
  flow: RollFlow;
  action: ActionDetail;
  openCast: OpenCast;
  openDamage: OpenDamage;
}

/** One action: its name and reach, what it can roll, and the pool it spends.
 *  The rolls sit in two columns of one width, so they line up down the list. */
export function ActionRow({ showText, ...props }: Props & { showText: ShowText }) {
  const { palette, render } = useAppearance();
  const { sheet, action } = props;
  const name = render(action.name);
  // Wide enough for a long word at any text size; the buttons wrap instead.
  const nameWidth = 80 * useWindowDimensions().fontScale;
  return (
    <View style={[styles.row, { borderColor: palette.line }]}>
      <View style={styles.main}>
        <Pressable
          accessibilityRole="button"
          style={[styles.named, { minWidth: nameWidth }]}
          onPress={() => showText(name, actionText(sheet, action, render))}
        >
          <Text numberOfLines={2} style={[styles.name, { color: palette.text }]}>
            {name}
          </Text>
          <Subtitle sheet={sheet} action={action} />
        </Pressable>
        <Rolls {...props} />
      </View>
      <Pips {...props} />
    </View>
  );
}

function Subtitle({ sheet, action }: { sheet: SheetData; action: ActionDetail }) {
  const { palette, translate } = useAppearance();
  const line = actionSubtitle(sheet, action, translate, [
    'range',
    'source',
    'override',
    'attacks',
    'level',
  ]);
  return <Text style={[styles.sub, { color: palette.muted }]}>{line}</Text>;
}

/** To hit or the DC to beat in the first column, damage and Use in the second. */
function Rolls(props: Props) {
  // The columns grow with the text, so they keep one width at any text size.
  const scale = useWindowDimensions().fontScale;
  return (
    <View style={styles.rolls}>
      <View style={[styles.column, { width: 56 * scale }]}>
        <ToHit {...props} />
      </View>
      <View style={[styles.column, { width: 88 * scale }]}>
        <Damage {...props} />
        <Use {...props} />
      </View>
    </View>
  );
}

/** Rolls the action's first step, asking about the spell first when it must. */
function rollPrimary({ sheet, flow, action, openCast }: Props): void {
  const press = rowPress(sheet, action, flow.damageType(action.ref));
  if (press === null) return;
  if ('ask' in press) {
    openCast(press.ask.cast, press.ask.cast.spell.level);
    return;
  }
  flow.start(press.play);
}

function ToHit(props: Props) {
  const { palette, t, render } = useAppearance();
  const { hit, dc } = rowButtons(props.sheet, props.action);
  const name = render(props.action.name);
  return (
    <>
      {hit !== null && (
        <Button
          tone="tonal"
          text={signed(hit)}
          label={`${t('sheet.column.attack')}: ${name} ${signed(hit)}`}
          disabled={!canAct(props.sheet)}
          onPress={() => rollPrimary(props)}
        />
      )}
      {dc !== null && (
        <Text style={[styles.dc, { color: palette.text }]}>
          {join(t('sheet.dcOnly', { dc: dc.dc }), dc.ability)}
        </Text>
      )}
    </>
  );
}

/** One button however many damage rolls there are: with more than one it names
 *  them all and asks which. */
function Damage({ sheet, flow, action, openDamage }: Props) {
  const { t, render } = useAppearance();
  const { damage } = rowButtons(sheet, action);
  if (damage.length === 0) return null;
  const dice = damage.map(damageForStep);

  function press() {
    if (damage.length > 1) {
      openDamage(action, damage);
      return;
    }
    flow.damageRoll(action, damage[0]);
  }

  return (
    <Button
      tone="outlined"
      text={dice.join('\n')}
      label={`${t('sheet.column.damage')}: ${render(action.name)} ${dice.join(', ')}`}
      disabled={!canAct(sheet)}
      onPress={press}
    />
  );
}

function Use(props: Props) {
  const { sheet, flow, action } = props;
  const { t, render } = useAppearance();
  const { use } = rowButtons(sheet, action);
  const down = !canAct(sheet);
  const name = render(action.name);
  const roll = () => rollPrimary(props);
  return (
    <>
      {use === 'reaction' && (
        <Button
          tone="tonal"
          text={t(reactionLabel(action))}
          disabled={down || restActionUsed(sheet, action)}
          onPress={() => flow.reaction(action)}
        />
      )}
      {use === 'cast' && (
        <Button
          tone="tonal"
          text={t('sheet.cast')}
          label={t('mobile.castNamed', { name })}
          disabled={down}
          onPress={roll}
        />
      )}
      {(use === 'override' || use === 'primary') && (
        <UseButton
          use={use}
          name={name}
          disabled={down}
          run={{ override: () => flow.override(action), roll }}
        />
      )}
    </>
  );
}

function UseButton({
  use,
  name,
  disabled,
  run,
}: {
  use: Exclude<RowButtons['use'], 'reaction' | 'cast' | null>;
  name: string;
  disabled: boolean;
  run: { override: () => void; roll: () => void };
}) {
  const { t } = useAppearance();
  const presses = { override: run.override, primary: run.roll };
  return (
    <Button
      tone="tonal"
      text={t('sheet.use')}
      label={`${t('sheet.use')}: ${name}`}
      disabled={disabled}
      onPress={presses[use]}
    />
  );
}

/** One dot per use of the pool: tap a full one to spend, a spent one to regain. */
function Pips({ sheet, store, action }: Props) {
  const { palette, t } = useAppearance();
  const resource = resourceForAction(sheet, action);
  if (resource === null) return null;
  const max = resourceMax(sheet, resource) ?? 0;
  return (
    <View style={styles.pips}>
      {Array.from({ length: Math.max(0, max) }, (_, index) => {
        const used = index < resource.spent;
        let label = t('sheet.resource.spendOne', { name: resource.name });
        let change = 1;
        if (used) {
          label = t('sheet.resource.regainOne', { name: resource.name });
          change = -1;
        }
        return (
          <Pressable
            key={index}
            accessibilityRole="button"
            accessibilityLabel={label}
            disabled={!canAct(sheet)}
            style={styles.target}
            onPress={() => store.update((past) => adjustResource(past, resource.ref, change))}
          >
            <View
              style={[
                styles.pip,
                { borderColor: palette.line },
                used && { backgroundColor: palette.primary, borderColor: palette.primary },
              ]}
            />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { borderTopWidth: 1, paddingVertical: 4 },
  // At large text sizes the two columns take a line of their own.
  main: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  named: { flex: 1, minHeight: 56, justifyContent: 'center' },
  name: { fontSize: 14, fontWeight: '500' },
  sub: { fontSize: 12 },
  rolls: { flexDirection: 'row', alignItems: 'center', gap: 8, marginLeft: 'auto' },
  column: { gap: 8 },
  dc: { fontSize: 14, textAlign: 'center', fontVariant: ['tabular-nums'] },
  pips: { flexDirection: 'row', flexWrap: 'wrap' },
  target: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  pip: { width: 20, height: 20, borderRadius: 10, borderWidth: 2 },
});
