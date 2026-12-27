import type { CharacterFeatureChoice } from '../models/Character';
import type { SheetData, SheetFeatureContent, SheetSpellContent } from '../models/Sheet';
import { conditionText } from '../i18n/vocabulary';
import type { Translate } from '../packs/diagnostics';
import { invocationPicks, picksOfCopy } from './invocationChoices';
import { plainProse, proseSections, type ProseSection } from './prose';
import { conditionName, join, shortRef } from './sheetText';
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
  const text = conditionText(ref, content?.description ?? '', t);
  return textInfo(conditionName(sheet, ref, t), text);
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
  const invocations = chosenInvocations(sheet, feature);
  if (invocations.length > 0) {
    return invocations.map((entry) => ({
      title: entry.name,
      sections: proseSections(entry.description),
    }));
  }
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

/** The chosen options, invocations and Metamagics, for the row scanned before
 *  expanding. */
export function chosenOptionNames(sheet: SheetData, feature: SheetFeatureContent): string {
  const names = chosenOptions(sheet, feature)?.map((option) => option.name) ?? [];
  const invocations = chosenInvocations(sheet, feature).map((entry) => entry.name);
  return join(...names, ...invocations, ...chosenMetamagics(sheet, feature));
}

/** The invocations picked for a feature, each with what it was taken for:
 *  "Agonizing Blast (Eldritch Blast)". */
function chosenInvocations(
  sheet: SheetData,
  feature: SheetFeatureContent,
): { name: string; description: string }[] {
  const picks = sheet.character.featureChoices.filter((pick) => pick.feature === feature.ref);
  return (sheet.invocations ?? []).flatMap((invocation) =>
    invocationPicks(picks, invocation.ref).map((_, at) => {
      const opened = invocation.opens
        .flatMap((choice) => picksOfCopy(picks, feature.ref, choice, at + 1))
        .map((pick) => pickedName(sheet, pick));
      let name = invocation.name;
      if (opened.length > 0) name = `${name} (${opened.join(', ')})`;
      return { name, description: invocation.description };
    }),
  );
}

function pickedName(sheet: SheetData, pick: CharacterFeatureChoice): string {
  const ref = String(Object.values(pick.payload)[0]);
  const named = [...sheet.spells, ...sheet.features].find((entry) => entry.ref === ref);
  return named?.name ?? shortRef(ref);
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
