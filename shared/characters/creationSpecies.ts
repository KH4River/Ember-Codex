import type { MessageKey } from '../i18n/en';
import { languageLabel } from '../i18n/vocabulary';
import type {
  GrantedSpellChoice,
  SpeciesChoice,
  SpeciesDetail,
  SpeciesVariantDetail,
} from '../models/Character';
import type { SpeciesSize } from '../models/ContentPack';
import type { Translate } from './creationSources';

/** The size is a content code, not a word, so the catalogue names it. */
const SIZE_NAMES: Record<SpeciesSize, MessageKey> = {
  tiny: 'size.tiny',
  small: 'size.small',
  medium: 'size.medium',
  large: 'size.large',
  huge: 'size.huge',
  gargantuan: 'size.gargantuan',
};

export interface SpeciesSelection {
  species: string;
  variant: string | null;
}

export interface SpeciesView {
  variants: SpeciesChoice['variants'];
  variant: SpeciesVariantDetail | null;
  languages: { ref: string; name: string }[];
  grantedSpells: { spell: string; name: string; label: string; replaceable: boolean }[];
}

/** A new species has its own variants, so the old one goes. */
export function chooseSpecies(species: string): SpeciesSelection {
  return { species, variant: null };
}

export function sizeName(size: SpeciesSize, t: Translate): string {
  return t({ key: SIZE_NAMES[size] });
}

/** The detail arrives after a choice; until then only the variants show. */
export function speciesView(
  choices: readonly SpeciesChoice[],
  species: string,
  variant: string | null,
  detail: SpeciesDetail | null,
  t: Translate
): SpeciesView {
  const variants = choices.find((entry) => entry.ref === species)?.variants ?? [];
  if (detail === null) return { variants, variant: null, languages: [], grantedSpells: [] };

  const chosen = detail.variants.find((entry) => entry.ref === variant) ?? null;
  const features = [...detail.features, ...(chosen?.features ?? [])];
  return {
    variants,
    variant: chosen,
    languages: detail.languages.map((language) => ({
      ref: language.ref,
      name: languageLabel(language.ref, language.name, t),
    })),
    grantedSpells: features
      .flatMap((feature) => feature.grantedSpells)
      .map((grant) => ({
        spell: grant.spell,
        name: grant.name,
        label: grantLabel(grant, t),
        replaceable: grant.replaceable,
      })),
  };
}

/** A granted spell is either innate or arrives at a class level. */
function grantLabel(grant: GrantedSpellChoice, t: Translate): string {
  if (grant.grantLevel === null) return t({ key: 'creation.species.innate' });
  return t({ key: 'creation.species.fromLevel', values: { level: grant.grantLevel } });
}
