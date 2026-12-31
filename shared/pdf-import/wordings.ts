import type {
  AbilityCode, PackEffect, PackFeature, PackFeatureChoice, PackInvocationSpell, PackMetamagicEffect,
} from '../models/ContentPack';
import type { PackAbilityAction } from '../models/Sheet';
import type { SpellName } from './classParts';
import { squeeze } from './prose';

/** Every sentence the import can translate, each taken whole. A sentence that
 *  none of them takes is left in doubt, so a limit or a number added to a known
 *  one can never pass unread. Each is matched against the sentence squeezed,
 *  with no full stop. */

export interface Trait {
  species: string;
  feature: PackFeature;
  /** The spells a sentence may name. */
  spells?: SpellName[];
  /** A whole entry's text, whose benefits run under headings of their own. */
  prose?: boolean;
}

/** What one sentence gives. An empty part changes nothing on the sheet. */
export interface Part {
  effect?: Partial<PackEffect>;
  choice?: PackFeatureChoice;
  /** The sentence lets the cantrips of this class list be swapped. */
  swaps?: string;
  /** A spell cast without a slot; `pool` where one use a day counts it. */
  free?: PackInvocationSpell;
  pool?: true;
  /** The free cast's dice count as their highest. */
  dice?: true;
  /** What a Metamagic option changes about a cast, and the points it names. */
  cast?: PackMetamagicEffect;
  points?: number;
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

export const ABILITIES: Record<string, AbilityCode> = {
  strength: 'STR', dexterity: 'DEX', constitution: 'CON', intelligence: 'INT', wisdom: 'WIS', charisma: 'CHA',
};
/** The skills of the rules, which no book adds to. */
export const SKILLS = [
  'acrobatics', 'animal-handling', 'arcana', 'athletics', 'deception', 'history', 'insight', 'intimidation', 'investigation',
  'medicine', 'nature', 'perception', 'performance', 'persuasion', 'religion', 'sleight-of-hand', 'stealth', 'survival',
];
export const DAMAGE = 'acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder';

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
export const LIMITS: RegExp[] = [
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

const plus = (effect: Partial<PackEffect>) => () => ({ effect });

const FEAT_EFFECTS: Wording[] = [
  { says: /^whenyourollinitiative,youcanaddyourproficiencybonustotheroll$/,
    gives: plus({ rollModifiers: [{ scope: 'initiative', kind: 'proficiency' }] }) },
  { says: /^yougaina\+2bonustoattackrollsyoumakewithrangedweapons$/,
    gives: plus({ rollModifiers: [{ scope: 'weapon_attack', kind: 'flat', amount: 2, weaponRange: 'ranged' }] }) },
  { says: /^whileyou'rewearinglight,medium,orheavyarmor,yougaina\+1bonustoarmorclass$/,
    gives: plus({ armourClass: { kind: 'bonus', base: 1, requiresArmour: true } }) },
  { says: /^whenyourolldamageforanattackyoumakewithameleeweaponthatyouareholdingwithtwohands,youcantreatany1or2onadamagedieasa3$/,
    gives: plus({ weaponStyle: { twoHandedMinimum: 3 } }) },
  { says: /^theweaponmusthavethetwohandedorversatilepropertytogainthisbenefit$/, gives: nothing },
  { says: /^whenyoumakeanextraattackasaresultofusingaweaponthathasthelightproperty,youcanaddyourabilitymodifiertothedamageofthatattackifyouaren'talreadyaddingittothedamage$/,
    gives: plus({ weaponStyle: { offHandModifier: true } }) },
  { says: /^you'vetrainedtodealparticularlydamagingstrikes$/, gives: nothing },
  { says: /^onceperturnwhenyouhitatargetwithaweapon,youcanrolltheweapon'sdamagedicetwiceanduseeitherrollagainstthetarget$/,
    gives: plus({ rollModifiers: [{ scope: 'weapon_damage', kind: 'reroll_higher', limit: 'turn' }] }) },
  { says: /^youhavetruesightwitharangeof(\d+)feet$/,
    gives: (found) => ({ effect: { senses: [{ kind: 'truesight', rangeFeet: Number(found[1]) }] } }) },
  { says: /^wheneveryoucastaspellwithalevel1(?:–|-)?4spellslot,roll1d4$/, gives: nothing },
  { says: /^ifthenumberyourollisthesameastheslot'slevel,theslotisn'texpended$/,
    gives: plus({ traits: [{ kind: 'spell_recall' }] }) },
  { says: /^yourspeedincreasesby(\d+)feet$/,
    gives: (found) => ({ effect: { speeds: [{ kind: 'walk', speedDelta: Number(found[1]) }] } }) },
  { says: /^yougainthefollowingbenefits$/, gives: nothing },
];

const COUNTS: Record<string, number> = { one: 1, two: 2, three: 3 };

const FEAT_CHOICES: Wording[] = [
  { says: /^increaseoneabilityscoreofyourchoiceby1,toamaximumof(\d+)$/,
    gives: (found) => abilityIncrease(Object.keys(ABILITIES), found[1]!) },
  { says: /^increaseyour([a-z,]+)scoreby1,toamaximumof(\d+)$/,
    gives: (found) => abilityIncrease(found[1]!.split(/,or|,|or/), found[2]!) },
  { says: /^yougainproficiencyinanycombinationof(one|two|three)skillsortoolsofyourchoice$/,
    gives: (found) => ({ choice: { key: 'proficiencies', kind: 'skill_or_tool', choose: COUNTS[found[1]!]! } }) },
  { says: /^youlearn(one|two|three)(cleric|druid|wizard)cantripsofyourchoice$/,
    gives: (found) => ({ choice: {
      key: 'cantrips', kind: 'spell', choose: COUNTS[found[1]!]!, spellClass: `srd-5.2.1/${found[2]}`,
      minSpellLevel: 0, maxSpellLevel: 0,
    } }) },
  { says: /^theycountas(?:paladinspellsforyou,andcharisma|rangerspellsforyou,andwisdom)isyourspellcastingabilityforthem$/, gives: nothing },
  { says: /^wheneveryougaina(?:paladin|ranger)level,youcanreplaceoneofthesecantripswithanother(cleric|druid)cantrip$/,
    gives: (found) => ({ swaps: found[1]! }) },
];

function abilityIncrease(named: string[], cap: string): Part | undefined {
  if (named.some((one) => !ABILITIES[one])) {
    return undefined;
  }
  const options = named.map((one) => ({ ability: ABILITIES[one]! }));
  return { choice: { key: 'ability', kind: 'ability', choose: 1, options, abilityBonus: 1, abilityMax: Number(cap) } };
}

function spellNamed(written: string, { spells = [] }: Trait): string | undefined {
  return spells.find(({ name }) => squeeze(name) === written)?.ref;
}

function atWill(found: RegExpExecArray, trait: Trait): Part | undefined {
  const spell = spellNamed(found[1]!, trait);
  return spell ? { free: { spell, interval: 'at_will' } } : undefined;
}

function onceADay(found: RegExpExecArray, trait: Trait): Part | undefined {
  const spell = spellNamed(found[1]!, trait);
  return spell ? { free: { spell, interval: 'long_rest' }, pool: true } : undefined;
}

const INVOCATIONS: Wording[] = [
  { says: /^youcancast([a-z']+?)(?:onyourself)?withoutexpendingaspellslot$/, gives: atWill },
  { says: /^youcanalsocast([a-z']+?)oncewithoutexpendingaspellslot,regainingthatuseonalongrest$/, gives: onceADay },
  { says: /^whenyoucastthespellwiththisfeature,youdon'trollthediefor(?:the)?temporaryhitpoints;youautomaticallygetthehighestnumberonthedie$/,
    gives: () => ({ dice: true }) },
  { says: /^youcanbreatheunderwater,andyougainaswimspeedequaltoyourspeed$/,
    gives: plus({ speeds: [{ kind: 'swim', speedDelta: 0 }] }) },
  { says: /^youcanseenormallyindimlightanddarkness—bothmagicalandnonmagical—within(\d+)feetofyourself$/,
    gives: (found) => ({ effect: { senses: [{ kind: 'magical_darkness', rangeFeet: Number(found[1]) }] } }) },
  { says: /^youhaveadvantageonconstitutionsavingthrowsthatyoumaketomaintainconcentration$/,
    gives: plus({ traits: [{ kind: 'concentration_advantage' }] }) },
  { says: /^yougaintheextraattackfeatureforyourpactweapononly,attackingtwicewiththeweaponinsteadofonce$/,
    gives: plus({ traits: [{ kind: 'pact_weapon_attacks', amount: 2 }] }) },
  { says: /^theextraattackofyourthirstingbladeinvocationconferstwoextraattacksratherthanone$/,
    gives: plus({ traits: [{ kind: 'pact_weapon_attacks', amount: 3 }] }) },
];

const DAMAGE_LIST = new RegExp(
  `^whenyoucastaspellthatdealsatypeofdamagefromthefollowinglist,youcanspend(\\d+)sorcerypoints?tochangethatdamagetypetooneoftheotherlistedtypes:((?:(?:${DAMAGE}),?)+)$`);

const cast = (says: RegExp, change: PackMetamagicEffect): Wording =>
  ({ says, gives: (found) => ({ cast: change, points: Number(found[1]) }) });

/** A rule for the table, whose price is still checked against the header. */
const priced = (says: RegExp): Wording => ({ says, gives: (found) => ({ points: Number(found[1]) }) });

const METAMAGICS: Wording[] = [
  cast(/^whenyoucastaspellthathasacastingtimeofanaction,youcanspend(\d+)sorcerypoints?tochangethecastingtimetoabonusactionforthiscasting$/,
    { activation: 'bonus_action' }),
  cast(/^whenyoucastaspell,youcanspend(\d+)sorcerypoints?tocastitwithoutanyverbal,somatic,ormaterialcomponents,exceptmaterialcomponentsthatareconsumedbythespellorthathaveacostspecifiedinthespell$/,
    { components: 'none' }),
  cast(/^whenyoucastaspellthatforcesacreaturetomakeasavingthrow,youcanspend(\d+)sorcerypoints?togiveonetargetofthespelldisadvantageonitssavingthrowsagainstthespell$/,
    { saveMode: 'disadvantage' }),
  cast(/^whenyoucastaspellthathasarangeof5feetorgreater,youcanspend(\d+)sorcerypoints?todoublethespell'srange$/,
    { rangeMultiplier: 2 }),
  priced(/^orwhenyoucastaspellthathasarangeoftouch,youcanspend(\d+)sorcerypoints?tomakethespell'srange30feet$/),
  cast(/^whenyoucastaspellthathasadurationof1minuteorlonger,youcanspend(\d+)sorcerypoints?todoubleitsdurationtoamaximumdurationof24hours$/,
    { durationMultiplier: 2 }),
  { says: /^ifthespellrequiresconcentration,youhaveadvantageonsavingthrowstomaintainconcentration$/, gives: nothing },
  cast(/^whenyoucastaspell,suchascharmperson,thatcanbecastwithahigherlevelspellslottotargetanadditionalcreature,youcanspend(\d+)sorcerypoints?toincreasethespell'seffectivelevelby1$/,
    { targets: 2 }),
  { says: DAMAGE_LIST, gives: (found) => ({ cast: { damageTypes: found[2]!.split(',') }, points: Number(found[1]) }) },
  { says: /^whenyoucastaspellthatforcesothercreaturestomakeasavingthrow,youcanprotectsomeofthosecreaturesfromthespell'sfullforce$/,
    gives: nothing },
  priced(/^todoso,spend(\d+)sorcerypoints?andchooseanumberofthosecreaturesuptoyourcharismamodifier\(minimumofonecreature\)$/),
  { says: /^achosencreatureautomaticallysucceedsonitssavingthrowagainstthespell,andittakesnodamageifitwouldnormallytakehalfdamageonasuccessfulsave$/,
    gives: nothing },
  priced(/^whenyourolldamageforaspell,youcanspend(\d+)sorcerypoints?torerollanumberofthedamagediceuptoyourcharismamodifier\(minimumofone\),andyoumustusethenewrolls$/),
  priced(/^ifyoumakeanattackrollforaspellandmiss,youcanspend(\d+)sorcerypoints?torerollthed20,andyoumustusethenewroll$/),
  { says: /^youcanuse(?:empowered|seeking)spellevenifyou'vealreadyusedadifferentmetamagicoptionduringthecastingofthespell$/,
    gives: nothing },
];

export const WORDINGS: Wording[] = [
  ...FEAT_EFFECTS,
  ...FEAT_CHOICES,
  ...INVOCATIONS,
  ...METAMAGICS,
  ...AT_THE_TABLE.map((says) => ({ says, gives: nothing })),
  ...LIMITS.map((says) => ({ says, gives: (): Part => ({ uses: true }) })),
  ...EFFECTS,
  ...CHOICES,
  ...ACTIONS,
];
