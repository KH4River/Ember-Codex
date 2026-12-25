import type { SheetData, SheetFeatureContent, SheetSpellContent } from '../models/Sheet';
import type { Translate } from '../packs/diagnostics';
import { plainProse, proseSections, type ProseSection } from './prose';
import { conditionName, join } from './sheetText';
import { chosenOptions } from './sheetViews';

/** What a name opens. Draw `sections` when there are any, else `body`; with
 *  neither there is no text. */
export interface SheetInfo {
  name: string;
  body: string;
  sections: ProseSection[];
}

/** A chosen option's text under its name, or the feature's own with no title. */
export interface FeatureText {
  title: string | null;
  sections: ProseSection[];
}

export function textInfo(name: string, body: string | null): SheetInfo {
  return { name, body: plainProse(body ?? ''), sections: [] };
}

export function conditionInfo(sheet: SheetData, ref: string, t: Translate): SheetInfo {
  const content = sheet.conditionContent.find((entry) => entry.ref === ref);
  return textInfo(conditionName(sheet, ref, t), content?.description ?? null);
}

/** A spell keeps its sections ("At Higher Levels") apart. */
export function spellInfo(spell: SheetSpellContent): SheetInfo {
  return {
    name: spell.name,
    body: spell.description ?? '',
    sections: proseSections(spell.description),
  };
}

/** A feature whose prose lists every option is explained by the picked one. */
export function featureText(sheet: SheetData, feature: SheetFeatureContent): FeatureText[] {
  const chosen = chosenOptions(sheet, feature);
  if (chosen === null) {
    return [{ title: null, sections: proseSections(feature.description) }];
  }
  return chosen.map((option) => ({
    title: option.name,
    sections: proseSections(option.description),
  }));
}

/** The reading view of a feature: an option's name heads its own sections. */
export function featureInfo(sheet: SheetData, feature: SheetFeatureContent): SheetInfo {
  const sections = featureText(sheet, feature).flatMap((part) => {
    if (part.title === null) return part.sections;
    return [{ label: part.title, body: '' }, ...part.sections];
  });
  return { name: feature.name, body: feature.description ?? '', sections };
}

/** The row's second line: the feature it widens, then its chosen options. */
export function featureDetailLine(
  sheet: SheetData,
  feature: SheetFeatureContent,
  t: Translate,
): string {
  const widened = feature.expands;
  let expansion = '';
  if (widened !== undefined) {
    expansion = t({ key: 'sheet.expands', values: { name: widened.name } });
  }
  return join(expansion, chosenOptionNames(sheet, feature));
}

/** The chosen options and Metamagics, for the row scanned before expanding. */
export function chosenOptionNames(sheet: SheetData, feature: SheetFeatureContent): string {
  const names = chosenOptions(sheet, feature)?.map((option) => option.name) ?? [];
  return join(...names, ...chosenMetamagics(sheet, feature));
}

/** A Metamagic pick stores the option's ref in `valueText`, so the installed
 *  option supplies the name. */
function chosenMetamagics(sheet: SheetData, feature: SheetFeatureContent): string[] {
  const refs = new Set<string>();
  for (const pick of sheet.character.featureChoices) {
    if (pick.feature !== feature.ref) continue;
    if ('valueText' in pick.payload) refs.add(pick.payload.valueText);
  }
  return (sheet.metamagics ?? [])
    .filter((option) => refs.has(option.ref))
    .map((option) => option.name);
}
