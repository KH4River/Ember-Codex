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
  conditionLabel,
  conditionTiming,
  damageLabel,
  effectTiming,
  join,
  rangeText,
  shortRef,
  resourcePipLabel,
  slotPipLabel,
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
  it('keeps an unknown damage type or condition as its own slug', () => {
    expect(damageLabel('fire', spanish)).toBe('Fuego');
    expect(damageLabel('void-fire', english)).toBe('void fire');
    expect(conditionLabel('srd-5.2.1/poisoned', spanish)).toBe('Envenenado');
    expect(conditionLabel('pack/cursed-sleep', english)).toBe('cursed sleep');
  });

  it('shortens a ref to its last segment and drops the dashes', () => {
    expect(shortRef('srd-5.2.1/sleight-of-hand')).toBe('sleight of hand');
    expect(shortRef('plain')).toBe('plain');
  });

  it('joins the parts that hold something', () => {
    expect(join('a', null, '', undefined, 'b')).toBe('a · b');
  });

  it('says how long an effect has left, or what kind of duration it is', () => {
    const base = { durationKind: 'until_rest', expiresOn: 'turn_end' } as const;

    expect(effectTiming({ ...base, remaining: null }, english)).toBe('Until a rest');
    expect(effectTiming({ ...base, remaining: 3 }, english)).toBe(
      '3 rounds · ends at end of turn',
    );
  });

  it('says how long a condition has left', () => {
    expect(conditionTiming({ remainingRounds: null }, english)).toBe('No duration');
    expect(conditionTiming({ remainingRounds: 1 }, english)).toBe('1 round left');
  });

  it('prints the range an action has, or nothing', () => {
    expect(rangeText({ range: { normal: 5, long: null } }, english)).toBe('5 ft.');
    expect(rangeText({ range: { normal: 20, long: 60 } }, english)).toBe('20/60 ft.');
    expect(rangeText({ rangeText: 'Self', range: null }, english)).toBe('Self');
    expect(rangeText({}, english)).toBeNull();
  });
});

describe('pip labels', () => {
  it('says what a press on a pip does', () => {
    expect(resourcePipLabel('Rage', { used: true, change: -1 }, english)).toBe('Regain one Rage');
    expect(resourcePipLabel('Rage', { used: false, change: 1 }, english)).toBe('Spend one Rage');
    expect(slotPipLabel(2, { used: false, change: 1 }, english)).toBe('Spend a slot of 2');
    expect(slotPipLabel(2, { used: true, change: -1 }, english)).toBe('Regain a slot of 2');
  });
});
