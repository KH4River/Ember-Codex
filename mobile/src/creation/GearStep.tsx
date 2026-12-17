import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { setEquipment } from '../../../shared/characters/creationChanges';
import {
  applyEquipment,
  ATTUNEMENT_CAP,
  equipmentView,
  selectPackage,
  setAttuned,
  setEquipped,
  stepItem,
  togglePackageChoice,
  type CarriedRow,
  type EquipmentInputs,
  type EquipmentMemory,
  type EquipmentResult,
  type EquipmentView,
  type PackageRow,
} from '../../../shared/characters/creationEquipment';
import { STEP_LABELS, type CreationPosition } from '../../../shared/characters/creationSteps';
import { backgroundPackages, classPackages } from '../../../shared/characters/equipment';
import type { StartingEquipmentDetail } from '../../../shared/models/Character';
import { ItemForm } from '../items/ItemForm';
import { useOneOpen } from '../sheet/useOneOpen';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { Dropdown } from '../ui/Dropdown';
import { OptionRow } from '../ui/Pick';
import { Card, Heading, Hint, SwitchRow, TickRow } from './parts';
import type { StepProps } from './useCreation';

interface Presses {
  inputs: EquipmentInputs;
  view: EquipmentView;
  apply: (result: EquipmentResult) => void;
}

/** Starting packages, what is carried and worn, and anything bought on top. */
export function GearStep({
  store,
  state,
  go,
}: StepProps & { go: (position: CreationPosition) => void }) {
  const { palette, t, translate } = useAppearance();
  const [memory, setMemory] = useState<EquipmentMemory>({ picks: {}, warning: null });
  const [query, setQuery] = useState('');
  const [making, setMaking] = useState(false);
  const group = useOneOpen('packages');
  const { character, content } = state;
  if (character.classes.length === 0) {
    return (
      <>
        <Hint text={t('mobile.needsClass')} />
        <Button tone="outlined" text={t(STEP_LABELS.class)} onPress={() => go('class')} />
      </>
    );
  }
  const inputs: EquipmentInputs = {
    content,
    classPackages: classPackages(content, character),
    backgroundPackages: backgroundPackages(content, character),
    items: character.items,
    goldCp: character.goldCp,
    startingOptions: character.startingOptions,
    purchases: character.purchases,
    allowCustomEquipment: state.rules.allowCustomEquipment,
    picks: memory.picks,
  };
  const view = equipmentView(inputs, query, translate);

  function apply(result: EquipmentResult) {
    const next = applyEquipment(memory, result);
    setMemory(next.memory);
    if (next.change !== null) {
      store.edit(setEquipment(next.change));
    }
  }

  const presses = { inputs, view, apply };
  let toChoose: string | undefined;
  if (view.missingLabel !== '') {
    toChoose = t('mobile.toChoose');
  }
  return (
    <>
      {memory.warning !== null && (
        <Text accessibilityRole="alert" style={{ color: palette.error }}>
          {memory.warning}
        </Text>
      )}
      <Dropdown
        title={t('creation.equipment.startingPackages')}
        note={toChoose}
        {...group('packages')}
      >
        <Packages {...presses} />
      </Dropdown>
      <Carried
        {...presses}
        title={t('mobile.carried')}
        rows={view.carried.filter((row) => !row.equipped)}
        group={group('carried')}
      />
      <Carried
        {...presses}
        title={t('creation.equipment.equipped')}
        rows={view.carried.filter((row) => row.equipped)}
        group={group('equipped')}
      />
      <Card>
        <View style={styles.line}>
          <Text style={[styles.name, { color: palette.text }]}>{t('mobile.moneyLeft')}</Text>
          <Text style={[styles.number, { color: palette.text }]}>{view.gold}</Text>
        </View>
        <Hint
          text={t('creation.equipment.attunedCount', {
            attuned: view.attunedCount,
            cap: ATTUNEMENT_CAP,
          })}
        />
      </Card>
      {!view.manualFallback && (
        <SwitchRow
          label={t('creation.equipment.allowCustom')}
          value={view.customAllowed}
          change={(allowCustomEquipment) => store.patchRules({ allowCustomEquipment })}
        />
      )}
      {!view.customAllowed && <Hint text={t('creation.equipment.customOffHint')} />}
      {view.customAllowed && <AddItems {...presses} query={query} search={setQuery} />}
      <Button tone="outlined" text={t('homebrew.newItem')} onPress={() => setMaking(true)} />
      {making && (
        <ItemForm
          close={() => setMaking(false)}
          created={(item) => store.addCreatedItem(item.ref)}
        />
      )}
    </>
  );
}

function Packages(presses: Presses) {
  const { t } = useAppearance();
  const { view } = presses;
  if (view.manualFallback) {
    return <Hint text={t('creation.equipment.manualFallback')} />;
  }
  return (
    <View style={styles.body}>
      <Hint text={t('creation.equipment.packageHint')} />
      <Owner
        {...presses}
        title={t('creation.equipment.class')}
        kind="class"
        packages={view.classPackages}
      />
      <Owner
        {...presses}
        title={t('creation.equipment.background')}
        kind="background"
        packages={view.backgroundPackages}
      />
      {view.missingLabel !== '' && (
        <Hint text={t('creation.equipment.stillToChoose', { packages: view.missingLabel })} />
      )}
    </View>
  );
}

/** One owner's packages, the chosen one's own picks under it. */
function Owner({
  inputs,
  view,
  apply,
  title,
  kind,
  packages,
}: Presses & {
  title: string;
  kind: StartingEquipmentDetail['ownerKind'];
  packages: PackageRow[];
}) {
  const { t, translate } = useAppearance();

  function toggle(pkg: string, entryNo: number, ref: string, checked: boolean) {
    apply(togglePackageChoice(inputs, pkg, entryNo, ref, checked, translate));
  }

  return (
    <View accessibilityRole="radiogroup">
      <Heading text={title} />
      {packages.map((pkg) => (
        <View key={pkg.ref}>
          <OptionRow
            label={pkg.name}
            hint={`${pkg.contents} · ${t('creation.equipment.money', { money: pkg.money })}`}
            selected={pkg.selected}
            onPress={() => apply(selectPackage(inputs, kind, pkg.ref))}
          />
          {view.choices
            .filter((choice) => choice.pkg === pkg.ref)
            .map((choice) => (
              <View key={choice.key} style={styles.picks}>
                <Hint
                  text={t('creation.equipment.chooseFrom', {
                    package: choice.packageName,
                    quantity: choice.quantity,
                  })}
                />
                {choice.options.map((option) => (
                  <TickRow
                    key={option.ref}
                    label={option.name}
                    checked={option.checked}
                    press={() => toggle(choice.pkg, choice.entryNo, option.ref, !option.checked)}
                  />
                ))}
              </View>
            ))}
        </View>
      ))}
    </View>
  );
}

function Carried({
  inputs,
  apply,
  title,
  rows,
  group,
}: Presses & { title: string; rows: CarriedRow[]; group: { open: boolean; toggle: () => void } }) {
  const { palette, t, translate } = useAppearance();
  return (
    <Dropdown title={title} count={rows.length} {...group}>
      {rows.length === 0 && <Hint text={t('mobile.noItems')} />}
      {rows.map((row) => (
        <View key={row.ref} style={[styles.item, { borderColor: palette.line }]}>
          <View style={styles.line}>
            <Text style={[styles.name, { color: palette.text }]}>{row.name}</Text>
            <Button
              tone="outlined"
              text="−"
              label={`${t('mobile.less')}: ${row.name}`}
              onPress={() => apply(stepItem(inputs, row.ref, -1, translate))}
            />
            <Text style={[styles.number, { color: palette.text }]}>{row.quantity}</Text>
            <Button
              tone="outlined"
              text="+"
              label={`${t('mobile.more')}: ${row.name}`}
              onPress={() => apply(stepItem(inputs, row.ref, 1, translate))}
            />
          </View>
          <SwitchRow
            label={t('creation.equipment.equipped')}
            value={row.equipped}
            change={(equipped) => apply(setEquipped(inputs, row.ref, equipped))}
          />
          {row.attunable && (
            <SwitchRow
              label={t('creation.equipment.attuned')}
              value={row.attuned}
              change={(attuned) => apply(setAttuned(inputs, row.ref, attuned, translate))}
            />
          )}
        </View>
      ))}
    </Dropdown>
  );
}

/** The list is long, so it shows once something is typed. */
function AddItems({
  inputs,
  view,
  apply,
  query,
  search,
}: Presses & { query: string; search: (query: string) => void }) {
  const { palette, t, translate } = useAppearance();
  const searching = query.trim() !== '';
  let found = view.items;
  if (!searching) {
    found = [];
  }
  return (
    <View>
      <TextInput
        accessibilityLabel={t('creation.equipment.searchLabel')}
        placeholder={t('creation.equipment.search')}
        placeholderTextColor={palette.muted}
        cursorColor={palette.primary}
        selectionHandleColor={palette.primary}
        style={[styles.field, { color: palette.text, borderColor: palette.line }]}
        value={query}
        onChangeText={search}
      />
      {searching && found.length === 0 && (
        <Hint text={t('creation.equipment.noMatches', { filter: query })} />
      )}
      {found.map((item) => (
        <View key={item.ref} style={styles.line}>
          <View style={styles.words}>
            <Text style={{ color: palette.text }}>{item.name}</Text>
            <Hint text={item.price} />
          </View>
          <Text style={[styles.number, { color: palette.text }]}>{item.quantity}</Text>
          <Button
            tone="outlined"
            text="+"
            label={`${t('mobile.more')}: ${item.name}`}
            onPress={() => apply(stepItem(inputs, item.ref, 1, translate))}
          />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: 8 },
  picks: { paddingLeft: 24 },
  item: { borderTopWidth: 1, paddingVertical: 4 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48 },
  name: { flex: 1, fontSize: 16 },
  words: { flex: 1 },
  number: { fontSize: 16, fontWeight: '500', fontVariant: ['tabular-nums'] },
  field: { minHeight: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 16 },
});
