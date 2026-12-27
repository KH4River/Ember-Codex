import type {
  KnownGrantKind,
  PackCantripCount,
  PackClass,
  PackMasteryRequirement,
  PackMulticlassPrereq,
  PackMulticlassTraits,
  PackPreparedCount,
  PackSpellSlot,
  PackSubclassEntry,
} from '../models/ContentPack';
import {
  ARMOUR_TYPES,
  CASTING_PROGRESSIONS,
  HIT_DICE,
  PREPARED_CHANGES,
  REST_USES,
} from '../models/CustomItem';
import type { FormContext } from './context';
import { LEVELS } from './effectForm';
import { equipmentList, poolBody } from './equipmentForm';
import { featureList, resourceList } from './featureForm';
import {
  choiceField,
  formBody,
  manyField,
  manyObjects,
  numberField,
  numberOf,
  partOf,
  optionalChoice,
  optionalNumber,
  setKey,
  textField,
  type FormBody,
  type FormField,
  type LevelCell,
  type LevelRow,
  type ListSpec,
  type PartSpec,
  type Place,
} from './form';

// ---- Classes ----

export function classBody(place: Place<PackClass>, context: FormContext): FormBody {
  const { label, codes } = context;
  return formBody(
    [
      textField(place, 'name', label('name'), { required: true, wide: true }),
      hitDieField(place, context),
      manyField(place, 'savingThrows', label('savingThrows'), context.abilities),
      choiceField(
        place,
        'castingProgression',
        label('castingProgression'),
        codes(CASTING_PROGRESSIONS),
      ),
      ...castingFields(place, context),
    ],
    [
      ...levelParts(place, context),
      ...trainingParts(place, context),
      ...classSpellParts(place, context),
      ...multiclassParts(place, context),
    ],
  );
}

function hitDieField(place: Place<PackClass>, { label }: FormContext): FormField {
  return {
    kind: 'choice',
    key: 'hitDie',
    label: label('hitDie'),
    value: String(place.value.hitDie),
    options: HIT_DICE.map((die) => ({ value: String(die), label: `d${die}` })),
    change: (picked) => setKey(place, 'hitDie', Number(picked) as PackClass['hitDie']),
  };
}

function castingFields(place: Place<PackClass>, context: FormContext): FormField[] {
  if (place.value.castingProgression === 'none') return [];
  const { label, codes } = context;
  const none = label('none');
  return [
    optionalChoice(
      place,
      'spellcastingAbility',
      label('spellcastingAbility'),
      context.abilities,
      none,
      null,
    ),
    optionalChoice(place, 'slotRecovery', label('slotRecovery'), codes(REST_USES), none, null),
  ];
}

function levelParts(place: Place<PackClass>, context: FormContext): PartSpec[] {
  const { label, codes, vocabulary } = context;
  const heading = label('headingLevels');
  return [
    partOf(place, 'features').list(featureList(context, { levels: true }, heading)),
    partOf(place, 'grants').list({
      title: label('grants'),
      heading,
      starts: [
        { label: label('addGrant'), start: () => ({ level: 4, kind: 'asi_or_feat', opens: 1 }) },
      ],
      body: (row) =>
        formBody([
          numberField(row, 'level', label('level'), LEVELS),
          choiceField(row, 'kind', label('kind'), codes(vocabulary.grantKinds)),
          numberField(row, 'opens', label('number'), { min: 1, fallback: 1 }),
        ]),
    }),
    partOf(place, 'resources').list(resourceList(context, heading)),
    partOf(place, 'attackCounts').list({
      title: label('attackCounts'),
      heading,
      starts: [{ label: label('addLevelRow'), start: () => ({ level: 5, attacks: 2 }) }],
      body: (row) =>
        formBody([
          numberField(row, 'level', label('level'), LEVELS),
          numberField(row, 'attacks', label('number'), { min: 1, fallback: 1 }),
        ]),
    }),
    partOf(place, 'martialDieByLevel').list({
      title: label('martialDie'),
      heading,
      starts: [{ label: label('addLevelRow'), start: () => ({ level: 1, dieSides: 6 }) }],
      body: (row) =>
        formBody([
          numberField(row, 'level', label('level'), LEVELS),
          numberField(row, 'dieSides', label('dieSides'), { min: 1, fallback: 6 }),
        ]),
    }),
  ];
}

function trainingParts(place: Place<PackClass>, context: FormContext): PartSpec[] {
  const { label, codes, vocabulary } = context;
  const heading = label('headingTraining');
  return [
    partOf(place, 'skillChoice').group(
      { title: label('skillChoice'), heading },
      () => ({ choose: 2, from: [] }),
      (group) => poolBody(group, 'skill', context),
    ),
    partOf(place, 'skills').field(
      () => [],
      (at) => manyObjects(at, 'skills', 'skill', label('skills'), context.rows('skill')),
      heading,
    ),
    partOf(place, 'toolChoice').group(
      { title: label('toolChoice'), heading },
      () => ({ choose: 1, from: [] }),
      (group) => poolBody(group, 'tool', context),
    ),
    partOf(place, 'tools').field(
      () => [],
      (at) => manyObjects(at, 'tools', 'tool', label('tools'), context.rows('tool')),
      heading,
    ),
    partOf(place, 'armourTypes').field(
      () => [],
      (at) => manyField(at, 'armourTypes', label('armourTraining'), codes(ARMOUR_TYPES)),
      heading,
    ),
    partOf(place, 'weaponCategories').field(
      () => [],
      (at) =>
        manyField(at, 'weaponCategories', label('weaponTraining'), codes(vocabulary.categories)),
      heading,
    ),
    partOf(place, 'masteryRequirements').list(masteryList(context, heading)),
    partOf(place, 'startingEquipment').list(equipmentList(context, heading)),
  ];
}

function masteryList(context: FormContext, heading: string): ListSpec<PackMasteryRequirement> {
  const { label, codes, vocabulary } = context;
  return {
    title: label('masteryRequirements'),
    heading,
    starts: [
      {
        label: label('addRequirement'),
        start: () => ({ category: 'martial_melee', properties: [] }),
      },
    ],
    body: (row) =>
      formBody([
        choiceField(row, 'category', label('category'), codes(vocabulary.categories)),
        manyField(row, 'properties', label('anyProperty'), codes(vocabulary.properties)),
      ]),
  };
}

function classSpellParts(place: Place<PackClass>, context: FormContext): PartSpec[] {
  if (place.value.castingProgression === 'none') return [];
  const { label, codes } = context;
  const heading = label('headingSpells');
  return [
    partOf(place, 'spells').field(
      () => [],
      (at) => manyField(at, 'spells', label('spellList'), context.rows('spell')),
      heading,
    ),
    levelTable(place, context, heading),
    partOf(place, 'preparedChange').field(
      () => 'long_rest_any',
      (at) => choiceField(at, 'preparedChange', label('preparedChange'), codes(PREPARED_CHANGES)),
      heading,
    ),
    partOf(place, 'cantripChange').field(
      () => 'level_up',
      (at) =>
        choiceField(
          at,
          'cantripChange',
          label('cantripChange'),
          codes(['level_up', 'long_rest_one']),
        ),
      heading,
    ),
    partOf(place, 'cantripDamageDice').list({
      title: label('cantripDamageDice'),
      heading,
      starts: [
        { label: label('addLevelRow'), start: () => ({ spell: '', fromLevel: 1, dice: '' }) },
      ],
      body: (row) =>
        formBody([
          choiceField(row, 'spell', label('spell'), context.rows('spell')),
          numberField(row, 'fromLevel', label('fromLevel'), LEVELS),
          textField(row, 'dice', label('dice'), {
            placeholder: '1d10',
            dice: true,
            required: true,
          }),
        ]),
    }),
    partOf(place, 'preparedPool').list({
      title: label('preparedPool'),
      heading,
      starts: [{ label: label('addLevelRow'), start: () => ({ level: 1, classes: [] }) }],
      body: (row) =>
        formBody([
          numberField(row, 'level', label('level'), LEVELS),
          manyField(row, 'classes', label('classes'), context.rows('class')),
        ]),
    }),
  ];
}

const CHANGED_GRANTS: readonly KnownGrantKind[] = ['weapon_mastery', 'fighting_style'];

function multiclassParts(place: Place<PackClass>, context: FormContext): PartSpec[] {
  const { label, codes } = context;
  const heading = label('headingMore');
  return [
    partOf(place, 'grantChanges').list({
      title: label('grantChanges'),
      heading,
      starts: [
        {
          label: label('addChange'),
          start: () => ({ kind: 'weapon_mastery', change: 'long_rest_one' }),
        },
      ],
      body: (row) =>
        formBody([
          choiceField(row, 'kind', label('kind'), codes(CHANGED_GRANTS)),
          choiceField(row, 'change', label('choiceChange'), codes(PREPARED_CHANGES)),
        ]),
    }),
    partOf(place, 'multiclassPrereqs').list(prereqList(context, heading)),
    partOf(place, 'multiclass').group(
      { title: label('multiclass'), heading },
      () => ({}),
      (group) => multiclassBody(group, context),
    ),
  ];
}

function prereqList(context: FormContext, heading: string): ListSpec<PackMulticlassPrereq> {
  const { label } = context;
  return {
    title: label('multiclassPrereqs'),
    heading,
    starts: [
      { label: label('addRequirement'), start: () => ({ choose: 1, minScore: 13, from: [] }) },
    ],
    body: (row) =>
      formBody([
        numberField(row, 'choose', label('needed'), { min: 1, fallback: 1 }),
        manyField(row, 'from', label('fromThese'), context.abilities),
        numberField(row, 'minScore', label('minScore'), { min: 1, max: 30, fallback: 13 }),
      ]),
  };
}

function multiclassBody(place: Place<PackMulticlassTraits>, context: FormContext): FormBody {
  const { label, codes, vocabulary } = context;
  return formBody(
    [
      manyField(place, 'armourTypes', label('armourTraining'), codes(ARMOUR_TYPES)),
      manyField(place, 'weaponCategories', label('weaponTraining'), codes(vocabulary.categories)),
      manyObjects(place, 'tools', 'tool', label('tools'), context.rows('tool')),
    ],
    [
      partOf(place, 'skillChoice').group(
        { title: label('skillChoice') },
        () => ({ choose: 1, from: [] }),
        (group) => poolBody(group, 'skill', context),
      ),
      partOf(place, 'toolChoice').group(
        { title: label('toolChoice') },
        () => ({ choose: 1, from: [] }),
        (group) => poolBody(group, 'tool', context),
      ),
    ],
  );
}

// ---- Subclasses ----

export function subclassBody(place: Place<PackSubclassEntry>, context: FormContext): FormBody {
  const { label, codes } = context;
  const training = label('headingTraining');
  return formBody(
    [
      textField(place, 'name', label('name'), { required: true, wide: true }),
      choiceField(place, 'class', label('class'), context.rows('class')),
      numberField(place, 'unlockLevel', label('unlockLevel'), { min: 1, max: 20, fallback: 3 }),
      optionalNumber(place, 'recommendedLevel', label('recommendedLevel'), { min: 1, max: 20 }),
      optionalChoice(
        place,
        'castingProgression',
        label('castingProgression'),
        codes(['full', 'half', 'third']),
        context.code('none'),
      ),
      ...subclassCastingFields(place, context),
    ],
    [
      partOf(place, 'features').list(
        featureList(context, { levels: true, subclass: true }, label('headingLevels')),
      ),
      partOf(place, 'spells').field(
        () => [],
        (at) => manyField(at, 'spells', label('spellList'), context.rows('spell')),
        label('headingSpells'),
      ),
      ...subclassTable(place, context),
      partOf(place, 'skills').field(
        () => [],
        (at) => manyObjects(at, 'skills', 'skill', label('skills'), context.rows('skill')),
        training,
      ),
      partOf(place, 'tools').field(
        () => [],
        (at) => manyObjects(at, 'tools', 'tool', label('tools'), context.rows('tool')),
        training,
      ),
      partOf(place, 'armourTypes').field(
        () => [],
        (at) => manyField(at, 'armourTypes', label('armourTraining'), codes(ARMOUR_TYPES)),
        training,
      ),
    ],
  );
}

function castsAlone({ castingProgression = 'none' }: PackSubclassEntry): boolean {
  return castingProgression !== 'none';
}

function subclassCastingFields(
  place: Place<PackSubclassEntry>,
  { label, abilities }: FormContext,
): FormField[] {
  if (!castsAlone(place.value)) return [];
  return [choiceField(place, 'spellcastingAbility', label('spellcastingAbility'), abilities)];
}

function subclassTable(place: Place<PackSubclassEntry>, context: FormContext): PartSpec[] {
  if (!castsAlone(place.value)) return [];
  return [levelTable(place, context, context.label('headingSpells'))];
}

// ---- Spells by level ----

/** The three lists the table writes. */
export interface CastingTable {
  cantripCounts?: PackCantripCount[];
  preparedCounts?: PackPreparedCount[];
  spellSlots?: PackSpellSlot[];
}

const ALL_LEVELS = Array.from({ length: 20 }, (_each, at) => at + 1);
const SLOT_LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

function levelTable<T extends CastingTable>(
  place: Place<T>,
  { label }: FormContext,
  heading: string,
): PartSpec {
  const at = place as unknown as Place<CastingTable>;
  const { cantripCounts, preparedCounts, spellSlots } = at.value;
  if (cantripCounts === undefined && preparedCounts === undefined && spellSlots === undefined) {
    const edit = at.change((entry) => ({
      ...entry,
      cantripCounts: [],
      preparedCounts: [],
      spellSlots: [],
    }));
    return {
      offered: { key: 'levels', label: label('spellsByLevel'), heading, edit, opens: null },
    };
  }
  return {
    shown: {
      kind: 'levels',
      key: 'levels',
      title: label('spellsByLevel'),
      columns: [label('cantrips'), label('prepared'), ...SLOT_LEVELS.map(String)],
      rows: ALL_LEVELS.map((level) => levelRow(at, level, label('cantrips'), label('prepared'))),
      isEmpty: isTableEmpty(at.value),
      remove: at.change((entry) => withTable(entry, {})),
    },
  };
}

function isTableEmpty({
  cantripCounts = [],
  preparedCounts = [],
  spellSlots = [],
}: CastingTable): boolean {
  return cantripCounts.length + preparedCounts.length + spellSlots.length === 0;
}

/** The entry with another one's table. */
export function withTable<T extends CastingTable>(entry: T, table: CastingTable): T {
  const next = { ...entry };
  delete next.cantripCounts;
  delete next.preparedCounts;
  delete next.spellSlots;
  if (table.cantripCounts !== undefined) next.cantripCounts = table.cantripCounts;
  if (table.preparedCounts !== undefined) next.preparedCounts = table.preparedCounts;
  if (table.spellSlots !== undefined) next.spellSlots = table.spellSlots;
  return next;
}

function levelRow(
  place: Place<CastingTable>,
  level: number,
  cantrips: string,
  prepared: string,
): LevelRow {
  let copyAbove = null;
  if (level > 1) copyAbove = place.change((table) => copiedLevel(table, level));
  return {
    level,
    cells: [
      cantripCell(place, level, cantrips),
      preparedCell(place, level, prepared),
      ...SLOT_LEVELS.map((slot) => slotCell(place, level, slot)),
    ],
    copyAbove,
  };
}

function cantripCell(place: Place<CastingTable>, level: number, label: string): LevelCell {
  const rows = place.value.cantripCounts ?? [];
  return {
    key: 'cantrips',
    label,
    value: String(rows.find((row) => row.level === level)?.cantrips ?? ''),
    placeholder: carried(rows, level, ({ cantrips }) => cantrips),
    change: (raw) =>
      place.change((table) => ({
        ...table,
        cantripCounts: withCount(table.cantripCounts, level, numberOf(raw), (cantrips) => ({
          level,
          cantrips,
        })),
      })),
  };
}

function preparedCell(place: Place<CastingTable>, level: number, label: string): LevelCell {
  const rows = place.value.preparedCounts ?? [];
  return {
    key: 'prepared',
    label,
    value: String(rows.find((row) => row.level === level)?.maxPrepared ?? ''),
    placeholder: carried(rows, level, ({ maxPrepared }) => maxPrepared),
    change: (raw) =>
      place.change((table) => ({
        ...table,
        preparedCounts: withCount(table.preparedCounts, level, numberOf(raw), (maxPrepared) => ({
          level,
          maxPrepared,
        })),
      })),
  };
}

/** Slots are read at the exact level, so an empty cell is no slots. */
function slotCell(place: Place<CastingTable>, level: number, slotLevel: number): LevelCell {
  const isCell = (row: PackSpellSlot) => row.level === level && row.slotLevel === slotLevel;
  const found = (place.value.spellSlots ?? []).find(isCell);
  return {
    key: String(slotLevel),
    label: String(slotLevel),
    value: String(found?.slotCount ?? ''),
    placeholder: '',
    change: (raw) =>
      place.change((table) => {
        const others = (table.spellSlots ?? []).filter((row) => !isCell(row));
        const slotCount = numberOf(raw) ?? 0;
        if (slotCount === 0) return { ...table, spellSlots: others };
        return { ...table, spellSlots: inOrder([...others, { level, slotLevel, slotCount }]) };
      }),
  };
}

/** What an empty cell carries on from the levels above it. */
function carried<Row extends { level: number }>(
  rows: readonly Row[],
  level: number,
  read: (row: Row) => number,
): string {
  const above = rows.filter((row) => row.level < level).sort((a, b) => b.level - a.level);
  if (above[0] === undefined) return '0';
  return String(read(above[0]));
}

function withCount<Row extends { level: number }>(
  rows: readonly Row[] | undefined,
  level: number,
  count: number | undefined,
  row: (count: number) => Row,
): Row[] {
  const others = (rows ?? []).filter((each) => each.level !== level);
  if (count === undefined) return others;
  return [...others, row(count)].sort((a, b) => a.level - b.level);
}

function copiedLevel(table: CastingTable, level: number): CastingTable {
  const slots = table.spellSlots ?? [];
  const above = slots.filter((row) => row.level === level - 1);
  return {
    ...table,
    cantripCounts: (table.cantripCounts ?? []).filter((row) => row.level !== level),
    preparedCounts: (table.preparedCounts ?? []).filter((row) => row.level !== level),
    spellSlots: inOrder([
      ...slots.filter((row) => row.level !== level),
      ...above.map((row) => ({ ...row, level })),
    ]),
  };
}

function inOrder(slots: PackSpellSlot[]): PackSpellSlot[] {
  return slots.sort((a, b) => a.level - b.level || a.slotLevel - b.slotLevel);
}
