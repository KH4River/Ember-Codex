import type { MessageKey } from '../i18n/en';
import type { DisplayText } from '../i18n/messages';
import { message, plainText, text } from '../i18n/messages';
import type { Character, CharacterItem } from '../models/Character';
import type {
  AbilityCode,
  MasteryProperty,
  PackDuration,
  Ref,
} from '../models/ContentPack';
import type {
  ActionCost,
  ActionDetail,
  ActionStep,
  AttackProficiency,
  RerollBonusKind,
  SheetActionMitigation,
  SheetActionReroll,
  SheetClassContent,
  SheetEffect,
  SheetFeatureContent,
  SheetItemContent,
  SheetMetamagicContent,
  SheetResource,
  SheetSpellContent,
  SheetSpellDamage,
  SheetSpellFreeCast,
  SheetSpellScaling,
  SheetTraining,
  SheetWeaponContent,
} from '../models/Sheet';
import { durationFromRounds, isInstantaneous } from './combat';
import type { ResourceContext } from './combat';
import { abilityModifier, effectiveAbilityScore } from './derive';
import { ownedFeatRefs } from './ownedFeats';
import { hasTrait, traitOf } from './sheetTraits';

/** What every character can do, derived from the rules and the equip list.
 *  Nothing here names a class, a weapon or a spell: a pack's weapon and a
 *  homebrew plasma rifle take the same path, and a class only supplies the
 *  attacks-per-action table. The sheet composes these with the pack actions
 *  `readActions` returns. */

export interface ClassAttackCount {
  class: Ref;
  level: number;
  attacks: number;
}

export interface ActionInput {
  character: Character;
  /** The content rows for the carried items. */
  items: readonly SheetItemContent[];
  /** The spells the character holds, one row per class that granted them. */
  spells: readonly SheetSpellContent[];
  /** The character's own classes, for the casting ability and slot pool. */
  classes: readonly SheetClassContent[];
  training: SheetTraining;
  attackCounts: readonly ClassAttackCount[];
  proficiencyBonus: number;
  /** The owned effects, so an ability modifier reaches the attack ability. */
  effects?: readonly SheetEffect[];
  /** The pools the character owns; each one becomes a row that spends it. */
  resources?: readonly SheetResource[];
  /** The pack's own actions, so a pool one of them spends gets no second row. */
  actions?: readonly ActionDetail[];
  /** The owned features, whose prose says what action a pool costs. */
  features?: readonly SheetFeatureContent[];
  /** The Metamagic options installed, filtered by the character's picks. */
  metamagics?: readonly SheetMetamagicContent[];
  /** Fixed spells a feature casts without a slot. */
  spellFreeCasts?: readonly SheetSpellFreeCast[];
}

/** The character owns the core actions, not a pack. */
const CORE: Ref = 'core';

interface StandardDefinition {
  key: string;
  nameKey: MessageKey;
  activation: ActionDetail['activation'];
  noteKey: MessageKey;
}

const STANDARD_ACTIONS: readonly StandardDefinition[] = [
  {
    key: 'dash',
    nameKey: 'action.standard.dash.name',
    activation: 'action',
    noteKey: 'action.standard.dash.note',
  },
  {
    key: 'disengage',
    nameKey: 'action.standard.disengage.name',
    activation: 'action',
    noteKey: 'action.standard.disengage.note',
  },
  {
    key: 'dodge',
    nameKey: 'action.standard.dodge.name',
    activation: 'action',
    noteKey: 'action.standard.dodge.note',
  },
  {
    key: 'help',
    nameKey: 'action.standard.help.name',
    activation: 'action',
    noteKey: 'action.standard.help.note',
  },
  {
    key: 'hide',
    nameKey: 'action.standard.hide.name',
    activation: 'action',
    noteKey: 'action.standard.hide.note',
  },
  {
    key: 'influence',
    nameKey: 'action.standard.influence.name',
    activation: 'action',
    noteKey: 'action.standard.influence.note',
  },
  {
    key: 'ready',
    nameKey: 'action.standard.ready.name',
    activation: 'action',
    noteKey: 'action.standard.ready.note',
  },
  {
    key: 'search',
    nameKey: 'action.standard.search.name',
    activation: 'action',
    noteKey: 'action.standard.search.note',
  },
  {
    key: 'study',
    nameKey: 'action.standard.study.name',
    activation: 'action',
    noteKey: 'action.standard.study.note',
  },
  {
    key: 'utilize',
    nameKey: 'action.standard.utilize.name',
    activation: 'action',
    noteKey: 'action.standard.utilize.note',
  },
  {
    key: 'opportunity',
    nameKey: 'action.standard.opportunity.name',
    activation: 'reaction',
    noteKey: 'action.standard.opportunity.note',
  },
];

/** The standard action keys a pack may move to another activation. The SQL
 *  CHECK names the same set; an effect override outside it is a typo. */
export const STANDARD_ACTION_KEYS: readonly string[] = STANDARD_ACTIONS.map(
  (entry) => entry.key,
);

const MASTERY_LINES: Record<MasteryProperty, MessageKey> = {
  cleave: 'action.mastery.cleave.line',
  graze: 'action.mastery.graze.line',
  nick: 'action.mastery.nick.line',
  push: 'action.mastery.push.line',
  sap: 'action.mastery.sap.line',
  slow: 'action.mastery.slow.line',
  topple: 'action.mastery.topple.line',
  vex: 'action.mastery.vex.line',
};

export function deriveActions(input: ActionInput): ActionDetail[] {
  return [
    ...standardActions(),
    ...unarmedActions(input),
    ...weaponActions(input),
    ...spellActions(input),
    ...resourceActions(input),
  ];
}

/** A pool is used by spending it, so each one is a row, unless its own feature
 *  ships an action that spends it. What the row costs is the action economy the
 *  feature writes down: the prose is the source, because a pack resource row
 *  carries no activation of its own, and a pool whose text names none stays
 *  manual rather than claiming a cost it does not pay. */
function resourceActions(input: ActionInput): ActionDetail[] {
  const features = input.features ?? [];
  const rows: ActionDetail[] = [];
  for (const resource of input.resources ?? []) {
    if (hasOwnAction(input.actions ?? [], resource)) continue;
    const owner =
      features.find((feature) => feature.ref === resource.featureRef) ??
      features.find((feature) => feature.name === resource.name);
    const activation = activationIn(owner?.description ?? '', PROSE_ACTIVATIONS);
    rows.push({
      ref: `resource:${resource.ref}`,
      key: resource.ref,
      name: text(resource.name),
      source: 'content',
      group: 'feature',
      activation,
      note: null,
      ownerKind: 'feature',
      owner: owner?.ref ?? resource.ref,
      costs: [
        {
          kind: 'resource',
          label: text(resource.name),
          resource: resource.ref,
          level: null,
          amount: 1,
          pool: null,
        },
      ],
      steps: [{ ...noteStep(message('action.use')), dice: resource.useDice ?? null }],
    });
  }
  return rows;
}

function hasOwnAction(actions: readonly ActionDetail[], resource: SheetResource): boolean {
  return actions.some(
    (action) =>
      action.ownerKind === 'feature' &&
      action.owner === resource.featureRef &&
      action.costs.some((cost) => cost.resource === resource.ref),
  );
}

/** The words that name an activation, in the languages content ships in. The
 *  order matters: a Magic action's text can go on to mention a Reaction. */
const PROSE_ACTIVATIONS: readonly [ActionDetail['activation'], RegExp][] = [
  ['bonus_action', /bonus action|acción adicional/],
  ['action', /as an action|as a magic action|use your action|como acción|como una acción|usa tu acción/],
  ['reaction', /reaction|reacción/],
];

/** A casting time is only the cost, so the bare word is enough. "Reacción"
 *  contains "acción", so it is read first. */
const CASTING_ACTIVATIONS: readonly [ActionDetail['activation'], RegExp][] = [
  ['bonus_action', /bonus action|acción adicional/],
  ['reaction', /reaction|reacción/],
  ['action', /action|acción/],
];

function activationIn(
  value: string,
  table: readonly [ActionDetail['activation'], RegExp][],
): ActionDetail['activation'] {
  const lower = value.toLowerCase();
  return table.find(([, words]) => words.test(lower))?.[0] ?? 'manual';
}

/** Steps that roll dice or put something on the table. A note is the only
 *  step that does neither, so a row of notes is a mention. */
const ROLLING_STEPS: ReadonlySet<ActionStep['kind']> = new Set([
  'attack',
  'damage',
  'heal',
  'save',
  'check',
  'apply_effect',
]);

export function actionProducesRoll(action: ActionDetail): boolean {
  return action.steps.some((step) => ROLLING_STEPS.has(step.kind));
}

/** An action earns its own row when it rolls something or spends something.
 *  Dash, Dodge and the other log-only standard actions do not: eleven rows of
 *  buttons that only write a note bury the two rows the player presses. A
 *  reaction has no step of its own, so its mitigation or reroll is the roll. */
export function actionNeedsRow(action: ActionDetail): boolean {
  if (actionProducesRoll(action)) return true;
  if (action.costs.length > 0) return true;
  if (action.steps.some((step) => step.dice !== null)) return true;
  if (action.mitigation !== undefined && action.mitigation !== null) return true;
  if (action.reroll !== undefined && action.reroll !== null) return true;
  return action.steps.some((step) => step.kind === 'spend' || step.kind === 'regain');
}

function standardActions(): ActionDetail[] {
  return STANDARD_ACTIONS.map((entry) => ({
    ref: `${CORE}/${entry.key}`,
    key: entry.key,
    name: message(entry.nameKey),
    source: 'core',
    group: 'standard',
    activation: entry.activation,
    note: null,
    ownerKind: 'character',
    owner: CORE,
    costs: [],
    steps: [noteStep(message(entry.noteKey))],
  }));
}

/** Always available, even with no items: the damage option, grapple and shove. */
function unarmedActions(input: ActionInput): ActionDetail[] {
  const martialDie = martialArtsDie(input);
  const ability = unarmedAbility(input, martialDie);
  const modifier = modifierOf(input.character, ability, input.effects ?? []);
  const dc = 8 + modifier + input.proficiencyBonus;
  return [
    {
      ref: `${CORE}/unarmed-strike`,
      key: 'unarmed-strike',
      name: message('action.unarmed.name'),
      source: 'unarmed',
      group: 'attack',
      activation: 'action',
      note: null,
      ownerKind: 'character',
      owner: CORE,
      costs: [],
      attacks: attacksPerAction(input),
      range: { normal: 5, long: null },
      steps: [
        attackStep({
          ability,
          proficiency: 'weapon',
          damageDice: martialDie > 0 ? `1d${martialDie}` : '1',
          damageType: 'bludgeoning',
          damageBonus: modifier,
          weaponRange: 'melee',
          label: message('action.unarmed.damage'),
        }),
        noteStep(message('action.unarmed.grapple', { dc })),
        noteStep(message('action.unarmed.shove', { dc })),
      ],
    },
  ];
}

/** The extra attack of the Light property is made with a different Light weapon
 *  than the first, so with two in hand either one can make it. A pair of the
 *  same weapon is one row with a quantity. */
function weaponActions(input: ActionInput): ActionDetail[] {
  const actions: ActionDetail[] = [];
  let lightCarried = 0;
  const light: { item: SheetItemContent; weapon: SheetWeaponContent; pact: boolean }[] = [];
  for (const carried of input.character.items) {
    if (!carried.equipped) continue;
    const item = input.items.find((entry) => entry.ref === carried.item);
    if (item === undefined || item.weapon === null) continue;
    const pact = isPactWeapon(input, carried, item.weapon);
    actions.push(weaponAction(input, item, item.weapon, pact));
    if (item.weapon.properties.includes('light')) {
      light.push({ item, weapon: item.weapon, pact });
      lightCarried += carried.quantity;
    }
  }
  if (lightCarried < 2) return actions;
  for (const entry of light) {
    actions.push(offHandAction(input, entry.item, entry.weapon, entry.pact));
  }
  return actions;
}

/** The weapon bound with Pact of the Blade: always trained, and it may use
 *  Charisma. */
function isPactWeapon(
  input: ActionInput,
  carried: CharacterItem,
  weapon: SheetWeaponContent,
): boolean {
  if (carried.pact !== true || !canBePactWeapon(weapon)) return false;
  return hasTrait(input.effects ?? [], 'pact_weapon');
}

/** The pact takes a Simple or Martial Melee weapon. */
export function canBePactWeapon(weapon: SheetWeaponContent): boolean {
  return weaponRange(weapon) === 'melee';
}

function weaponAbility(
  input: ActionInput,
  weapon: SheetWeaponContent,
  martialDie: number,
  pact: boolean,
): AbilityCode {
  const effects = input.effects ?? [];
  const own = attackAbility(weapon, input.character, effects, martialDie);
  if (!pact) return own;
  if (modifierOf(input.character, 'CHA', effects) >= modifierOf(input.character, own, effects)) {
    return 'CHA';
  }
  return own;
}

/** The attacks of the Attack action with this weapon: a pact weapon may have
 *  more than the class table gives. */
function weaponAttacks(input: ActionInput, pact: boolean): number {
  const attacks = attacksPerAction(input);
  if (!pact) return attacks;
  return Math.max(attacks, traitOf(input.effects ?? [], 'pact_weapon_attacks')?.amount ?? 1);
}

/** Trained in the category, or in it only for weapons with a property the
 *  weapon has. */
function weaponIsTrained(training: SheetTraining, weapon: SheetWeaponContent): boolean {
  if (training.weaponCategories.includes(weapon.category)) return true;
  return training.weaponLimits.some(
    (limit) =>
      limit.category === weapon.category &&
      limit.properties.some((property) => weapon.properties.includes(property)),
  );
}

function weaponAction(
  input: ActionInput,
  item: SheetItemContent,
  weapon: SheetWeaponContent,
  pact: boolean,
): ActionDetail {
  const martialDie = martialArtsDie(input);
  const ability = weaponAbility(input, weapon, martialDie, pact);
  const modifier = modifierOf(input.character, ability, input.effects ?? []);
  const trained = pact || weaponIsTrained(input.training, weapon);
  const steps = [
    attackStep({
      ability,
      proficiency: trained ? 'weapon' : 'none',
      bonus: weapon.attackBonus,
      damageDice: weaponDamageDice(weapon.damageDice, weapon, martialDie),
      damageType: weapon.damageType,
      damageBonus: modifier + weapon.damageBonus,
      weaponRange: weaponRange(weapon),
      twoHanded: weaponRange(weapon) === 'melee' && weapon.properties.includes('two_handed'),
      label: message('action.weapon.attack'),
    }),
  ];
  if (weapon.versatileDice !== null) {
    steps.push(
      attackStep({
        ability,
        proficiency: trained ? 'weapon' : 'none',
        bonus: weapon.attackBonus,
        damageDice: weaponDamageDice(weapon.versatileDice, weapon, martialDie),
        damageType: weapon.damageType,
        damageBonus: modifier + weapon.damageBonus,
        weaponRange: weaponRange(weapon),
        twoHanded: weaponRange(weapon) === 'melee',
        label: message('action.weapon.twoHanded'),
      }),
    );
  }
  return {
    ref: `weapon:${item.ref}`,
    key: item.ref,
    name: text(item.name),
    source: 'weapon',
    group: 'attack',
    activation: 'action',
    note: weaponNote(input, item, weapon, ability, pact),
    ownerKind: 'item',
    owner: item.ref,
    costs: [],
    attacks: weaponAttacks(input, pact),
    ammunition: weapon.ammunition,
    range: weapon.range ?? weapon.thrownRange,
    steps,
  };
}

/** Two light weapons give one Bonus Action attack that drops the ability
 *  modifier unless it is negative. */
function offHandAction(
  input: ActionInput,
  item: SheetItemContent,
  weapon: SheetWeaponContent,
  pact: boolean,
): ActionDetail {
  const martialDie = martialArtsDie(input);
  const ability = weaponAbility(input, weapon, martialDie, pact);
  const modifier = modifierOf(input.character, ability, input.effects ?? []);
  const trained = pact || weaponIsTrained(input.training, weapon);
  return {
    ref: `offhand:${item.ref}`,
    key: item.ref,
    name: message('action.weapon.offHandName', { name: item.name }),
    source: 'weapon',
    group: 'attack',
    activation: 'bonus_action',
    note: offHandNote(input, item, weapon, ability),
    ownerKind: 'item',
    owner: item.ref,
    costs: [],
    range: weapon.range ?? weapon.thrownRange,
    steps: [
      attackStep({
        ability,
        proficiency: trained ? 'weapon' : 'none',
        bonus: weapon.attackBonus,
        damageDice: weaponDamageDice(weapon.damageDice, weapon, martialDie),
        damageType: weapon.damageType,
        damageBonus: offHandModifier(input, modifier) + weapon.damageBonus,
        weaponRange: weaponRange(weapon),
        label: message('action.weapon.offHandStep'),
      }),
    ],
  };
}

function hasTwoWeaponFighting(input: ActionInput): boolean {
  return (input.effects ?? []).some((effect) => effect.weaponStyle?.offHandModifier === true);
}

/** The extra attack drops a positive modifier unless Two-Weapon Fighting adds
 *  it back. */
function offHandModifier(input: ActionInput, modifier: number): number {
  if (hasTwoWeaponFighting(input)) return modifier;
  return Math.min(0, modifier);
}

function weaponRange(weapon: SheetWeaponContent): 'melee' | 'ranged' {
  if (weapon.category === 'simple_ranged' || weapon.category === 'martial_ranged') {
    return 'ranged';
  }
  return 'melee';
}

/** The off-hand note states the damage rule, then the weapon's mastery line, so
 *  Nick shows where the extra Light attack is made. */
function offHandNote(
  input: ActionInput,
  item: SheetItemContent,
  weapon: SheetWeaponContent,
  ability: AbilityCode,
): DisplayText {
  const notes: DisplayText = [];
  if (!hasTwoWeaponFighting(input)) notes.push(...message('action.weapon.offHandNote'));
  const mastery = masteryNote(input, item, weapon, ability);
  if (mastery !== null) notes.push(...mastery);
  return notes;
}

/** A ranged weapon uses DEX; a finesse weapon, or any weapon while Martial Arts
 *  applies, the better of STR and DEX. A thrown melee weapon keeps its melee
 *  modifier. */
function attackAbility(
  weapon: SheetWeaponContent,
  character: Character,
  effects: readonly SheetEffect[],
  martialDie: number,
): AbilityCode {
  if (weaponRange(weapon) === 'ranged') return 'DEX';
  if (weapon.properties.includes('finesse') || martialDie > 0) {
    return betterOfStrengthAndDexterity(character, effects);
  }
  return 'STR';
}

function betterOfStrengthAndDexterity(
  character: Character,
  effects: readonly SheetEffect[],
): AbilityCode {
  if (modifierOf(character, 'DEX', effects) >= modifierOf(character, 'STR', effects)) {
    return 'DEX';
  }
  return 'STR';
}

/** Martial Arts: Dexterous Attacks applies to the Unarmed Strike too. */
function unarmedAbility(input: ActionInput, martialDie: number): AbilityCode {
  if (martialDie > 0) return betterOfStrengthAndDexterity(input.character, input.effects ?? []);
  return 'STR';
}

/** Simple Melee weapons and Martial Melee weapons that have the Light property. */
function isMonkWeapon(weapon: SheetWeaponContent): boolean {
  if (weapon.category === 'simple_melee') return true;
  return weapon.category === 'martial_melee' && weapon.properties.includes('light');
}

/** The Martial Arts die, or 0 when it does not apply: the class grants none, or
 *  the character wears armour or a Shield, or wields a weapon that is not a
 *  Monk weapon. */
function martialArtsDie(input: ActionInput): number {
  const die = input.classes.reduce((best, entry) => Math.max(best, entry.martialDie ?? 0), 0);
  if (die === 0) return 0;
  for (const carried of input.character.items) {
    if (!carried.equipped) continue;
    const item = input.items.find((entry) => entry.ref === carried.item);
    if (item === undefined) continue;
    if (item.armour !== null) return 0;
    if (item.weapon !== null && !isMonkWeapon(item.weapon)) return 0;
  }
  return die;
}

/** The die rolls in place of the weapon's damage when it is larger; a weapon
 *  that is not a Monk weapon keeps its own. */
function weaponDamageDice(dice: string, weapon: SheetWeaponContent, martialDie: number): string {
  if (martialDie === 0 || !isMonkWeapon(weapon)) return dice;
  const single = /^1d(\d+)$/.exec(dice);
  if (single === null) return dice;
  if (martialDie > Number(single[1])) return `1d${martialDie}`;
  return dice;
}

function modifierOf(
  character: Character,
  ability: AbilityCode,
  effects: readonly SheetEffect[],
): number {
  return abilityModifier(effectiveAbilityScore(character, ability, effects));
}

function weaponNote(
  input: ActionInput,
  item: SheetItemContent,
  weapon: SheetWeaponContent,
  ability: AbilityCode,
  pact: boolean,
): DisplayText | null {
  const notes: DisplayText = [];
  if (pact) notes.push(...message('action.weapon.pact'));
  if (
    weapon.properties.includes('heavy') &&
    effectiveAbilityScore(input.character, ability) < 13
  ) {
    notes.push(...message('action.weapon.heavy'));
  }
  if (weapon.properties.includes('loading')) {
    notes.push(...message('action.weapon.loading'));
  }
  if (weapon.ammunition !== null) {
    const ammo = input.character.items.find((entry) => entry.item === weapon.ammunition);
    if (ammo !== undefined) {
      notes.push(...message('action.weapon.ammunition', { count: ammo.quantity }));
    }
  }
  const thrown = weapon.properties.includes('thrown') ? weapon.thrownRange : null;
  if (
    thrown !== null &&
    weapon.range !== null &&
    (weapon.range.normal !== thrown.normal || weapon.range.long !== thrown.long)
  ) {
    if (thrown.long === null) {
      notes.push(...message('action.weapon.thrown', { normal: thrown.normal }));
    } else {
      notes.push(
        ...message('action.weapon.thrownLong', {
          normal: thrown.normal,
          long: thrown.long,
        }),
      );
    }
  }
  const mastery = masteryNote(input, item, weapon, ability);
  if (mastery !== null) notes.push(...mastery);
  return notes.length === 0 ? null : notes;
}

/** The mastery property applies only when the character picked this weapon in a
 *  weapon_mastery grant. The app shows the property; it does not apply it. */
function masteryNote(
  input: ActionInput,
  item: SheetItemContent,
  weapon: SheetWeaponContent,
  ability: AbilityCode,
): DisplayText | null {
  if (weapon.masteryProperty === null) return null;
  const chosen = input.character.grantPicks.some(
    (pick) => pick.kind === 'weapon_mastery' && pick.item === item.ref,
  );
  if (!chosen) return null;
  // Topple's save is 8 + the ability modifier used for the attack + proficiency.
  const dc =
    8 + modifierOf(input.character, ability, input.effects ?? []) + input.proficiencyBonus;
  return message(MASTERY_LINES[weapon.masteryProperty], { dc });
}

/** Extra Attack does not stack across classes: the highest single-class value
 *  at the level the character holds that class. */
function attacksPerAction(input: ActionInput): number {
  let attacks = 1;
  for (const entry of input.character.classes) {
    for (const row of input.attackCounts) {
      if (row.class !== entry.class) continue;
      if (row.level > entry.level) continue;
      attacks = Math.max(attacks, row.attacks);
    }
  }
  return attacks;
}

interface AttackSpec {
  ability: AbilityCode;
  proficiency: AttackProficiency;
  bonus?: number;
  damageDice: string;
  damageType: Ref;
  damageBonus: number;
  weaponRange?: 'melee' | 'ranged';
  twoHanded?: boolean;
  label: DisplayText;
}

/** Content writes the caster's spellcasting modifier into the dice. */
const MODIFIER_TERM = /\s*\+\s*MOD\b/;
/** Content marks a heal that grants temporary hit points. */
const TEMPORARY_TERM = /\s*\bTEMP\b/;
/** Content writes this heal for a spell that returns half its damage. */
const HALF_HEAL = 'HALF';

function castingBonus(dice: readonly string[], modifier: number): number {
  if (dice.some((entry) => MODIFIER_TERM.test(entry))) return modifier;
  return 0;
}

function plainDice(dice: string): string {
  return dice.replace(MODIFIER_TERM, '');
}

function plainHeal(heal: string | null): string | null {
  if (heal === null || heal === HALF_HEAL) return null;
  return plainDice(heal).replace(TEMPORARY_TERM, '');
}

/** The dice alone, so the modifier travels as the step's damage bonus. */
function withPlainDice(spell: SheetSpellContent): SheetSpellContent {
  const plain = (rows: SheetSpellContent['damage']) =>
    rows.map((row) => ({ ...row, dice: plainDice(row.dice) }));
  return {
    ...spell,
    damage: plain(spell.damage),
    heal: plainHeal(spell.heal),
    scaling: spell.scaling.map((row) => ({
      ...row,
      damage: plain(row.damage),
      heal: plainHeal(row.heal),
    })),
  };
}

/** The damage a cast deals, without what is rolled by hand afterwards. */
function castDamage(rows: readonly SheetSpellDamage[]): SheetSpellDamage[] {
  return rows.filter((row) => row.separate !== true);
}

function separateStep(
  rows: readonly SheetSpellDamage[],
  damageBonus: number,
): ActionStep | undefined {
  const apart = rows.filter((row) => row.separate === true);
  if (apart.length === 0) return undefined;
  return {
    ...damageStep(apart[0], damageBonus),
    ability: apart[0].save ?? null,
    damage: apart,
  };
}

/** A spell cast is derived from its own rows: the attack and damage roll
 *  together, a save logs the DC, and a utility spell still has a Cast button
 *  that spends the slot. */
function spellActions(input: ActionInput): ActionDetail[] {
  return input.spells.map((spell) => spellAction(input, spell));
}

/** The action that casts this row of the spell list. */
export function spellActionRef(spell: Pick<SheetSpellContent, 'ref' | 'classRef'>): Ref {
  return `spell:${spell.ref}:${spell.classRef ?? 'granted'}`;
}

/** Foe Slayer: one spell's dice become a bigger die. */
function withSpellDie(
  spell: SheetSpellContent,
  effects: readonly SheetEffect[],
): SheetSpellContent {
  const trait = traitOf(effects, 'spell_die');
  if (trait === null || trait.spell !== spell.ref) return spell;
  const bigger = (rows: SheetSpellContent['damage']) =>
    rows.map((row) => ({ ...row, dice: row.dice.replace(/d\d+/, `d${trait.amount}`) }));
  return {
    ...spell,
    damage: bigger(spell.damage),
    scaling: spell.scaling.map((row) => ({ ...row, damage: bigger(row.damage) })),
  };
}

function spellAction(input: ActionInput, listed: SheetSpellContent): ActionDetail {
  const content = withSpellDie(listed, input.effects ?? []);
  const spell = withPlainDice(content);
  const caster = input.classes.find((entry) => entry.ref === spell.classRef);
  const ability =
    spell.attack?.ability ??
    caster?.spellcastingAbility ??
    chosenGrantAbility(input.character, spell) ??
    highestCastingAbility(input);
  const modifier = ability === null ? 0 : modifierOf(input.character, ability, input.effects ?? []);
  const dc = 8 + modifier + input.proficiencyBonus;
  const damageBonus = castingBonus(
    content.damage.map((damage) => damage.dice),
    modifier,
  );
  const healBonus = castingBonus([content.heal ?? ''], modifier);
  const steps: ActionStep[] = [];

  if (spell.attack !== null && ability !== null) {
    const scaling = cantripScaling(spell, characterLevel(input.character));
    steps.push({
      kind: 'attack',
      label: message('action.spell.attack'),
      ability,
      proficiency: 'spell',
      bonus: spell.attack.bonus,
      damageBonus,
      dc: null,
      damage: castDamage(scaling.damage.length > 0 ? scaling.damage : spell.damage),
      dice: null,
      note: null,
      duration: null,
      condition: null,
      effect: null,
      concentration: false,
      resource: null,
      amount: null,
    });
  }
  if (spell.save !== null && ability !== null) {
    steps.push(
      noteStep(
        message('action.spell.save', { ability: spell.save.ability, dc }),
      ),
    );
  }
  if (spell.attack === null) {
    for (const damage of castDamage(spell.damage)) {
      steps.push(damageStep(damage, damageBonus));
    }
  }
  const freeCast = freeCastFor(input, spell) ?? freeSpellFor(input, spell);
  if (spell.heal !== null) {
    const temporary = TEMPORARY_TERM.test(content.heal ?? '');
    steps.push({
      ...healStep(spell.heal, healBonus),
      temporary,
      ...(freeCast?.maximumDice ? { maximumDice: true } : {}),
      healsSelf: true,
      askOnSelf: !isSelfRange(spell.range),
    });
  }
  // A spell's own effect starts when the spell is cast, and the active row is
  // what makes its rows live. It replaces the generic concentration note: the
  // effect carries the same window and a name.
  const spellEffects = (input.effects ?? []).filter((effect) => effect.source === spell.ref);
  for (const effect of spellEffects) {
    steps.push(spellEffectStep(effect, spell));
  }
  if (
    spell.concentration &&
    !isInstantaneous(spell.duration) &&
    spellEffects.length === 0
  ) {
    steps.push(
      concentrationStep(
        spell.name,
        spell.durationRounds === null ? null : durationFromRounds(spell.durationRounds),
      ),
    );
  }
  if (steps.length === 0) steps.push(noteStep(message('action.spell.cast', { name: spell.name })));

  const slotCost = spellSlotCost(spell, slotPoolFor(input.classes, spell, caster));
  let costs: ActionCost[] = [];
  if (freeCast !== null) costs = freeCastCosts(freeCast);
  else if (slotCost !== null) costs = [slotCost];
  return {
    ref: spellActionRef(spell),
    key: spell.ref,
    name: text(spell.name),
    source: 'spell',
    group: 'magic',
    activation: activationIn(spell.castingTime, CASTING_ACTIVATIONS),
    note: spellNote(spell, caster, ability, freeCast?.interval ?? null),
    ownerKind: 'spell',
    owner: spell.ref,
    costs,
    rangeText: spell.range,
    steps,
    separateDamage: separateStep(spell.damage, damageBonus),
    healsHalf: content.heal === HALF_HEAL,
    slotLevel: spell.level,
    slotPool: slotPoolOf(costs),
    ...(slotCost !== null && freeCast?.resource != null ? { slotCost } : {}),
    scaling: spell.scaling,
    metamagics: knownMetamagics(input),
  };
}

function slotPoolOf(costs: readonly ActionCost[]): 'spellcasting' | 'pact' | null {
  const cost = costs.find((entry) => entry.kind === 'spell_slot');
  return cost?.pool ?? null;
}

/** The free-cast rule a feature grants to the spell the character picked. A
 *  pick that is not a spell, or a feature without the rule, costs a slot. */
interface FreeCastUse {
  interval: 'at_will' | 'short_rest' | 'long_rest';
  /** The one-use pool; null for an at-will free cast. */
  resource: Ref | null;
  maximumDice?: boolean;
}

function freeCastFor(
  input: ActionInput,
  spell: SheetSpellContent,
): FreeCastUse | null {
  if (spell.level === 0) return null;
  const pick = input.character.featureChoices.find(
    (entry) => 'spell' in entry.payload && entry.payload.spell === spell.ref,
  );
  if (pick === undefined) return null;
  const feature = (input.features ?? []).find((entry) => entry.ref === pick.feature);
  if (feature?.freeCast === undefined || feature.freeCast === null) return null;
  return {
    interval: feature.freeCast,
    resource: feature.freeCastResource ?? null,
  };
}

/** A feature's fixed free cast, once the feature is owned. The row names the
 *  spell; the resource, when present, tracks the once-per-rest use. */
function freeSpellFor(
  input: ActionInput,
  spell: SheetSpellContent,
): FreeCastUse | null {
  // Several features can cast the same spell for free: only the character's
  // own count, and one that needs no use comes first.
  const owned = (input.spellFreeCasts ?? []).filter((entry) => {
    if (entry.spell !== spell.ref) return false;
    return entry.held === true || (input.features ?? []).some(({ ref }) => ref === entry.feature);
  });
  const free = owned.find((entry) => entry.interval === 'at_will') ?? owned[0];
  if (free === undefined) return null;
  return {
    interval: free.interval,
    resource: free.resource ?? null,
    maximumDice: free.maximumDice,
  };
}

/** A free cast costs no slot; a once-per-rest one spends a use from its pool.
 *  The sheet tracks the use and still lets the player cast at zero. */
function freeCastCosts(free: FreeCastUse): ActionCost[] {
  if (free.resource === null) return [];
  return [
    {
      kind: 'resource',
      label: message('action.spell.freeCastUse'),
      resource: free.resource,
      level: null,
      amount: 1,
      pool: null,
    },
  ];
}

/** The Metamagic options the character picked from a feature that offers the
 *  choice. A pick stores its ref in `valueText`. */
function knownMetamagics(input: ActionInput): SheetMetamagicContent[] {
  const features = new Set(
    (input.features ?? [])
      .filter((feature) => feature.metamagic === true)
      .map((feature) => feature.ref),
  );
  const refs = new Set<string>();
  for (const pick of input.character.featureChoices) {
    if (!features.has(pick.feature)) continue;
    if ('valueText' in pick.payload) refs.add(pick.payload.valueText);
  }
  return (input.metamagics ?? []).filter((option) => refs.has(option.ref));
}

/** The same spell cast from a chosen slot. The row keyed by that exact level
 *  replaces the damage and heal; a level the pack does not describe keeps the
 *  base effect. The log names the slot level so an upcast is visible. */
export function spellCastAt(action: ActionDetail, slotLevel: number): ActionDetail {
  if (action.source !== 'spell') return action;
  if (action.slotLevel === undefined) return action;
  if (action.slotLevel === 0) return action;

  const row = (action.scaling ?? []).find((entry) => entry.level === slotLevel);
  const upcast: ActionDetail = {
    ...action,
    name: castName(action, slotLevel),
    costs: action.costs.map((cost) => slotCostAt(cost, slotLevel)),
  };
  if (row === undefined) return upcast;
  return {
    ...upcast,
    steps: scaledSteps(action.steps, row),
    separateDamage: scaledSeparate(action.separateDamage, row),
  };
}

function scaledSeparate(
  step: ActionStep | undefined,
  row: SheetSpellScaling,
): ActionStep | undefined {
  if (step === undefined) return undefined;
  const scaled = separateStep(row.damage, step.damageBonus);
  if (scaled === undefined) return step;
  return { ...scaled, ability: step.ability };
}

function castName(action: ActionDetail, slotLevel: number): DisplayText {
  if (slotLevel === action.slotLevel) return action.name;
  return message('action.spell.upcast', {
    name: plainText(action.name) ?? '',
    level: slotLevel,
  });
}

function slotCostAt(cost: ActionCost, slotLevel: number): ActionCost {
  if (cost.kind !== 'spell_slot') return cost;
  if (cost.pool === 'pact') {
    return {
      ...cost,
      level: slotLevel,
      label: message('action.spell.pactSlot', { level: slotLevel }),
    };
  }
  return {
    ...cost,
    level: slotLevel,
    label: message('action.spell.levelSlot', { level: slotLevel }),
  };
}

function scaledSteps(
  steps: readonly ActionStep[],
  row: SheetSpellScaling,
): ActionStep[] {
  let scaled = replaceDamage(steps, castDamage(row.damage));
  scaled = replaceHeal(scaled, row.heal);
  if (row.note !== null) scaled.push(noteStep(text(row.note)));
  return scaled;
}

/** An attack step carries its damage in place; a spell without an attack gets
 *  the row's damage entries as their own steps, replacing the base set. */
function replaceDamage(
  steps: readonly ActionStep[],
  damage: readonly SheetSpellDamage[],
): ActionStep[] {
  if (damage.length === 0) return [...steps];
  const hasAttack = steps.some((step) => step.kind === 'attack');
  if (hasAttack) {
    return steps.map((step) => {
      if (step.kind !== 'attack') return step;
      return { ...step, damage: [...damage] };
    });
  }
  const scaled: ActionStep[] = [];
  let inserted = false;
  for (const step of steps) {
    if (step.kind === 'damage') {
      if (inserted) continue;
      for (const entry of damage) scaled.push(damageStep(entry, step.damageBonus));
      inserted = true;
      continue;
    }
    scaled.push(step);
  }
  if (inserted) return scaled;
  for (const entry of damage) scaled.push(damageStep(entry, 0));
  return scaled;
}

function replaceHeal(steps: ActionStep[], heal: string | null): ActionStep[] {
  if (heal === null) return steps;
  const index = steps.findIndex((step) => step.kind === 'heal');
  if (index === -1) return [...steps, healStep(heal, 0)];
  return steps.map((step, position) => {
    if (position !== index) return step;
    return { ...step, dice: heal };
  });
}

/** A spell no class gave is cast from whatever slots the character has. Null
 *  when there are none. */
function slotPoolFor(
  classes: readonly SheetClassContent[],
  spell: SheetSpellContent,
  caster: SheetClassContent | undefined,
): 'spellcasting' | 'pact' | null {
  if (caster?.castingProgression === 'pact') return 'pact';
  const casts = caster !== undefined && caster.castingProgression !== 'none';
  if (casts || !spell.granted) return 'spellcasting';
  const progressions = classes.map((entry) => entry.castingProgression);
  if (progressions.some((entry) => entry !== 'none' && entry !== 'pact')) return 'spellcasting';
  if (progressions.includes('pact')) return 'pact';
  return null;
}

function spellSlotCost(
  spell: SheetSpellContent,
  pool: 'spellcasting' | 'pact' | null,
): ActionCost | null {
  if (spell.level === 0 || pool === null) return null;
  const label =
    pool === 'pact'
      ? message('action.spell.pactSlot', { level: spell.level })
      : message('action.spell.levelSlot', { level: spell.level });
  return {
    kind: 'spell_slot',
    label,
    resource: null,
    level: spell.level,
    amount: 1,
    pool,
  };
}

function spellNote(
  spell: SheetSpellContent,
  caster: SheetClassContent | undefined,
  ability: AbilityCode | null,
  freeCast: 'at_will' | 'short_rest' | 'long_rest' | null = null,
): DisplayText | null {
  const notes: DisplayText = [];
  if (spell.granted) notes.push(...message('action.spell.granted'));
  if (spell.ritual) notes.push(...message('action.spell.ritual'));
  if (freeCast !== null) notes.push(...message(FREE_CAST_KEYS[freeCast]));
  if (caster === undefined && ability !== null) {
    notes.push(...message('action.spell.castWith', { ability }));
  }
  return notes.length === 0 ? null : notes;
}

const FREE_CAST_KEYS: Record<'at_will' | 'short_rest' | 'long_rest', MessageKey> = {
  at_will: 'action.spell.freeAtWill',
  short_rest: 'action.spell.freeShortRest',
  long_rest: 'action.spell.freeLongRest',
};

/** A cantrip's scaling is keyed by character level; take the highest row the
 *  character has reached. A leveled spell's scaling waits for a slot choice. */
function cantripScaling(spell: SheetSpellContent, level: number): SheetSpellScaling {
  if (spell.level !== 0) return { level: 0, damage: [], heal: null, note: null };
  let best: SheetSpellScaling | null = null;
  for (const row of spell.scaling) {
    if (row.level > level) continue;
    if (best === null || row.level > best.level) best = row;
  }
  return best ?? { level: 0, damage: [], heal: null, note: null };
}

function characterLevel(character: Character): number {
  return character.classes.reduce((sum, entry) => sum + entry.level, 0);
}

/** A spell a lineage, legacy or feat grants is cast with the ability the
 *  player chose for that trait, whatever the character's classes use. */
function chosenGrantAbility(character: Character, spell: SheetSpellContent): AbilityCode | null {
  const feats = ownedFeatRefs(character);
  if (!spell.granted) return null;
  for (const choice of character.featureChoices) {
    if (choice.choiceKey !== 'casting-ability') continue;
    if (spell.grantedBy !== undefined && choice.feature !== spell.grantedBy) continue;
    if (spell.grantedBy === undefined && feats.has(choice.feature)) continue;
    if ('ability' in choice.payload) return choice.payload.ability;
  }
  return null;
}

function highestCastingAbility(input: ActionInput): AbilityCode | null {
  let best: AbilityCode | null = null;
  for (const entry of input.classes) {
    if (entry.spellcastingAbility === null) continue;
    if (best === null) {
      best = entry.spellcastingAbility;
      continue;
    }
    if (
      modifierOf(input.character, entry.spellcastingAbility, input.effects ?? []) >
      modifierOf(input.character, best, input.effects ?? [])
    ) {
      best = entry.spellcastingAbility;
    }
  }
  return best;
}

function damageStep(damage: SheetSpellDamage, damageBonus: number): ActionStep {
  return {
    kind: 'damage',
    label: [],
    ability: null,
    proficiency: 'none',
    bonus: 0,
    damageBonus,
    dc: null,
    damage: [damage],
    dice: damage.dice,
    note: null,
    duration: null,
    condition: null,
    effect: null,
    concentration: false,
    resource: null,
    amount: null,
  };
}

function healStep(dice: string, damageBonus: number): ActionStep {
  return {
    kind: 'heal',
    label: [],
    ability: null,
    proficiency: 'none',
    bonus: 0,
    damageBonus,
    dc: null,
    damage: [],
    dice,
    note: null,
    duration: null,
    condition: null,
    effect: null,
    concentration: false,
    resource: null,
    amount: null,
  };
}

function concentrationStep(
  name: string,
  duration: PackDuration | null,
): ActionStep {
  return {
    kind: 'apply_effect',
    label: text(name),
    ability: null,
    proficiency: 'none',
    bonus: 0,
    damageBonus: 0,
    dc: null,
    damage: [],
    dice: null,
    note: null,
    duration,
    condition: null,
    effect: null,
    concentration: true,
    resource: null,
    amount: null,
  };
}

function isSelfRange(range: string): boolean {
  return /^(self|lanzador)\b/i.test(range);
}

/** A spell that ships its own effect starts that effect, not a bare note. The
 *  effect stays off the sheet until this step creates the active row. */
function spellEffectStep(effect: SheetEffect, spell: SheetSpellContent): ActionStep {
  return {
    askOnSelf: !isSelfRange(spell.range),
    kind: 'apply_effect',
    label: text(effect.name),
    ability: null,
    proficiency: 'none',
    bonus: 0,
    damageBonus: 0,
    dc: null,
    damage: [],
    dice: null,
    note: null,
    duration: spell.durationRounds === null ? null : durationFromRounds(spell.durationRounds),
    condition: null,
    effect: effect.ref,
    concentration: spell.concentration,
    resource: null,
    amount: null,
  };
}

function attackStep(spec: AttackSpec): ActionStep {
  return {
    kind: 'attack',
    label: spec.label,
    ability: spec.ability,
    proficiency: spec.proficiency,
    weaponRange: spec.weaponRange,
    twoHanded: spec.twoHanded,
    bonus: spec.bonus ?? 0,
    damageBonus: spec.damageBonus,
    dc: null,
    damage: [{ dice: spec.damageDice, type: spec.damageType }],
    dice: null,
    note: null,
    duration: null,
    condition: null,
    effect: null,
    concentration: false,
    resource: null,
    amount: null,
  };
}

function noteStep(value: DisplayText): ActionStep {
  return {
    kind: 'note',
    label: value,
    ability: null,
    proficiency: 'none',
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
  };
}

/** The flat part of a reaction's reduction: Deflect Attacks adds the DEX
 *  modifier and the Monk level, Slow Fall five times the Monk level. The dice
 *  stay separate so the sheet rolls them. */
export function mitigationFlat(
  mitigation: SheetActionMitigation,
  context: ResourceContext,
): number {
  let total = 0;
  if (mitigation.ability !== null) {
    total += context.abilityModifier(mitigation.ability);
  }
  if (mitigation.classRef !== null) {
    total += context.classLevel(mitigation.classRef) * mitigation.multiplier;
  }
  return total;
}

/** The bonus a reroll adds to its new d20, read from the same terms a resource
 *  maximum uses. A kind whose reference is missing contributes nothing. */
export function rerollBonus(
  reroll: SheetActionReroll,
  context: ResourceContext,
): number {
  const read = REROLL_BONUS[reroll.bonusKind];
  return read(reroll, context);
}

type RerollReader = (
  reroll: SheetActionReroll,
  context: ResourceContext,
) => number;

const REROLL_BONUS: Record<RerollBonusKind, RerollReader> = {
  constant: (reroll) => reroll.amount ?? 0,
  class_level: (reroll, context) => context.classLevel(reroll.classRef ?? ''),
  character_level: (_reroll, context) => context.characterLevel,
  half_level: (reroll, context) =>
    Math.floor(context.classLevel(reroll.classRef ?? '') / 2),
  ability_modifier: (reroll, context) =>
    reroll.ability === null ? 0 : context.abilityModifier(reroll.ability),
  proficiency_bonus: (_reroll, context) => context.proficiencyBonus,
};
