import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { signed } from '../../../shared/characters/derive';
import { damageForStep } from '../../../shared/characters/sheetOutcomes';
import { primaryStep } from '../../../shared/characters/sheetPlay';
import { restActionUsed } from '../../../shared/characters/sheetRest';
import { adjustResource, resourceMax } from '../../../shared/characters/sheetResources';
import { join, rangeText, SOURCE_LABELS } from '../../../shared/characters/sheetText';
import { actionOverrideFor, resourceForAction } from '../../../shared/characters/sheetViews';
import type { ActionDetail, SheetData } from '../../../shared/models/Sheet';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { actionText, rowButtons, type RowButtons } from './actionList';
import type { RollFlow } from './rollFlow';
import type { SpellCast } from './spellList';
import type { SheetStore } from './sheetStore';

export type ShowText = (name: string, body: string | null) => void;
export type OpenCast = (cast: SpellCast, level: number) => void;

interface Props {
  sheet: SheetData;
  store: SheetStore;
  flow: RollFlow;
  action: ActionDetail;
  openCast: OpenCast;
}

/** One action: its name and reach, what it can roll, and the pool it spends. */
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
        <Buttons {...props} />
      </View>
      <Pips {...props} />
    </View>
  );
}

function Subtitle({ sheet, action }: { sheet: SheetData; action: ActionDetail }) {
  const { palette, t, translate } = useAppearance();
  const parts = [
    rangeText(action, translate),
    t(SOURCE_LABELS[action.source]),
    actionOverrideFor(sheet, action)?.effect,
  ];
  if ((action.attacks ?? 1) > 1) {
    parts.push(t('sheet.attacksPerAction', { count: action.attacks ?? 1 }));
  }
  if (action.source === 'spell' && (action.slotLevel ?? 0) > 0) {
    parts.push(t('sheet.level', { level: action.slotLevel ?? 0 }));
  }
  return <Text style={[styles.sub, { color: palette.muted }]}>{join(...parts)}</Text>;
}

function Buttons({ sheet, flow, action, openCast }: Props) {
  const { palette, t, translate, render } = useAppearance();
  const { hit, dc, damage, use, cast } = rowButtons(sheet, action);
  const name = render(action.name);

  function roll() {
    if (cast !== null) {
      openCast(cast, cast.spell.level);
      return;
    }
    const play = primaryStep(action);
    if (play !== null) flow.start(play);
  }

  return (
    <View style={styles.buttons}>
      {hit !== null && (
        <Button
          tone="tonal"
          text={signed(hit)}
          label={`${t('sheet.column.attack')}: ${name} ${signed(hit)}`}
          onPress={roll}
        />
      )}
      {dc !== null && (
        <Text style={[styles.dc, { color: palette.text }]}>
          {join(t('sheet.dcOnly', { dc: dc.dc }), dc.ability)}
        </Text>
      )}
      {damage.map((step, index) => (
        <Button
          key={index}
          tone="outlined"
          text={damageForStep(step)}
          label={`${t('sheet.column.damage')}: ${name} ${damageForStep(step)}`}
          onPress={() => flow.damageRoll(action, step)}
        />
      ))}
      {use === 'reaction' && (
        <Button
          tone="tonal"
          text={reactionText(action, translate)}
          disabled={restActionUsed(sheet, action)}
          onPress={() => flow.reaction(action)}
        />
      )}
      {use === 'cast' && (
        <Button
          tone="tonal"
          text={t('sheet.cast')}
          label={t('mobile.castNamed', { name })}
          onPress={roll}
        />
      )}
      {(use === 'override' || use === 'primary') && (
        <UseButton use={use} name={name} run={{ override: () => flow.override(action), roll }} />
      )}
    </View>
  );
}

function UseButton({
  use,
  name,
  run,
}: {
  use: Exclude<RowButtons['use'], 'reaction' | 'cast' | null>;
  name: string;
  run: { override: () => void; roll: () => void };
}) {
  const { t } = useAppearance();
  const presses = { override: run.override, primary: run.roll };
  return (
    <Button
      tone="tonal"
      text={t('sheet.use')}
      label={`${t('sheet.use')}: ${name}`}
      onPress={presses[use]}
    />
  );
}

function reactionText(
  action: ActionDetail,
  t: ReturnType<typeof useAppearance>['translate']
): string {
  if (action.mitigation?.operation === 'half') return t({ key: 'sheet.reaction.half' });
  if (action.mitigation) return t({ key: 'sheet.reaction.reduce' });
  return t({ key: 'sheet.reaction.reroll' });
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
  main: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  named: { flex: 1, minHeight: 56, justifyContent: 'center' },
  name: { fontSize: 14, fontWeight: '500' },
  sub: { fontSize: 12 },
  buttons: {
    flexShrink: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 8,
  },
  dc: { fontSize: 14, fontVariant: ['tabular-nums'] },
  pips: { flexDirection: 'row', flexWrap: 'wrap' },
  target: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  pip: { width: 20, height: 20, borderRadius: 10, borderWidth: 2 },
});
