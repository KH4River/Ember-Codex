import { StyleSheet, Text, View } from 'react-native';

import { featureSections } from '../../../shared/characters/sheetFeatureSections';
import {
  featureDetailLine,
  featureInfo,
  type SheetInfo,
} from '../../../shared/characters/sheetInfo';
import { inventoryEntries } from '../../../shared/characters/sheetItems';
import { toolRows, trainingRows, type ToolRow } from '../../../shared/characters/sheetProfile';
import type { SheetStore } from '../../../shared/characters/sheetStore';
import { untrainedArmour } from '../../../shared/characters/sheetViews';
import type { SheetData } from '../../../shared/models/Sheet';
import { useAppearance, type Appearance } from '../ui/appearance';
import { Dropdown } from '../ui/Dropdown';
import { Line } from './parts';
import { useOneOpen } from './useOneOpen';
import { Pools } from './Uses';

/** The features by what grants them, those with limited uses first, then the
 *  proficiencies and training. */
export function FeaturesView({
  sheet,
  store,
  showInfo,
  rollTool,
}: {
  sheet: SheetData;
  store: SheetStore;
  showInfo: (info: SheetInfo) => void;
  rollTool: (tool: string) => void;
}) {
  const { palette, t, translate } = useAppearance();
  const { sections } = featureSections(sheet, translate);
  const training = trainingRows(sheet, translate);
  const tools = toolRows(sheet, translate);
  const untrained = untrainedArmour(sheet, inventoryEntries(sheet, translate));
  const group = useOneOpen(sections[0]?.label ?? null);

  return (
    <View style={styles.list}>
      {sections.length === 0 && (
        <Text style={{ color: palette.muted }}>{t('mobile.noFeatures')}</Text>
      )}
      {sections.map((section) => (
        <Dropdown
          key={`${section.kind}|${section.label}`}
          title={section.label}
          note={section.kindLabel}
          {...group(section.label)}
        >
          {section.entries.map(({ feature, pools }) => (
            <Line
              key={feature.ref}
              name={feature.name}
              detail={featureDetailLine(sheet, feature, translate)}
              value={levelBadge(feature.level, t)}
              press={() => showInfo(featureInfo(sheet, feature))}
            >
              {pools.length > 0 && <Pools pools={pools} store={store} />}
            </Line>
          ))}
        </Dropdown>
      ))}
      {untrained.length > 0 && (
        <Text style={{ color: palette.error }}>{t('sheet.untrainedArmour')}</Text>
      )}
      {(training.length > 0 || tools.length > 0) && (
        <Dropdown title={t('sheet.proficiencies')} count={0} {...group('training')}>
          {training.map((row) => (
            <Line key={row.label} name={row.label} detail={row.values.join(', ')} />
          ))}
          {tools.map((tool) => (
            <Tool key={tool.ref} tool={tool} roll={rollTool} />
          ))}
        </Dropdown>
      )}
    </View>
  );
}

/** A trained tool; one with an ability rolls when pressed. */
function Tool({ tool, roll }: { tool: ToolRow; roll: (tool: string) => void }) {
  const { t } = useAppearance();
  const detail = t('sheet.training.tools');
  if (!tool.canRoll) {
    return <Line name={tool.label} detail={detail} />;
  }
  return (
    <Line
      name={tool.label}
      detail={detail}
      label={t('sheet.tool.roll', { tool: tool.label })}
      press={() => roll(tool.ref)}
      accent
    />
  );
}

function levelBadge(level: number | null, t: Appearance['t']): string | undefined {
  if (level === null) return undefined;
  return t('sheet.level', { level });
}

const styles = StyleSheet.create({
  list: { padding: 16, gap: 8 },
});
