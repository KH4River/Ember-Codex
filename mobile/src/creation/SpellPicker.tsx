import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import {
  spellStepView,
  toggleSpell,
  type SpellRow,
  type SpellStepInputs,
} from '../../../shared/characters/creationSpells';
import { applyStep } from '../../../shared/characters/creationStep';
import type { SpellSelection } from '../../../shared/characters/spells';
import { useOneOpen } from '../sheet/useOneOpen';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { Dropdown } from '../ui/Dropdown';
import { SpellLine } from './SpellLine';
import { SpellSearch } from './SpellSearch';

/** The class's cantrips and prepared spells, one group per spell level, and the
 *  slots they are cast with. */
export function SpellPicker({
  change,
  ...inputs
}: SpellStepInputs & { change: (selection: SpellSelection) => void }) {
  const { palette, t, translate } = useAppearance();
  const [warning, setWarning] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const dropdown = useOneOpen(null);
  const view = spellStepView(inputs);
  const casts = view.plan.cantripCap > 0 || view.plan.maxSpellLevel > 0;

  function press(row: SpellRow) {
    const result = toggleSpell(inputs, row.spell, !row.checked, translate);
    applyStep(result, setWarning, change);
  }

  return (
    <View style={styles.list}>
      {view.granted.length > 0 && (
        <>
          <Text style={[styles.heading, { color: palette.text }]}>
            {t('creation.spells.granted')}
          </Text>
          {view.granted.map((grant) => (
            <Text key={grant.spell} style={{ color: palette.text }}>
              {grant.name}
              {grant.replaceable && ` · ${t('creation.species.replaceable')}`}
            </Text>
          ))}
        </>
      )}
      {!casts && view.granted.length === 0 && (
        <Text style={{ color: palette.muted }}>
          {t('creation.spells.none', { level: inputs.level })}
        </Text>
      )}
      {warning !== null && (
        <Text accessibilityRole="alert" style={{ color: palette.error }}>
          {warning}
        </Text>
      )}
      {casts && (
        <Button tone="outlined" text={t('mobile.searchAll')} onPress={() => setSearching(true)} />
      )}
      {searching && (
        <SpellSearch
          inputs={inputs}
          warning={warning}
          press={press}
          done={() => setSearching(false)}
        />
      )}
      {view.plan.cantripCap > 0 && (
        <Dropdown
          title={t('creation.spells.cantripsTitle')}
          note={t('creation.spells.count', {
            actual: view.cantripCount,
            cap: view.plan.cantripCap,
          })}
          {...dropdown('cantrips')}
        >
          {view.cantrips.length === 0 && (
            <Text style={{ color: palette.muted }}>{t('creation.spells.noCantrips')}</Text>
          )}
          {view.cantrips.map((row) => (
            <SpellLine key={row.spell.ref} row={row} press={() => press(row)} />
          ))}
        </Dropdown>
      )}
      {view.plan.maxSpellLevel > 0 && (
        <>
          {view.plan.spellbook && (
            <Dropdown
              title={t('creation.spells.bookTitle')}
              count={view.book.length}
              {...dropdown('book')}
            >
              {view.book.length === 0 && (
                <Text style={{ color: palette.muted }}>
                  {t('creation.spells.bookEmpty', { class: inputs.classChoice.name })}
                </Text>
              )}
              {view.book.map((spell) => (
                <Text key={spell.ref} style={{ color: palette.text }}>
                  {spell.name} · {t('creation.featureChoices.level', { level: spell.level })}
                </Text>
              ))}
            </Dropdown>
          )}
          <Text style={[styles.heading, { color: palette.text }]}>
            {t('creation.spells.preparedTitle')} ·{' '}
            {t('creation.spells.count', {
              actual: view.preparedCount,
              cap: view.plan.preparedCap,
            })}
          </Text>
          {view.groups.length === 0 && (
            <Text style={{ color: palette.muted }}>{t('creation.spells.noPrepared')}</Text>
          )}
          {view.groups.map((group) => (
            <Dropdown
              key={group.level}
              title={t('creation.featureChoices.level', { level: group.level })}
              note={t('creation.spells.count', {
                actual: group.rows.filter((row) => row.checked).length,
                cap: view.plan.preparedCap,
              })}
              {...dropdown(`level ${group.level}`)}
            >
              {group.rows.map((row) => (
                <SpellLine key={row.spell.ref} row={row} press={() => press(row)} />
              ))}
            </Dropdown>
          ))}
          <Text style={[styles.heading, { color: palette.text }]}>
            {t('creation.spells.slotsTitle')}
          </Text>
          {view.plan.slots.map((slot) => (
            <Text key={slot.slotLevel} style={{ color: palette.muted }}>
              {t('creation.spells.slot', { level: slot.slotLevel, count: slot.count })}
            </Text>
          ))}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 8 },
  heading: { fontSize: 14, fontWeight: '500', paddingTop: 4 },
});
