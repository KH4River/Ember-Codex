import { experienceImplied, parseExperience } from '../../../shared/characters/creationRules';
import { useAppearance } from '../ui/appearance';
import { Card, Heading, Hint, SwitchRow, TextField, TwoWay } from './parts';
import type { StepProps } from './useCreation';

export function RulesStep({ store, state }: StepProps) {
  const { t, translate } = useAppearance();
  const { rules } = state;
  return (
    <>
      <Card>
        <Heading text={t('creation.rules.leveling')} />
        <Hint text={t('creation.rules.levelingHint')} />
        <TwoWay
          options={[
            { value: 'xp', label: t('creation.rules.xp') },
            { value: 'milestone', label: t('creation.rules.milestone') },
          ]}
          value={rules.levelingType}
          choose={(levelingType) => store.patchRules({ levelingType })}
        />
        {rules.levelingType === 'xp' && (
          <>
            <TextField
              label={t('creation.rules.xpAmount')}
              value={String(rules.experiencePoints ?? 0)}
              change={(text) => {
                const experiencePoints = parseExperience(text);
                if (experiencePoints !== null) store.patchRules({ experiencePoints });
              }}
            />
            <Hint text={experienceImplied(rules.experiencePoints ?? 0, translate)} />
          </>
        )}
      </Card>
      <Card>
        <Heading text={t('creation.rules.hp')} />
        <Hint text={t('creation.rules.hpHint')} />
        <TwoWay
          options={[
            { value: 'fixed', label: t('creation.rules.fixed') },
            { value: 'rolled', label: t('creation.rules.rolled') },
          ]}
          value={rules.hpType}
          choose={(hpType) => store.patchRules({ hpType })}
        />
      </Card>
      <Card>
        <Heading text={t('creation.rules.multiclassing')} />
        <Hint text={t('creation.rules.multiclassingHint')} />
        <SwitchRow
          label={t('creation.rules.obeyMulticlass')}
          value={rules.obeyMulticlassRequirements}
          change={(obeyMulticlassRequirements) => store.patchRules({ obeyMulticlassRequirements })}
        />
      </Card>
      <Card>
        <Heading text={t('creation.rules.strict')} />
        <Hint text={t('creation.rules.strictHint')} />
        <SwitchRow
          label={t('creation.rules.blockSaving')}
          value={rules.strictRules}
          change={(strictRules) => store.patchRules({ strictRules })}
        />
      </Card>
    </>
  );
}
