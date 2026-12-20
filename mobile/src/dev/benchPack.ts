import type { PackFile, PackSpell } from '../../../shared/models/ContentPack';

export const BENCH_KEY = 'bench';

const FILLER = 'Filler text that gives a measured row a realistic size. '.repeat(8);

function benchSpell(index: number): PackSpell {
  return {
    key: `bench-spell-${index}`,
    name: `Bench Spell ${index}`,
    spellLevel: index % 10,
    school: 'evocation',
    castingTime: '1 action',
    spellRange: '60 feet',
    duration: 'Instantaneous',
    concentration: false,
    ritual: false,
    verbal: true,
    somatic: true,
    material: false,
    materialCostCp: 0,
    description: FILLER,
  };
}

/** A pack of invented spells, large enough to time an import and an export. */
export function benchPack(spells: number): string {
  const pack: PackFile = {
    format: 'ember-codex.pack',
    formatVersion: 1,
    source: {
      key: BENCH_KEY,
      name: 'Bench pack',
      version: '1.0.0',
      locale: 'en',
      license: null,
      attribution: null,
    },
    spells: Array.from({ length: spells }, (_, index) => benchSpell(index)),
  };
  return JSON.stringify(pack);
}
