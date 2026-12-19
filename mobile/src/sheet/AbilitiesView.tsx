import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { deriveSheet, signed } from '../../../shared/characters/derive';
import type { RollFlow } from '../../../shared/characters/rollFlow';
import {
  abilityLayout,
  type AbilityBubble,
  type ProficiencyDot,
  type SaveCell,
  type SkillCell,
  type SkillGroup,
} from '../../../shared/characters/sheetAbilities';
import { extraSpeedText, senseText } from '../../../shared/characters/sheetText';
import { passiveRows } from '../../../shared/characters/sheetViews';
import type { SheetData } from '../../../shared/models/Sheet';
import { useAppearance } from '../ui/appearance';
import { Dropdown } from '../ui/Dropdown';
import { Line } from './parts';

/** The abilities as bubbles, then the saves, the skills under their ability and
 *  the passives. The three dropdowns open and close on their own. */
export function AbilitiesView({ sheet, flow }: { sheet: SheetData; flow: RollFlow }) {
  const { t, translate } = useAppearance();
  const derived = deriveSheet(sheet);
  const layout = abilityLayout(sheet, derived, translate);
  const [savesOpen, setSavesOpen] = useState(false);
  const [skillsOpen, setSkillsOpen] = useState(true);
  const [passivesOpen, setPassivesOpen] = useState(false);
  const passives = passiveRows(derived, translate);
  const speeds = extraSpeedText(derived, translate);
  const senses = senseText(derived, translate);
  const skillCount = layout.skillGroups.reduce((sum, group) => sum + group.skills.length, 0);
  return (
    <View style={styles.list}>
      <View style={styles.bubbles}>
        <View style={styles.bubbleRow}>
          {layout.bubbles.slice(0, 3).map((bubble) => (
            <Bubble key={bubble.ability} bubble={bubble} flow={flow} />
          ))}
        </View>
        <View style={styles.bubbleRow}>
          {layout.bubbles.slice(3).map((bubble) => (
            <Bubble key={bubble.ability} bubble={bubble} flow={flow} />
          ))}
        </View>
      </View>
      <Dropdown
        title={t('sheet.savingThrows')}
        count={6}
        open={savesOpen}
        toggle={() => setSavesOpen((past) => !past)}
      >
        <View style={styles.columns}>
          <SaveColumn cells={layout.saves.left} flow={flow} />
          <SaveColumn cells={layout.saves.right} flow={flow} />
        </View>
      </Dropdown>
      <Dropdown
        title={t('sheet.skills')}
        count={skillCount}
        open={skillsOpen}
        toggle={() => setSkillsOpen((past) => !past)}
      >
        {layout.skillGroups.map((group) => (
          <Skills key={group.ability} group={group} flow={flow} />
        ))}
      </Dropdown>
      <Dropdown
        title={t('sheet.passives')}
        count={passives.length}
        open={passivesOpen}
        toggle={() => setPassivesOpen((past) => !past)}
      >
        {passives.map((row) => (
          <Line key={row.ref} name={row.name} value={String(row.value)} accent={row.spotlight} />
        ))}
        {speeds !== '' && <Line name={t('sheet.speeds')} detail={speeds} />}
        {senses !== '' && <Line name={t('sheet.senses')} detail={senses} />}
      </Dropdown>
    </View>
  );
}

/** One ability: tapping it rolls the check. */
function Bubble({ bubble, flow }: { bubble: AbilityBubble; flow: RollFlow }) {
  const { palette, t } = useAppearance();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('mobile.rollCheck', { name: bubble.name })}
      style={[styles.bubble, { backgroundColor: palette.raised, borderColor: palette.line }]}
      onPress={() => flow.abilityCheck(bubble.ability)}
    >
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        style={[styles.bubbleName, { color: palette.muted }]}
      >
        {bubble.name.toUpperCase()}
      </Text>
      <Text style={[styles.modifier, { color: palette.primary }]}>{signed(bubble.modifier)}</Text>
      <View style={[styles.score, { backgroundColor: palette.surface, borderColor: palette.line }]}>
        <Text style={[styles.scoreText, { color: palette.text }]}>{bubble.score}</Text>
      </View>
    </Pressable>
  );
}

function SaveColumn({ cells, flow }: { cells: SaveCell[]; flow: RollFlow }) {
  return (
    <View style={styles.column}>
      {cells.map((cell) => (
        <Save key={cell.ability} cell={cell} flow={flow} />
      ))}
    </View>
  );
}

function Save({ cell, flow }: { cell: SaveCell; flow: RollFlow }) {
  const { palette, t } = useAppearance();
  let edge = palette.line;
  if (cell.dot === 'proficient') edge = palette.primary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('mobile.rollSave', { name: cell.name })}
      style={[styles.save, { backgroundColor: palette.raised, borderColor: edge }]}
      onPress={() => flow.savingThrow(cell.ability)}
    >
      <Dot dot={cell.dot} />
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        style={[styles.saveName, { color: palette.text }]}
      >
        {cell.name}
      </Text>
      <Text style={[styles.bonus, { color: palette.text }]}>{signed(cell.bonus)}</Text>
    </Pressable>
  );
}

/** An ability's skills under its name and modifier. */
function Skills({ group, flow }: { group: SkillGroup; flow: RollFlow }) {
  const { palette } = useAppearance();
  return (
    <View style={styles.group}>
      <View style={styles.groupHead}>
        <Text style={[styles.groupName, { color: palette.primary }]}>{group.name}</Text>
        <Text style={[styles.groupName, { color: palette.primary }]}>
          {signed(group.modifier)}
        </Text>
      </View>
      {group.skills.map((skill) => (
        <Skill key={skill.ref} skill={skill} flow={flow} />
      ))}
    </View>
  );
}

function Skill({ skill, flow }: { skill: SkillCell; flow: RollFlow }) {
  const { palette } = useAppearance();
  let label = skill.label;
  if (skill.dot !== 'none') label = `${skill.label}, ${skill.proficiencyHint}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[styles.skill, { borderColor: palette.line }]}
      onPress={() => flow.skillCheck(skill)}
    >
      <Dot dot={skill.dot} />
      <Text style={[styles.skillName, { color: palette.text }]}>{skill.label}</Text>
      <Text style={[styles.bonus, { color: palette.text }]}>{signed(skill.modifier)}</Text>
    </Pressable>
  );
}

/** A ring: filled when proficient, a ring around a dot for expertise. */
function Dot({ dot }: { dot: ProficiencyDot }) {
  const { palette } = useAppearance();
  let outer = palette.muted;
  let fill = 'transparent';
  if (dot !== 'none') outer = palette.primary;
  if (dot === 'proficient') fill = palette.primary;
  return (
    <View style={[styles.dotOuter, { borderColor: outer, backgroundColor: fill }]}>
      {dot === 'expertise' && <View style={[styles.dotInner, { backgroundColor: palette.primary }]} />}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { padding: 16, gap: 8 },
  bubbles: { gap: 8 },
  bubbleRow: { flexDirection: 'row', gap: 8 },
  bubble: {
    flex: 1,
    minHeight: 112,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: 4,
    paddingVertical: 8,
    borderWidth: 1,
    borderRadius: 16,
  },
  bubbleName: { fontSize: 11, letterSpacing: 0.6, maxWidth: '100%' },
  modifier: { fontSize: 30, fontWeight: '500', fontVariant: ['tabular-nums'] },
  score: {
    minWidth: 48,
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 2,
    borderWidth: 1,
    borderRadius: 999,
  },
  scoreText: { fontSize: 17, fontWeight: '500', fontVariant: ['tabular-nums'] },
  columns: { flexDirection: 'row', gap: 8 },
  column: { flex: 1, gap: 8 },
  save: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 999,
  },
  saveName: { flex: 1, fontSize: 14 },
  bonus: { fontSize: 15, fontWeight: '500', fontVariant: ['tabular-nums'] },
  group: { paddingTop: 4 },
  groupHead: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 },
  groupName: { fontSize: 15, fontWeight: '500' },
  skill: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderTopWidth: 1,
  },
  skillName: { flex: 1, fontSize: 15 },
  dotOuter: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotInner: { width: 8, height: 8, borderRadius: 4 },
});
