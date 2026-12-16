import { describe, expect, it } from 'vitest';

import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { SpeciesChoice, SpeciesDetail } from '../models/Character';
import { chooseSpecies, sizeName, speciesView } from './creationSpecies';

const t = (message: MessageRef): string => translate(EN, message);

const choices: SpeciesChoice[] = [
  { ref: 'pack/elf', name: 'Elf', variants: [{ ref: 'pack/high', name: 'High Elf' }] },
] as SpeciesChoice[];

const detail: SpeciesDetail = {
  ref: 'pack/elf',
  name: 'Elf',
  size: 'medium',
  speed: 30,
  languages: [{ ref: 'pack/elvish', name: 'Elvish' }],
  features: [
    {
      ref: 'pack/trance',
      name: 'Trance',
      description: '',
      level: null,
      grantedSpells: [{ spell: 'pack/light', name: 'Light', grantLevel: null, replaceable: false }],
    },
  ],
  variants: [
    {
      ref: 'pack/high',
      name: 'High Elf',
      kind: 'lineage',
      features: [
        {
          ref: 'pack/magic',
          name: 'Magic',
          description: '',
          level: null,
          grantedSpells: [{ spell: 'pack/mist', name: 'Mist', grantLevel: 3, replaceable: true }],
        },
      ],
    },
  ],
} as SpeciesDetail;

describe('creationSpecies', () => {
  it('drops the variant with the species', () => {
    expect(chooseSpecies('pack/elf')).toEqual({ species: 'pack/elf', variant: null });
  });

  it('lists the chosen species variants, languages and granted spells', () => {
    const view = speciesView(choices, 'pack/elf', 'pack/high', detail, t);

    expect(view.variants.map((entry) => entry.ref)).toEqual(['pack/high']);
    expect(view.variant?.name).toBe('High Elf');
    expect(view.languages).toEqual([{ ref: 'pack/elvish', name: 'Elvish' }]);
    expect(view.grantedSpells.map((grant) => [grant.name, grant.label])).toEqual([
      ['Light', t({ key: 'creation.species.innate' })],
      ['Mist', t({ key: 'creation.species.fromLevel', values: { level: 3 } })],
    ]);
  });

  it('is empty before the detail arrives', () => {
    const view = speciesView(choices, '', null, null, t);

    expect(view).toEqual({
      variants: [],
      variant: null,
      languages: [],
      grantedSpells: [],
    });
  });

  it('names the size', () => {
    expect(sizeName('medium', t)).toBe(t({ key: 'size.medium' }));
  });
});
