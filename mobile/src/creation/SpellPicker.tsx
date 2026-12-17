import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  spellStepView,
  toggleCantrip,
  togglePrepared,
  type SpellRow,
  type SpellStepInputs,
} from '../../../shared/characters/creationSpells';
import { applyStep } from '../../../shared/characters/creationStep';
import { proseSections } from '../../../shared/characters/prose';
import type { SpellSelection } from '../../../shared/characters/spells';
import { schoolLabel } from '../../../shared/i18n/vocabulary';
import type { SpellChoice } from '../../../shared/models/Character';
import { useOneOpen } from '../sheet/useOneOpen';
import { useAppearance } from '../ui/appearance';
import { Dropdown } from '../ui/Dropdown';
import { Icon } from '../ui/Icon';

/** The class's cantrips and prepared spells, one group per spell level, and the
 *  slots they are cast with. */
export function SpellPicker({
  change,
  ...inputs
}: SpellStepInputs & { change: (selection: SpellSelection) => void }) {
  const { palette, t, translate } = useAppearance();
  const [warning, setWarning] = useState<string | null>(null);
  const dropdown = useOneOpen(null);
  const view = spellStepView(inputs);
  const casts = view.plan.cantripCap > 0 || view.plan.maxSpellLevel > 0;

  function pressCantrip(row: SpellRow) {
    const result = toggleCantrip(inputs, row.spell.ref, !row.checked, translate);
    applyStep(result, setWarning, change);
  }

  function pressSpell(row: SpellRow) {
    const result = togglePrepared(inputs, row.spell.ref, !row.checked, translate);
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
            <Spell key={row.spell.ref} row={row} press={() => pressCantrip(row)} />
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
              count={group.rows.filter((row) => row.checked).length}
              {...dropdown(`level ${group.level}`)}
            >
              {group.rows.map((row) => (
                <Spell key={row.spell.ref} row={row} press={() => pressSpell(row)} />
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

function Spell({ row, press }: { row: SpellRow; press: () => void }) {
  const { palette, t } = useAppearance();
  const [expanded, setExpanded] = useState(false);
  let box = 'check_box_outline_blank';
  let ink = palette.muted;
  if (row.checked) {
    box = 'check_box';
    ink = palette.primary;
  }
  return (
    <View style={[styles.spell, { borderColor: palette.line }]}>
      <View style={styles.line}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: row.checked, disabled: row.disabled }}
          disabled={row.disabled}
          style={[styles.tick, row.disabled && styles.disabled]}
          onPress={press}
        >
          <Icon name={box} color={ink} />
          <View style={styles.words}>
            <Text style={[styles.name, { color: palette.text }]}>{row.spell.name}</Text>
            <Tags spell={row.spell} notInBook={row.notInBook} />
          </View>
        </Pressable>
        {row.spell.description !== null && (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            accessibilityLabel={t('creation.grants.explain', { name: row.spell.name })}
            style={styles.more}
            onPress={() => setExpanded(!expanded)}
          >
            <Icon name="info" color={palette.muted} />
          </Pressable>
        )}
      </View>
      {expanded &&
        proseSections(row.spell.description).map((section, index) => (
          <Text key={index} style={[styles.prose, { color: palette.text }]}>
            {section.label !== null && <Text style={styles.label}>{section.label}. </Text>}
            {section.body}
          </Text>
        ))}
    </View>
  );
}

function Tags({ spell, notInBook }: { spell: SpellChoice; notInBook: boolean }) {
  const { palette, t, translate } = useAppearance();
  const tags = [schoolLabel(spell.school, translate)];
  if (spell.concentration) {
    tags.push(t('creation.spells.concentration'));
  }
  if (spell.ritual) {
    tags.push(t('creation.spells.ritual'));
  }
  if (spell.components !== '') {
    tags.push(spell.components);
  }
  if (notInBook) {
    tags.push(t('creation.spells.notInBookTag'));
  }
  return <Text style={[styles.tags, { color: palette.muted }]}>{tags.join(' · ')}</Text>;
}

const styles = StyleSheet.create({
  list: { gap: 8 },
  heading: { fontSize: 14, fontWeight: '500', paddingTop: 4 },
  spell: { borderTopWidth: 1 },
  line: { flexDirection: 'row', alignItems: 'center' },
  tick: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  disabled: { opacity: 0.4 },
  words: { flex: 1, paddingVertical: 4 },
  name: { fontSize: 15 },
  tags: { fontSize: 13 },
  more: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  prose: { paddingBottom: 8 },
  label: { fontWeight: '500' },
});
