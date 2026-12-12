import { EN } from '../i18n/en';
import { ES } from '../i18n/es';
import { translate, type MessageRef } from '../i18n/messages';
import {
  ABILITY_NAMES,
  ACTIVATION_LABELS,
  ARMOUR_LABELS,
  CONDITION_NAMES,
  DAMAGE_NAMES,
  DEATH_SAVE_KEYS,
  DURATION_LABELS,
  EXPIRY_LABELS,
  INTERVAL_LABELS,
  RECOVERY_LABELS,
  RELATION_LABELS,
  ROLL_KIND_LABELS,
  SCOPE_LABELS,
  SENSE_LABELS,
  SOURCE_LABELS,
  SPEED_LABELS,
  WEAPON_LABELS,
  WEAPON_PROPERTY_NAMES,
  abilityText,
  bonusText,
  conditionLabel,
  damageLabel,
  damageText,
  join,
  shortRef,
  withDcLine,
} from './sheetText';

const english = (message: MessageRef): string => translate(EN, message);
const spanish = (message: MessageRef): string => translate(ES, message);

const maps: Record<string, Readonly<Record<string, string | undefined>>> = {
  ABILITY_NAMES,
  ACTIVATION_LABELS,
  ARMOUR_LABELS,
  CONDITION_NAMES,
  DAMAGE_NAMES,
  DEATH_SAVE_KEYS,
  DURATION_LABELS,
  EXPIRY_LABELS,
  INTERVAL_LABELS,
  RECOVERY_LABELS,
  RELATION_LABELS,
  ROLL_KIND_LABELS,
  SCOPE_LABELS,
  SENSE_LABELS,
  SOURCE_LABELS,
  SPEED_LABELS,
  WEAPON_LABELS,
  WEAPON_PROPERTY_NAMES,
};

describe('sheet label maps', () => {
  for (const [name, map] of Object.entries(maps)) {
    it(`${name} names only keys both catalogues hold`, () => {
      for (const key of Object.values(map)) {
        expect(EN).toHaveProperty(key as string);
        expect(ES).toHaveProperty(key as string);
      }
    });
  }
});

describe('sheet text builders', () => {
  it('names an ability, or nothing when there is none', () => {
    expect(abilityText('STR', english)).toBe('Strength');
    expect(abilityText('STR', spanish)).toBe('Fuerza');
    expect(abilityText(null, english)).toBeNull();
  });

  it('prints each damage entry with its type, joined by plus', () => {
    const damage = [
      { dice: '2d6', type: 'fire' },
      { dice: '1d4', type: 'homebrew-ice' },
    ];
    expect(damageText(damage, english)).toBe('2d6 Fire + 1d4 homebrew ice');
    expect(damageText([], english)).toBe('');
  });

  it('keeps an unknown damage type or condition as its own slug', () => {
    expect(damageLabel('fire', spanish)).toBe('Fuego');
    expect(damageLabel('void-fire', english)).toBe('void fire');
    expect(conditionLabel('srd-5.2.1/poisoned', spanish)).toBe('Envenenado');
    expect(conditionLabel('pack/cursed-sleep', english)).toBe('cursed sleep');
  });

  it('signs a bonus and leaves zero blank', () => {
    expect(bonusText(0)).toBe('');
    expect(bonusText(3)).toBe(' +3');
    expect(bonusText(-2)).toBe(' -2');
  });

  it('adds the DC to a line only when there is one', () => {
    expect(withDcLine('Save', null, english)).toBe('Save');
    expect(withDcLine('Save', 14, english)).toBe('Save · DC 14');
    expect(withDcLine('Save', 14, spanish)).toBe('Save · CD 14');
  });

  it('shortens a ref to its last segment and drops the dashes', () => {
    expect(shortRef('srd-5.2.1/sleight-of-hand')).toBe('sleight of hand');
    expect(shortRef('plain')).toBe('plain');
  });

  it('joins the parts that hold something', () => {
    expect(join('a', null, '', undefined, 'b')).toBe('a · b');
  });
});
