import type { AbilityCode, PackEffect, PackFeature, PackFeatureChoice } from '../models/ContentPack';
import type { PackAbilityAction } from '../models/Sheet';

/** Every sentence the import can translate, each taken whole. A sentence that
 *  none of them takes is left in doubt, so a limit or a number added to a known
 *  one can never pass unread. Each is matched against the sentence squeezed,
 *  with no full stop. */

export interface Trait { species: string; feature: PackFeature }

/** What one sentence gives. An empty part changes nothing on the sheet. */
export interface Part {
  effect?: Partial<PackEffect>;
  choice?: PackFeatureChoice;
  /** What the action grants while it lasts. */
  opens?: Partial<PackEffect>;
  /** The sentence limits the trait's uses. */
  uses?: true;
  action?: Partial<Omit<PackAbilityAction, 'key' | 'name' | 'costs'>>;
}

export interface Wording { says: RegExp; gives(found: RegExpExecArray, trait: Trait): Part | undefined }

const nothing = () => ({});

/** Rules for play, which the sheet keeps as text. */
const AT_THE_TABLE: RegExp[] = [
  /^(?:youalso|you)haveadvantageonsavingthrowsyoumaketoavoidorendthe\w+condition$/,
  /^youdon'tneedtosleep,andmagiccan'tputyoutosleep$/,
  /^youcanfinishalongrestin4hoursifyouspendthosehoursinatrancelikemeditation,duringwhichyouretainconsciousness$/,
  /^youhaveadvantageonanyabilitycheckyoumaketoendthegrappledcondition$/,
  /^youalsocountasonesizelargerwhendeterminingyourcarryingcapacity$/,
  /^youcanmovethroughthespaceofanycreaturethatisasizelargerthanyou,butyoucan'tstopinthesamespace$/,
  /^youcantakethehideactionevenwhenyouareobscuredonlybyacreaturethatisatleastonesizelargerthanyou$/,
];

const ABILITIES: Record<string, AbilityCode> = {
  strength: 'STR', dexterity: 'DEX', constitution: 'CON', intelligence: 'INT', wisdom: 'WIS', charisma: 'CHA',
};
/** The skills of the rules, which no book adds to. */
const SKILLS = [
  'acrobatics', 'animal-handling', 'arcana', 'athletics', 'deception', 'history', 'insight', 'intimidation', 'investigation',
  'medicine', 'nature', 'perception', 'performance', 'persuasion', 'religion', 'sleight-of-hand', 'stealth', 'survival',
];
const DAMAGE = 'acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder';

const EFFECTS: Wording[] = [
  { says: /^youhavedarkvisionwitharangeof(\d+)feet$/,
    gives: (found) => ({ effect: { senses: [{ kind: 'darkvision', rangeFeet: Number(found[1]) }] } }) },
  { says: new RegExp(`^youhaveresistanceto(${DAMAGE})damage$`),
    gives: (found) => ({ effect: { damageModifiers: [{ damageType: found[1]!, relation: 'resistant' }] } }) },
  { says: /^yourhitpointmaximumincreasesby(\d+),anditincreasesby(\d+)againwheneveryougainalevel$/, gives: perLevel },
  { says: /^youhaveadvantageon([a-z,]+)savingthrows$/, gives: advantageOnSaves },
  { says: /^whenyourolla1onthed20ofad20test,youcanrerollthedie,andyoumustusethenewroll$/,
    gives: () => ({ effect: { traits: [{ kind: 'reroll_ones' }] } }) },
  { says: /^yougainheroicinspirationwheneveryoufinishalongrest$/,
    gives: () => ({ effect: { traits: [{ kind: 'long_rest_inspiration' }] } }) },
];

/** Both numbers are the one the sheet adds at each level. */
function perLevel(found: RegExpExecArray): Part | undefined {
  if (found[1] !== found[2]) {
    return undefined;
  }
  return { effect: { hpMaxPerLevel: Number(found[1]) } };
}

function advantageOnSaves(found: RegExpExecArray): Part | undefined {
  const named = found[1]!.split(/,and|,|and/);
  if (named.some((one) => !ABILITIES[one])) {
    return undefined;
  }
  return { effect: { rollModifiers: named.map((one) => ({ scope: 'save', kind: 'advantage', ability: ABILITIES[one]! })) } };
}

const CHOICES: Wording[] = [
  { says: /^youhaveproficiencyinthe([a-z,]+)skill$/, gives: amongSkills },
  { says: /^yougainproficiencyinoneskillofyourchoice$/, gives: () => ({ choice: { key: 'skill', kind: 'skill', choose: 1 } }) },
  { says: /^yougainanoriginfeatofyourchoice(?:\(see[^)]*\))?$/,
    gives: () => ({ choice: { key: 'origin-feat', kind: 'origin_feat', choose: 1 } }) },
  { says: /^skilledisrecommended$/, gives: nothing },
];

/** A list with commas, so no skill's own "or" splits it. */
function amongSkills(found: RegExpExecArray): Part | undefined {
  const named = found[1]!.split(/,or|,/).map((one) => SKILLS.find((skill) => skill.replace(/-/g, '') === one));
  if (named.includes(undefined)) {
    return undefined;
  }
  return { choice: { key: 'skill', kind: 'skill', choose: 1, options: named.map((skill) => ({ skill: `srd-5.2.1/${skill}` })) } };
}

/** What limits a trait's uses is read from all its sentences together. */
const LIMITS: RegExp[] = [
  /^youcanuse(?:thistrait|thisbonusaction)anumberoftimesequaltoyourproficiencybonus,andyouregainallexpendeduseswhenyoufinisha(?:shortor)?longrest$/,
  /^onceyouusethistrait,youcan't(?:useit|doso)againuntilyoufinisha(?:shortor)?longrest$/,
];

const ACTIONS: Wording[] = [
  { says: /^youcantakethedashactionasabonusaction$/,
    gives: () => ({ action: { activation: 'bonus_action', note: 'Take the Dash action.' } }) },
  { says: /^whenyoudoso,yougainanumberoftemporaryhitpointsequaltoyourproficiencybonus$/,
    gives: () => ({ action: { steps: [
      { kind: 'heal', dice: '0', temporary: true, target: 'self', bonus: { kind: 'proficiency_bonus' } },
    ] } as Part['action'] }) },
  { says: /^whenyouarereducedto0hitpointsbutnotkilledoutright,youcandropto1hitpointinstead$/,
    gives: () => ({ action: { activation: 'free', whenDown: true, steps: [{ kind: 'heal', dice: '1', target: 'self' }] } }) },
  { says: /^asabonusaction,yougaintremorsensewitharangeof(\d+)feetfor(\d+)minutes$/, gives: senseForMinutes },
  { says: /^youmustbeonastonesurfaceortouchingastonesurfacetousethistremorsense$/, gives: nothing },
  { says: /^thestonecanbenaturalorworked$/, gives: nothing },
];

function senseForMinutes(found: RegExpExecArray, { feature }: Trait): Part {
  const duration = { kind: 'minutes' as const, amount: Number(found[2]), expiresOn: 'turn_end' as const };
  return {
    action: { activation: 'bonus_action', steps: [{ kind: 'apply_effect', effect: feature.key, duration }] },
    opens: { senses: [{ kind: 'tremorsense', rangeFeet: Number(found[1]) }] },
  };
}

export const WORDINGS: Wording[] = [
  ...AT_THE_TABLE.map((says) => ({ says, gives: nothing })),
  ...LIMITS.map((says) => ({ says, gives: (): Part => ({ uses: true }) })),
  ...EFFECTS,
  ...CHOICES,
  ...ACTIONS,
];
