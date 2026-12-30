import { View } from 'react-native';

import { setDetails } from '../../../shared/characters/creationChanges';
import {
  toggleSkill,
  toggleTool,
  type ProficiencyGroup,
} from '../../../shared/characters/creationDetails';
import { ownedProficiencies } from '../../../shared/characters/creationPools';
import { stepProficiencies, type ProficiencyStep } from '../../../shared/characters/stepProficiencies';
import { useAppearance } from '../ui/appearance';
import { Heading, Hint, TickRow } from './parts';
import type { StepProps } from './useCreation';

/** The skills and tools one step grants or lets you choose. */
export function Proficiencies({ store, state, step }: StepProps & { step: ProficiencyStep }) {
  const { t, translate } = useAppearance();
  const { plan, skills, tools } = stepProficiencies(state, step, translate);
  const { character } = state;
  const owned = ownedProficiencies(state, character);

  function pressSkill(ref: string, checked: boolean) {
    const next = toggleSkill(plan, character.skills, ref, checked, owned.skills);
    if (next !== null) {
      store.edit(setDetails({ skills: next }));
    }
  }

  function pressTool(ref: string, checked: boolean) {
    const next = toggleTool(plan, character.tools, ref, checked, owned.tools);
    if (next !== null) {
      store.edit(setDetails({ tools: next }));
    }
  }

  return (
    <>
      <Group title={t('creation.details.skills')} group={skills} press={pressSkill} />
      <Group title={t('creation.details.tools')} group={tools} press={pressTool} />
    </>
  );
}

function Group({
  title,
  group,
  press,
}: {
  title: string;
  group: ProficiencyGroup;
  press: (ref: string, checked: boolean) => void;
}) {
  const { t } = useAppearance();
  if (group.granted.length === 0 && group.choice === null && group.other.length === 0) {
    return null;
  }
  return (
    <View>
      <Heading text={title} />
      {group.granted.length > 0 && <Hint text={t('creation.details.grantedHint')} />}
      {group.granted.map((row) => (
        <TickRow
          key={row.ref}
          label={row.name}
          checked={row.checked}
          disabled={row.disabled}
          press={() => press(row.ref, !row.checked)}
        />
      ))}
      {group.choice !== null && (
        <>
          <Hint
            text={t('creation.details.choose', {
              count: group.choice.choose,
              actual: group.choice.actual,
            })}
          />
          {group.choice.rows.map((row) => (
            <TickRow
              key={row.ref}
              label={row.name}
              checked={row.checked}
              disabled={row.disabled}
              press={() => press(row.ref, !row.checked)}
            />
          ))}
        </>
      )}
      {group.other.length > 0 && <Hint text={t('creation.details.notOffered')} />}
      {group.other.map((entry) => (
        <TickRow key={entry.ref} label={entry.name} checked press={() => press(entry.ref, false)} />
      ))}
    </View>
  );
}
