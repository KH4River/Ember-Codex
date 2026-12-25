import type { PackArmour, PackWeapon } from '../models/ContentPack';
import { ARMOUR_TYPES, type CustomItemInput, type ItemFormOptions } from '../models/CustomItem';
import type { Translate } from '../packs/diagnostics';
import { actionEntry } from './itemActionFields';
import * as edits from './itemDraft';
import { damageModifierFields, damageOptions, effectEntry } from './itemEffectFields';
import {
  choiceField,
  codeOptions,
  label,
  manyField,
  numberField,
  optionalChoice,
  optionalNumber,
  optionalText,
  refOptions,
  section,
  textField,
  toggleField,
  type ItemAdd,
  type ItemEntry,
  type ItemField,
  type ItemSection,
  type ItemToggle,
} from './itemFieldKinds';

export type * from './itemFieldKinds';

/** A block that is switched on as a whole. */
export interface ItemBlock {
  toggle: ItemToggle;
  fields: ItemField[];
}

/** The item form as both apps draw it: what is shown for this draft, and what
 *  each press does to it. */
export interface ItemFields {
  basics: ItemField[];
  flags: ItemField[];
  weapon: ItemBlock;
  armour: ItemBlock;
  damage: ItemSection;
  effects: ItemEntry[];
  addEffect: ItemAdd;
  actions: ItemEntry[];
  addAction: ItemAdd;
}

interface Context {
  draft: CustomItemInput;
  options: ItemFormOptions;
  t: Translate;
}

export function itemFields(
  draft: CustomItemInput,
  full: boolean,
  options: ItemFormOptions,
  t: Translate
): ItemFields {
  const context = { draft, options, t };
  return {
    basics: basicFields(context),
    flags: flagFields(context),
    weapon: weaponBlock(context),
    armour: armourBlock(context),
    damage: damageSection(context),
    effects: (draft.effects ?? []).map((effect, ei) =>
      effectEntry({ effect, ei, full, options, t })
    ),
    addEffect: { label: label(t, 'homebrew.itemForm.addEffect'), edit: edits.addEffect() },
    actions: (draft.actions ?? []).map((action, ai) =>
      actionEntry({ draft, action, ai, full, options, t })
    ),
    addAction: { label: label(t, 'homebrew.itemForm.addAction'), edit: edits.addAction() },
  };
}

function basicFields({ draft, t }: Context): ItemField[] {
  return [
    textField(label(t, 'homebrew.itemForm.name'), draft.name, (name) => edits.patchItem({ name }), {
      wide: true,
      required: true,
    }),
    textField(
      label(t, 'homebrew.itemForm.description'),
      draft.description,
      (description) => edits.patchItem({ description }),
      { wide: true, multiline: true }
    ),
    numberField(
      label(t, 'homebrew.itemForm.weight'),
      draft.weight,
      (weight) => edits.patchItem({ weight }),
      { min: 0, step: 0.5 }
    ),
    numberField(
      label(t, 'homebrew.itemForm.cost'),
      draft.costCp,
      (costCp) => edits.patchItem({ costCp }),
      { min: 0 }
    ),
  ];
}

function flagFields({ draft, t }: Context): ItemField[] {
  return [
    toggleField(
      label(t, 'homebrew.itemForm.attunement'),
      draft.requiresAttunement,
      (requiresAttunement) => edits.patchItem({ requiresAttunement })
    ),
    toggleField(
      label(t, 'homebrew.itemForm.magical'),
      draft.isMagicalItem === true,
      (isMagicalItem) => edits.patchItem({ isMagicalItem })
    ),
    toggleField(
      label(t, 'homebrew.itemForm.isAmmunition'),
      draft.ammunition === true,
      (ammunition) => edits.patchItem({ ammunition })
    ),
  ];
}

function weaponBlock(context: Context): ItemBlock {
  const { draft, t } = context;
  const toggle = toggleField(
    label(t, 'homebrew.itemForm.weapon'),
    draft.weapon !== undefined,
    edits.toggleWeapon
  );
  if (draft.weapon === undefined) return { toggle, fields: [] };
  return { toggle, fields: weaponFields(context, draft.weapon) };
}

function weaponFields(context: Context, weapon: PackWeapon): ItemField[] {
  return [
    ...damageFields(context, weapon),
    ...handlingFields(context, weapon),
    ...rangeFields(context, weapon),
    ...ammunitionFields(context, weapon),
  ];
}

function damageFields(context: Context, weapon: PackWeapon): ItemField[] {
  const { options, t } = context;
  return [
    choiceField(
      label(t, 'homebrew.itemForm.category'),
      weapon.category,
      codeOptions(options.categories),
      (category) => edits.patchWeapon({ category })
    ),
    choiceField(
      label(t, 'homebrew.itemForm.damageType'),
      weapon.damageType,
      damageOptions(context),
      (damageType) => edits.patchWeapon({ damageType })
    ),
    textField(
      label(t, 'homebrew.itemForm.damageDice'),
      weapon.damageDice,
      (damageDice) => edits.patchWeapon({ damageDice }),
      { placeholder: '1d8' }
    ),
    optionalText(
      label(t, 'homebrew.itemForm.versatileDice'),
      weapon.versatileDice,
      (versatileDice) => edits.patchWeapon({ versatileDice }),
      { placeholder: '1d10' }
    ),
  ];
}

function handlingFields({ options, t }: Context, weapon: PackWeapon): ItemField[] {
  return [
    optionalChoice(
      label(t, 'homebrew.itemForm.mastery'),
      weapon.masteryProperty,
      label(t, 'homebrew.itemForm.none'),
      codeOptions(options.masteries),
      (masteryProperty) => edits.patchWeapon({ masteryProperty })
    ),
    manyField(
      label(t, 'homebrew.itemForm.properties'),
      weapon.properties,
      codeOptions(options.properties),
      (properties) => edits.patchWeapon({ properties })
    ),
    numberField(
      label(t, 'homebrew.itemForm.attackBonus'),
      weapon.attackBonus ?? 0,
      (attackBonus) => edits.patchWeapon({ attackBonus }),
      { min: 0 }
    ),
    numberField(
      label(t, 'homebrew.itemForm.damageBonus'),
      weapon.damageBonus ?? 0,
      (damageBonus) => edits.patchWeapon({ damageBonus }),
      { min: 0 }
    ),
  ];
}

function rangeFields({ t }: Context, weapon: PackWeapon): ItemField[] {
  const end = (key: 'range' | 'thrownRange', part: 'normal' | 'long', text: string) =>
    optionalNumber(
      text,
      edits.rangePart(weapon, key, part),
      (value) => edits.patchRange(key, part, value ?? 0),
      { min: 1 }
    );
  return [
    end('range', 'normal', label(t, 'homebrew.itemForm.range')),
    end('range', 'long', label(t, 'homebrew.itemForm.rangeLong')),
    end('thrownRange', 'normal', label(t, 'homebrew.itemForm.thrownRange')),
    end('thrownRange', 'long', label(t, 'homebrew.itemForm.thrownLong')),
  ];
}

/** Offered only when some ammunition is installed. */
function ammunitionFields({ options, t }: Context, weapon: PackWeapon): ItemField[] {
  if (options.ammunition.length === 0) return [];
  return [
    optionalChoice(
      label(t, 'homebrew.itemForm.ammunitionRef'),
      weapon.ammunition,
      label(t, 'homebrew.itemForm.none'),
      refOptions(options.ammunition),
      (ammunition) => edits.patchWeapon({ ammunition })
    ),
  ];
}

function armourBlock(context: Context): ItemBlock {
  const { draft, t } = context;
  const toggle = toggleField(
    label(t, 'homebrew.itemForm.armour'),
    draft.armour !== undefined,
    edits.toggleArmour
  );
  if (draft.armour === undefined) return { toggle, fields: [] };
  return { toggle, fields: armourFields(context, draft.armour) };
}

function armourFields({ t }: Context, armour: PackArmour): ItemField[] {
  return [
    choiceField(
      label(t, 'homebrew.itemForm.armourType'),
      armour.armourType,
      codeOptions(ARMOUR_TYPES),
      (armourType) => edits.patchArmour({ armourType })
    ),
    numberField(
      label(t, 'homebrew.itemForm.baseAc'),
      armour.baseAc,
      (baseAc) => edits.patchArmour({ baseAc }),
      { min: 0 }
    ),
    optionalNumber(
      label(t, 'homebrew.itemForm.maxDex'),
      armour.maxDexBonus,
      (maxDexBonus) => edits.patchArmour({ maxDexBonus }),
      { min: 0 }
    ),
    optionalNumber(
      label(t, 'homebrew.itemForm.strength'),
      armour.strength,
      (strength) => edits.patchArmour({ strength }),
      { min: 1 }
    ),
    toggleField(
      label(t, 'homebrew.itemForm.stealth'),
      armour.stealthDisadvantage,
      (stealthDisadvantage) => edits.patchArmour({ stealthDisadvantage })
    ),
  ];
}

function damageSection(context: Context): ItemSection {
  const { draft, t } = context;
  const add = {
    label: label(t, 'homebrew.itemForm.addDamageModifier'),
    edit: edits.addDamageModifier(),
  };
  return section('damage', label(t, 'homebrew.itemForm.damageModifiers'), {
    adds: [add],
    rows: (draft.damageModifiers ?? []).map((row, at) => ({
      title: null,
      fields: [
        ...damageModifierFields(context, row, (change) => edits.patchDamageModifier(at, change)),
        optionalText(
          label(t, 'homebrew.itemForm.conditionsNote'),
          row.conditionsNote,
          (conditionsNote) => edits.patchDamageModifier(at, { conditionsNote }),
          { wide: true }
        ),
      ],
      adds: [],
      rows: [],
      remove: edits.removeDamageModifier(at),
    })),
  });
}
