import { emptyCharacter } from '../characters/emptyCharacter';
import { text } from '../i18n/messages';
import type {
  ActionDetail,
  ActionStep,
  ConcentrationState,
  SheetData,
  SheetEffect,
  SheetFeatureContent,
  SheetSpellContent,
} from '../models/Sheet';

export const step = (overrides: Partial<ActionStep> = {}): ActionStep => ({
  kind: 'attack',
  label: [],
  ability: 'CHA',
  proficiency: 'weapon',
  bonus: 0,
  damageBonus: 0,
  dc: null,
  damage: [],
  dice: null,
  note: null,
  duration: null,
  condition: null,
  effect: null,
  concentration: false,
  resource: null,
  amount: null,
  ...overrides,
});

export const action = (overrides: Partial<ActionDetail> = {}): ActionDetail => ({
  ref: 'test/fate-bolt',
  key: 'fate-bolt',
  name: text('Fate Bolt'),
  source: 'content',
  group: 'feature',
  activation: 'action',
  note: null,
  ownerKind: 'feature',
  owner: 'test/oracle',
  costs: [],
  steps: [],
  ...overrides,
});

export const spell = (overrides: Partial<SheetSpellContent> = {}): SheetSpellContent => ({
  ref: 'test/spell',
  name: 'Spell',
  level: 1,
  school: 'evocation',
  ritual: false,
  concentration: false,
  castingTime: '1 action',
  range: '60 feet',
  duration: 'Instantaneous',
  durationRounds: null,
  components: 'V, S',
  description: null,
  classRef: 'test/mage',
  prepared: false,
  inSpellbook: false,
  granted: false,
  attack: null,
  save: null,
  damage: [],
  damageTypeChoices: [],
  heal: null,
  scaling: [],
  ...overrides,
});

/** A spell that both rolls damage and opens a concentration window: the row
 *  the Cast button used to roll without ever starting the effect. */
export const damagingConcentration = (): { spell: SheetSpellContent; cast: ActionDetail } => ({
  spell: spell({
    ref: 'test/moonbeam',
    name: 'Moonbeam',
    classRef: 'test/mage',
    concentration: true,
    durationRounds: 10,
  }),
  cast: action({
    ref: 'spell:test/moonbeam:test/mage',
    name: text('Moonbeam'),
    source: 'spell',
    ownerKind: 'spell',
    owner: 'test/moonbeam',
    slotLevel: 1,
    slotPool: 'spellcasting',
    costs: [
      {
        kind: 'spell_slot',
        label: text('Slot 1'),
        resource: null,
        level: 1,
        amount: 1,
        pool: 'spellcasting',
      },
    ],
    steps: [
      step({ kind: 'damage', damage: [{ dice: '2d10', type: 'radiant' }], dice: '2d10' }),
      step({
        kind: 'apply_effect',
        label: text('Moonbeam'),
        concentration: true,
        duration: { kind: 'rounds', amount: 10, expiresOn: 'turn_end' },
      }),
    ],
  }),
});

export const feature = (overrides: Partial<SheetFeatureContent> = {}): SheetFeatureContent => ({
  ref: 'test/feature',
  name: 'Feature',
  description: null,
  ownerKind: 'class',
  owner: 'test/fighter',
  ownerName: 'Fighter',
  level: 1,
  ...overrides,
});

export const sheetEffect = (overrides: Partial<SheetEffect> = {}): SheetEffect => ({
  ref: 'test/effect',
  source: 'test/feature',
  name: 'Test Effect',
  speeds: [],
  senses: [],
  abilityModifiers: [],
  armourClass: null,
  rollModifiers: [],
  requiresActive: false,
  critThreshold: null,
  weaponProperties: [],
  conditionModifiers: [],
  damageModifiers: [],
  saveProficiencies: [],
  actionOverrides: [],
  extraActions: 0,
  hpMaxBonus: 0,
  recharge: null,
  ...overrides,
});

export const concentrating = (name: string): ConcentrationState => ({
  spell: null,
  feature: null,
  item: null,
  name,
  startedRound: 0,
  durationKind: 'minutes',
  remaining: 10,
  note: null,
});

export const sheetWith = (overrides: Partial<SheetData> = {}): SheetData => ({
  character: {
    ...emptyCharacter('test-uuid', 'Seer'),
    hp: { max: 10, current: 10, temp: 0 },
  },
  resources: [],
  actions: [],
  activeEffects: [],
  concentration: null,
  combat: {
    round: 0,
    turn: 0,
    active: false,
    deathSaveSuccesses: 0,
    deathSaveFailures: 0,
  },
  conditions: [],
  conditionContent: [],
  uses: [],
  actionUses: [],
  spellSlots: [],
  rollLog: [],
  skills: [],
  classes: [],
  items: [],
  spells: [],
  features: [],
  effects: [],
  training: { armourTypes: [], weaponCategories: [], weaponLimits: [], tools: [], languages: [] },
  speed: null,
  useDetails: [],
  spellSlotMax: [],
  ...overrides,
});

/** Freezes a value and everything inside it, so a reducer that writes to its
 *  input throws instead of passing. */
export const deepFreeze = <T>(value: T): T => {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) deepFreeze(inner);
  }
  return value;
};
