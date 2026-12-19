import { setDetails, setName, setPortrait } from '../../../shared/characters/creationChanges';
import {
  conditionRows,
  identityWith,
  languageRows,
  toggleCondition,
  toggleLanguage,
} from '../../../shared/characters/creationDetails';
import type { MessageKey } from '../../../shared/i18n/en';
import type { CharacterIdentity } from '../../../shared/models/Character';
import { useOneOpen } from '../sheet/useOneOpen';
import { useAppearance } from '../ui/appearance';
import { Dropdown } from '../ui/Dropdown';
import { PortraitField } from '../ui/PortraitField';
import { Hint, TextField, TickRow } from './parts';
import { Proficiencies } from './Proficiencies';
import type { StepProps } from './useCreation';

type Field = [keyof CharacterIdentity, MessageKey];

const IDENTITY: Field[] = [
  ['alignment', 'creation.details.alignment'],
  ['appearance', 'creation.details.appearance'],
];

const PERSONALITY: Field[] = [
  ['personalityTraits', 'creation.details.personality'],
  ['ideals', 'creation.details.ideals'],
  ['bonds', 'creation.details.bonds'],
  ['flaws', 'creation.details.flaws'],
];

const BACKSTORY: Field[] = [['backstory', 'creation.details.backstory']];

export function DetailsStep({ store, state }: StepProps) {
  const { t } = useAppearance();
  const group = useOneOpen('identity');
  return (
    <>
      <Dropdown title={t('creation.details.identity')} {...group('identity')}>
        <PortraitField
          src={state.character.image.src}
          save={(src) => store.edit(setPortrait(src))}
        />
        <TextField
          label={t('creation.summary.name')}
          value={state.character.name}
          change={(name) => store.edit(setName(name))}
        />
        <Fields store={store} state={state} fields={IDENTITY} />
      </Dropdown>
      <Dropdown title={t('mobile.personality')} {...group('personality')}>
        <Fields store={store} state={state} fields={PERSONALITY} />
      </Dropdown>
      <Dropdown title={t('creation.details.backstory')} {...group('backstory')}>
        <Fields store={store} state={state} fields={BACKSTORY} multiline />
      </Dropdown>
      <Languages store={store} state={state} group={group('languages')} />
      <Dropdown title={t('mobile.skillsTools')} {...group('skills')}>
        <Proficiencies store={store} state={state} />
      </Dropdown>
      <Conditions store={store} state={state} group={group('conditions')} />
    </>
  );
}

function Fields({
  store,
  state,
  fields,
  multiline,
}: StepProps & { fields: Field[]; multiline?: boolean }) {
  const { t } = useAppearance();
  const { identity } = state.character;
  return (
    <>
      {fields.map(([field, label]) => (
        <TextField
          key={field}
          label={t(label)}
          value={identity[field] ?? ''}
          multiline={multiline}
          change={(value) =>
            store.edit(setDetails({ identity: identityWith(identity, field, value) }))
          }
        />
      ))}
    </>
  );
}

function Languages({
  store,
  state,
  group,
}: StepProps & { group: { open: boolean; toggle: () => void } }) {
  const { t, translate } = useAppearance();
  const { languages } = state.character;
  const rows = languageRows(state.content.languages, languages, translate);

  function press(ref: string, checked: boolean) {
    const next = toggleLanguage(languages, ref, checked);
    if (next !== null) {
      store.edit(setDetails({ languages: next }));
    }
  }

  const chosen = rows.filter((row) => row.checked).map((row) => row.name);
  return (
    <Dropdown title={t('creation.details.languages')} note={chosen.join(', ')} {...group}>
      {rows.length === 0 && <Hint text={t('creation.details.noLanguages')} />}
      {rows.length > 0 && <Hint text={t('creation.details.languagesHint')} />}
      {rows.map((row) => (
        <TickRow
          key={row.ref}
          label={row.name}
          checked={row.checked}
          press={() => press(row.ref, !row.checked)}
        />
      ))}
    </Dropdown>
  );
}

function Conditions({
  store,
  state,
  group,
}: StepProps & { group: { open: boolean; toggle: () => void } }) {
  const { t, translate } = useAppearance();
  const { conditions } = state.character;
  const rows = conditionRows(state.content.conditions, conditions, translate);
  const chosen = rows.filter((row) => row.checked).map((row) => row.name);
  return (
    <Dropdown title={t('creation.details.conditions')} note={chosen.join(', ')} {...group}>
      {rows.length === 0 && <Hint text={t('creation.details.noConditions')} />}
      {rows.map((row) => (
        <TickRow
          key={row.ref}
          label={row.name}
          checked={row.checked}
          press={() =>
            store.edit(
              setDetails({ conditions: toggleCondition(conditions, row.ref, !row.checked) })
            )
          }
        />
      ))}
    </Dropdown>
  );
}
