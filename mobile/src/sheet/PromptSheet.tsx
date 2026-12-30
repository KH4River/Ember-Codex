import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { RollMode } from '../../../shared/characters/advantage';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { effectsWithSkill, modeWithSkill, type Prompt } from '../../../shared/characters/rollFlow';
import { RollSheet } from './RollSheet';

const MODES: RollMode[] = ['disadvantage', 'normal', 'advantage'];

type Of<K extends Prompt['kind']> = Extract<Prompt, { kind: K }>;

/** Draws whatever the roll is waiting for. The way out is always on the left. */
export function PromptSheet({
  prompt,
  cancel,
  settled,
}: {
  prompt: Prompt;
  cancel: () => void;
  /** The result's dice have stopped, or its card is gone. */
  settled: () => void;
}) {
  switch (prompt.kind) {
    case 'replace':
      return <Replace prompt={prompt} cancel={cancel} />;
    case 'onSelf':
      return <OnSelf prompt={prompt} cancel={cancel} />;
    case 'damageType':
      return <DamageType prompt={prompt} cancel={cancel} />;
    case 'worked':
      return <Worked prompt={prompt} />;
    case 'mode':
      return <Mode key={prompt.label} prompt={prompt} cancel={cancel} />;
    case 'concentrationSave':
      return <ConcentrationSave prompt={prompt} cancel={cancel} />;
    case 'result':
      return <RollSheet card={prompt.card} close={cancel} onSettled={settled} />;
    case 'logged':
      return <Logged prompt={prompt} close={cancel} />;
  }
}

function Replace({ prompt, cancel }: { prompt: Of<'replace'>; cancel: () => void }) {
  const { t } = useAppearance();
  return (
    <>
      <Line>{t('sheet.replaceConcentration', { action: prompt.name, name: prompt.held })}</Line>
      <Actions cancel={cancel}>
        <Button tone="filled" text={t('sheet.replace')} onPress={prompt.confirm} />
      </Actions>
    </>
  );
}

function OnSelf({ prompt, cancel }: { prompt: Of<'onSelf'>; cancel: () => void }) {
  const { t } = useAppearance();
  return (
    <>
      <Title>{t('advantage.onSelf.title')}</Title>
      <Line>{prompt.name}</Line>
      <Actions cancel={cancel}>
        <Button
          tone="outlined"
          text={t('advantage.onSelf.no')}
          onPress={() => prompt.choose(false)}
        />
        <Button
          tone="filled"
          text={t('advantage.onSelf.yes')}
          onPress={() => prompt.choose(true)}
        />
      </Actions>
    </>
  );
}

function DamageType({ prompt, cancel }: { prompt: Of<'damageType'>; cancel: () => void }) {
  const { t } = useAppearance();
  return (
    <>
      <Title>{t('sheet.metamagic.damageType')}</Title>
      <Line>{prompt.name}</Line>
      {prompt.types.map(({ type, label }) => (
        <Button key={type} tone="outlined" text={label} onPress={() => prompt.choose(type)} />
      ))}
      <Button text={t('sheet.cancel')} onPress={cancel} />
    </>
  );
}

/** Asked until it is answered: the dice are rolled and only the cost is open. */
function Worked({ prompt }: { prompt: Of<'worked'> }) {
  const { t } = useAppearance();
  return (
    <>
      <Title>{t('sheet.worked.title')}</Title>
      <Line>{`${prompt.name}. ${t('sheet.worked.body', { cost: prompt.cost })}`}</Line>
      <View style={styles.actions}>
        <Button
          tone="outlined"
          text={t('sheet.worked.no')}
          onPress={() => prompt.choose(false)}
        />
        <Button tone="filled" text={t('sheet.worked.yes')} onPress={() => prompt.choose(true)} />
      </View>
    </>
  );
}

function Mode({ prompt, cancel }: { prompt: Of<'mode'>; cancel: () => void }) {
  const { palette, t, translate } = useAppearance();
  const [skill, setSkill] = useState(prompt.preselected);
  const [mode, setMode] = useState(() => modeWithSkill(prompt, prompt.preselected));
  function pick(next: string | null) {
    setSkill(next);
    setMode(modeWithSkill(prompt, next));
  }
  const effects = effectsWithSkill(prompt, skill);
  return (
    <>
      <Title>{prompt.label}</Title>
      <View accessibilityRole="radiogroup" style={[styles.modes, { borderColor: palette.line }]}>
        {MODES.map((each) => {
          const chosen = each === mode;
          return (
            <Pressable
              key={each}
              accessibilityRole="radio"
              accessibilityState={{ checked: chosen }}
              style={[styles.mode, chosen && { backgroundColor: palette.selected }]}
              onPress={() => setMode(each)}
            >
              <Text
                style={[
                  styles.modeText,
                  { color: palette.text },
                  chosen && { color: palette.onSelected },
                ]}
              >
                {t(`advantage.mode.${each}`)}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {prompt.skills.length > 0 && <Skills skills={prompt.skills} chosen={skill} pick={pick} />}
      {effects.map((note, index) => (
        <Line key={index}>{translate(note)}</Line>
      ))}
      {effects.length === 0 && (
        <Line>{t('advantage.prompt.ask', { kind: t(`advantage.kind.${prompt.rollKind}`) })}</Line>
      )}
      <Actions cancel={cancel}>
        <Button tone="filled" text={t('advantage.roll')} onPress={() => prompt.choose(mode, skill)} />
      </Actions>
    </>
  );
}

/** The skill a tool check also uses, "No skill" first. */
function Skills({
  skills,
  chosen,
  pick,
}: {
  skills: Of<'mode'>['skills'];
  chosen: string | null;
  pick: (skill: string | null) => void;
}) {
  const { palette, t } = useAppearance();
  const options = [{ ref: null, label: t('sheet.tool.noSkill') }, ...skills];
  return (
    <>
      <Line>{t('sheet.tool.withSkill')}</Line>
      <View accessibilityRole="radiogroup" style={styles.skills}>
        {options.map(({ ref, label }) => {
          const checked = ref === chosen;
          return (
            <Pressable
              key={ref ?? 'none'}
              accessibilityRole="radio"
              accessibilityState={{ checked }}
              style={[
                styles.skill,
                { borderColor: palette.line },
                checked && { backgroundColor: palette.selected },
              ]}
              onPress={() => pick(ref)}
            >
              <Text
                style={[
                  styles.modeText,
                  { color: palette.text },
                  checked && { color: palette.onSelected },
                ]}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </>
  );
}

function ConcentrationSave({
  prompt,
  cancel,
}: {
  prompt: Of<'concentrationSave'>;
  cancel: () => void;
}) {
  const { t } = useAppearance();
  return (
    <>
      <Line>{t('sheet.concentrationSavePrompt', { dc: prompt.dc })}</Line>
      <Actions cancel={cancel}>
        <Button tone="filled" text={t('sheet.rollConcentrationSave')} onPress={prompt.roll} />
      </Actions>
    </>
  );
}

function Logged({ prompt, close }: { prompt: Of<'logged'>; close: () => void }) {
  const { t } = useAppearance();
  return (
    <>
      {prompt.entries.map((entry, index) => (
        <Title key={index}>{entry.label}</Title>
      ))}
      <Button text={t('sheet.close')} onPress={close} />
    </>
  );
}

function Title({ children }: { children: ReactNode }) {
  const { palette } = useAppearance();
  return (
    <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
      {children}
    </Text>
  );
}

function Line({ children }: { children: ReactNode }) {
  const { palette } = useAppearance();
  return <Text style={[styles.line, { color: palette.muted }]}>{children}</Text>;
}

function Actions({ cancel, children }: { cancel: () => void; children: ReactNode }) {
  const { t } = useAppearance();
  return (
    <View style={styles.actions}>
      <Button text={t('sheet.cancel')} onPress={cancel} />
      <View style={styles.confirm}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 16, fontWeight: '500' },
  line: { fontSize: 14 },
  modes: { flexDirection: 'row', borderWidth: 1, borderRadius: 999, overflow: 'hidden' },
  mode: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  modeText: { fontSize: 14, textAlign: 'center' },
  skills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  skill: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderWidth: 1,
    borderRadius: 999,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  confirm: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
