import type { ContentEntries, ContentKind } from '../models/Authoring';
import { newKey } from '../packs/copyEntry';
import type { Translate } from '../packs/diagnostics';

/** What an empty form of each kind starts from. */
const NEW_ENTRIES: { [K in ContentKind]: (t: Translate) => Omit<ContentEntries[K], 'key'> } = {
  item: () => ({ name: '', weight: 0, costCp: 0, requiresAttunement: false }),
  spell: (t) => ({
    name: '',
    spellLevel: 1,
    school: 'evocation',
    castingTime: t({ key: 'authoring.start.castingTime' }),
    spellRange: t({ key: 'authoring.start.range' }),
    duration: t({ key: 'authoring.start.duration' }),
    concentration: false,
    ritual: false,
    verbal: true,
    somatic: true,
    material: false,
    materialCostCp: 0,
  }),
  feat: () => ({ name: '', description: '', category: 'general' }),
  background: () => ({ name: '', abilities: [] }),
  species: () => ({ name: '', size: 'medium', speed: 30 }),
  subclass: () => ({ name: '', class: '', unlockLevel: 3 }),
  class: () => ({
    name: '',
    hitDie: 8,
    spellcastingAbility: null,
    castingProgression: 'none',
    slotRecovery: null,
  }),
  invocation: () => ({ name: '', description: '' }),
  metamagic: () => ({ name: '', cost: 1 }),
};

export function newEntry<K extends ContentKind>(kind: K, t: Translate): ContentEntries[K] {
  return { key: newKey(), ...NEW_ENTRIES[kind](t) } as ContentEntries[K];
}
