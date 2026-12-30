import { COIN_KINDS } from '../../characters/coins';
import type { CoinKind, Coins, HitDiceSpent } from '../../models/Character';
import type { AdvantagePreference, RollKind, RollPreferences } from '../../models/Advantage';
import type { DatabasePort } from '../DatabasePort';
import type {
  Character,
  CharacterAbility,
  CharacterAsiBonus,
  CharacterBackgroundAsi,
  CharacterCantrip,
  CharacterClass,
  CharacterCondition,
  CharacterDamageModifier,
  CharacterEffectUses,
  CharacterEpicBoon,
  CharacterFeatureChoice,
  CharacterGrantPick,
  CharacterGrantedSpell,
  CharacterItem,
  CharacterLanguage,
  CharacterOriginFeat,
  CharacterSkill,
  CharacterSpell,
  CharacterSpellSlotSpend,
  CharacterSummary,
  CharacterTool,
} from '../../models/Character';
import type { ResolvedCharacter } from '../../characters/resolveCharacter';
import type { AbilityCode } from '../../models/ContentPack';
import type { SheetSection, SheetShortcuts } from '../../models/SheetSection';

/** The character tables, read and written as one row set. Reference strings
 *  translate to ids here and nowhere else; a caller above this file never sees
 *  an id. */

/** Every child table, so clearing a character cannot miss one a later
 *  migration added. The verification harness counts the subtree, because a
 *  forgotten table would look like a successful save. */
const CHILD_TABLES = [
  'character_rule_preference',
  'character_roll_preference',
  'character_ability',
  'character_background_asi',
  'character_skill',
  'character_feature_choice',
  'character_feat_choice',
  'character_tool',
  'character_language',
  'character_grant_pick',
  'character_asi_bonus',
  'character_origin_feat',
  'character_epic_boon',
  'character_invocation',
  'character_granted_spell',
  'character_spell',
  'character_cantrip',
  'character_item',
  'character_starting_option',
  'character_purchase',
  'character_condition',
  'character_effect_uses',
  'character_damage_modifier',
  'character_spell_slot_spends',
  'character_class',
  'character_level_step',
] as const;

function bool(value: boolean): number {
  if (value) return 1;
  return 0;
}

/** A pack-owned row is `pack/key`; a global row is its bare key. */
function reference(owner: string | null, slug: string): string {
  if (owner === null) return slug;
  return `${owner}/${slug}`;
}

interface RefRow {
  slug: string;
  owner: string | null;
}

async function refOfId(
  port: DatabasePort,
  table: string,
  id: number | null,
): Promise<string | null> {
  if (id === null) return null;
  const row = await port.get<RefRow>(
    `SELECT t.slug, o.slug AS owner
       FROM "${table}" t LEFT JOIN source o ON o.id = t.source_id
      WHERE t.id = ?`,
    [id],
  );
  if (row === undefined) return null;
  return reference(row.owner, row.slug);
}

async function refOfMany(port: DatabasePort, table: string, id: number): Promise<string> {
  const ref = await refOfId(port, table, id);
  if (ref === null) throw new Error(`row ${id} in ${table} disappeared while loading`);
  return ref;
}

// ---- Listing and deleting ----

type SummaryRow = Omit<CharacterSummary, 'classes'>;

async function withClasses(port: DatabasePort, rows: SummaryRow[]): Promise<CharacterSummary[]> {
  const taken = await port.all<{ uuid: string; name: string; level: number }>(
    `SELECT c.uuid, cl.name, cc.level
       FROM character_class cc
       JOIN player_character c ON c.id = cc.character_id
       JOIN class cl ON cl.id = cc.class_id
      ORDER BY cc.level DESC, cl.name`,
  );
  return rows.map((row) => ({
    ...row,
    classes: taken
      .filter((entry) => entry.uuid === row.uuid)
      .map(({ name, level }) => ({ name, level })),
  }));
}

export async function listCharacters(port: DatabasePort): Promise<CharacterSummary[]> {
  const rows = await port.all<SummaryRow>(
    `SELECT c.uuid, c.name, c.image_src AS imageSrc, c.image_alt_text AS imageAltText,
            sp.name AS species, b.name AS background,
            COALESCE(SUM(cc.level), 0) AS level
       FROM player_character c
       JOIN species sp ON sp.id = c.species_id
       JOIN background b ON b.id = c.background_id
       LEFT JOIN character_class cc ON cc.character_id = c.id
      GROUP BY c.id
      ORDER BY c.name, c.uuid`,
  );
  return withClasses(port, rows);
}

export async function findCharacterId(
  port: DatabasePort,
  uuid: string,
): Promise<number | undefined> {
  const row = await port.get<{ id: number }>('SELECT id FROM player_character WHERE uuid = ?', [
    uuid,
  ]);
  return row?.id;
}

/** The row the mode panel shows when an import names a uuid that is already
 *  stored. Same shape as the list, so the renderer has one card to draw. */
export async function getCharacterSummary(
  port: DatabasePort,
  uuid: string,
): Promise<CharacterSummary | undefined> {
  const row = await port.get<SummaryRow>(
    `SELECT c.uuid, c.name, c.image_src AS imageSrc, c.image_alt_text AS imageAltText,
            sp.name AS species, b.name AS background,
            COALESCE(SUM(cc.level), 0) AS level
       FROM player_character c
       JOIN species sp ON sp.id = c.species_id
       JOIN background b ON b.id = c.background_id
       LEFT JOIN character_class cc ON cc.character_id = c.id
      WHERE c.uuid = ?
      GROUP BY c.id`,
    [uuid],
  );
  if (!row) return undefined;
  const [summary] = await withClasses(port, [row]);
  return summary;
}

export async function deleteCharacter(port: DatabasePort, uuid: string): Promise<boolean> {
  const id = await findCharacterId(port, uuid);
  if (id === undefined) return false;
  await port.run('DELETE FROM player_character WHERE id = ?', [id]);
  return true;
}

// ---- Writing ----

/** Upserts the root row. The caller owns the transaction. */
export async function writeCharacterRoot(
  port: DatabasePort,
  character: Character,
  resolved: ResolvedCharacter,
  existingId: number | undefined,
): Promise<number> {
  const values = [
    character.name,
    character.image.src,
    character.image.altText,
    resolved.speciesId,
    resolved.variantId,
    resolved.backgroundId,
    character.experiencePoints,
    character.hp.max,
    character.hp.current,
    character.hp.temp,
    character.hp.maxBonus ?? 0,
    character.hp.hitDiceSpent?.[6] ?? 0,
    character.hp.hitDiceSpent?.[8] ?? 0,
    character.hp.hitDiceSpent?.[10] ?? 0,
    character.hp.hitDiceSpent?.[12] ?? 0,
    bool(character.inspiration),
    character.rests.short,
    character.rests.long,
    character.identity.alignment,
    character.identity.appearance,
    character.identity.backstory,
    character.identity.personalityTraits,
    character.identity.ideals,
    character.identity.bonds,
    character.identity.flaws,
    character.goldCp,
    ...COIN_KINDS.map((kind) => character.coins?.[kind] ?? 0),
  ];

  if (existingId !== undefined) {
    await port.run(
      `UPDATE player_character
          SET name = ?, image_src = ?, image_alt_text = ?,
              species_id = ?, variant_id = ?, background_id = ?,
              experience_points = ?, hp_max = ?, hp_current = ?, hp_temp = ?,
              hp_max_bonus = ?,
              hit_dice_spent_d6 = ?, hit_dice_spent_d8 = ?,
              hit_dice_spent_d10 = ?, hit_dice_spent_d12 = ?, inspiration = ?,
              short_rest_count = ?, long_rest_count = ?,
              alignment = ?, appearance = ?, backstory = ?, personality_traits = ?,
              ideals = ?, bonds = ?, flaws = ?, gold_cp = ?,
              coin_pp = ?, coin_gp = ?, coin_ep = ?, coin_sp = ?, coin_cp = ?,
              updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
        WHERE id = ?`,
      [...values, existingId],
    );
    return existingId;
  }

  await port.run(
    `INSERT INTO player_character
       (uuid, name, image_src, image_alt_text,
        species_id, variant_id, background_id,
        experience_points, hp_max, hp_current, hp_temp,
        hp_max_bonus, hit_dice_spent_d6, hit_dice_spent_d8, hit_dice_spent_d10,
        hit_dice_spent_d12, inspiration, short_rest_count, long_rest_count,
        alignment, appearance, backstory, personality_traits, ideals, bonds, flaws, gold_cp,
        coin_pp, coin_gp, coin_ep, coin_sp, coin_cp)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [character.uuid, ...values],
  );
  const created = await findCharacterId(port, character.uuid);
  if (created === undefined) throw new Error('the character was inserted but cannot be read back');
  return created;
}

/** Deletes every child row so the write below starts from an empty set. The
 *  root row stays, which is what keeps a replace's database id stable. */
export async function clearCharacterRows(port: DatabasePort, characterId: number): Promise<void> {
  for (const table of CHILD_TABLES) {
    await port.run(`DELETE FROM "${table}" WHERE character_id = ?`, [characterId]);
  }
}

export async function writeCharacterRows(
  port: DatabasePort,
  characterId: number,
  character: Character,
  resolved: ResolvedCharacter,
): Promise<void> {
  await writeRules(port, characterId, character);
  await writeAbilities(port, characterId, resolved);
  await writeBackgroundAsi(port, characterId, resolved);
  await writeSkills(port, characterId, resolved);
  await writeFeatureChoices(port, characterId, resolved);
  await writeFeatChoices(port, characterId, resolved);
  await writeTools(port, characterId, resolved);
  await writeLanguages(port, characterId, resolved);
  await writeClasses(port, characterId, resolved);
  await writeGrantPicks(port, characterId, resolved);
  await writeAsiBonuses(port, characterId, resolved);
  await writeOriginFeats(port, characterId, resolved);
  await writeEpicBoons(port, characterId, resolved);
  await writeInvocations(port, characterId, resolved);
  await writeGrantedSpells(port, characterId, resolved);
  await writeSpells(port, characterId, resolved);
  await writeCantrips(port, characterId, resolved);
  await writeItems(port, characterId, resolved);
  await writeStartingOptions(port, characterId, resolved);
  await writePurchases(port, characterId, resolved);
  await writeConditions(port, characterId, resolved);
  await writeEffects(port, characterId, resolved);
  await writeDamageModifiers(port, characterId, resolved);
  await writeSpellSlotSpends(port, characterId, resolved);
}

/** The undo row a level-up appends. The caller owns the transaction, so the
 *  rows above and this step commit or roll back together. */
export async function writeCharacterLevelStep(
  port: DatabasePort,
  characterId: number,
  step: {
    classRef: string;
    fromLevel: number;
    toLevel: number;
    snapshot: string;
  },
): Promise<void> {
  await port.run(
    `INSERT INTO character_level_step
       (character_id, class_ref, from_level, to_level, snapshot, created_at)
     VALUES (?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))`,
    [characterId, step.classRef, step.fromLevel, step.toLevel, step.snapshot],
  );
}

export async function writeRollPreferences(
  port: DatabasePort,
  characterId: number,
  preferences: RollPreferences = {},
): Promise<void> {
  await port.run('DELETE FROM character_roll_preference WHERE character_id = ?', [characterId]);
  for (const [kind, preference] of Object.entries(preferences)) {
    await port.run(
      `INSERT INTO character_roll_preference (character_id, roll_kind, preference)
       VALUES (?, ?, ?)`,
      [characterId, kind, preference],
    );
  }
}

async function readRollPreferences(
  port: DatabasePort,
  characterId: number,
): Promise<{ rollPreferences?: RollPreferences }> {
  const rows = await port.all<{ roll_kind: RollKind; preference: AdvantagePreference }>(
    `SELECT roll_kind, preference FROM character_roll_preference
      WHERE character_id = ? ORDER BY roll_kind`,
    [characterId],
  );
  if (rows.length === 0) return {};
  return {
    rollPreferences: Object.fromEntries(rows.map((row) => [row.roll_kind, row.preference])),
  };
}

/** Half a pair is no choice. */
function shortcutPair(
  first: SheetSection | null,
  second: SheetSection | null,
): { shortcuts?: SheetShortcuts } {
  if (first === null || second === null) return {};
  return { shortcuts: [first, second] };
}

async function writeRules(
  port: DatabasePort,
  characterId: number,
  character: Character,
): Promise<void> {
  await port.run(
    `INSERT INTO character_rule_preference
       (character_id, hp_type, hp_roll_l1, ignore_coin_weight,
        obey_multiclass_requirements, ability_method, strict_rules,
        allow_custom_equipment, armour_class_override, speed_override,
        shortcut_first, shortcut_second)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      characterId,
      character.rules.hpType,
      character.rules.hpRollL1,
      bool(character.rules.ignoreCoinWeight),
      bool(character.rules.obeyMulticlassRequirements),
      character.rules.abilityMethod,
      bool(character.rules.strictRules),
      bool(character.rules.allowCustomEquipment),
      character.rules.armourClassOverride,
      character.rules.speedOverride,
      character.rules.shortcuts?.[0] ?? null,
      character.rules.shortcuts?.[1] ?? null,
    ],
  );
  await writeRollPreferences(port, characterId, character.rules.rollPreferences);
}

async function writeAbilities(
  port: DatabasePort,
  characterId: number,
  resolved: ResolvedCharacter,
): Promise<void> {
  for (const ability of resolved.abilities) {
    await port.run(
      `INSERT INTO character_ability (character_id, ability_id, base_score, is_proficient)
       VALUES (?, ?, ?, ?)`,
      [characterId, ability.abilityId, ability.base, bool(ability.proficient)],
    );
  }
}

async function writeBackgroundAsi(
  port: DatabasePort,
  characterId: number,
  resolved: ResolvedCharacter,
): Promise<void> {
  for (const asi of resolved.backgroundAsi) {
    await port.run(
      'INSERT INTO character_background_asi (character_id, ability_id, bonus) VALUES (?, ?, ?)',
      [characterId, asi.abilityId, asi.bonus],
    );
  }
}

async function writeSkills(
  port: DatabasePort,
  characterId: number,
  resolved: ResolvedCharacter,
): Promise<void> {
  for (const skill of resolved.skills) {
    await port.run(
      `INSERT INTO character_skill (character_id, skill_id, is_proficient, is_expertise)
       VALUES (?, ?, ?, ?)`,
      [characterId, skill.skillId, bool(skill.proficient), bool(skill.expertise)],
    );
  }
}

async function writeFeatureChoices(
  port: DatabasePort,
  characterId: number,
  resolved: ResolvedCharacter,
): Promise<void> {
  for (const choice of resolved.featureChoices) {
    const columns = choiceColumns(choice.payload);
    await port.run(
      `INSERT INTO character_feature_choice
         (character_id, feature_id, choice_key, pick_no, ${columns.names.join(', ')})
       VALUES (?, ?, ?, ?, ${columns.names.map(() => '?').join(', ')})`,
      [
        characterId,
        choice.featureId,
        choice.choiceKey,
        choice.pickNo,
        ...columns.values,
      ],
    );
  }
}

/** One payload column and its value. A CHECK in the schema enforces the
 *  "exactly one" rule; this function cannot produce two. */
function choiceColumns(payload: ResolvedCharacter['featureChoices'][number]['payload']): {
  names: string[];
  values: (number | string | null)[];
} {
  if ('skillId' in payload) return { names: ['skill_id'], values: [payload.skillId] };
  if ('toolId' in payload) return { names: ['tool_id'], values: [payload.toolId] };
  if ('languageId' in payload) return { names: ['language_id'], values: [payload.languageId] };
  if ('featId' in payload) return { names: ['feat_id'], values: [payload.featId] };
  if ('spellId' in payload) return { names: ['spell_id'], values: [payload.spellId] };
  if ('abilityId' in payload) return { names: ['ability_id'], values: [payload.abilityId] };
  if ('featureId' in payload) {
    return { names: ['option_feature_id'], values: [payload.featureId] };
  }
  if ('invocationId' in payload) {
    return { names: ['invocation_id'], values: [payload.invocationId] };
  }
  return { names: ['value_text'], values: [payload.valueText] };
}

async function writeFeatChoices(
  port: DatabasePort,
  characterId: number,
  resolved: ResolvedCharacter,
): Promise<void> {
  for (const choice of resolved.featChoices) {
    const columns = featChoiceColumns(choice.payload);
    await port.run(
      `INSERT INTO character_feat_choice
         (character_id, feat_id, choice_key, pick_no, ${columns.names.join(', ')})
       VALUES (?, ?, ?, ?, ${columns.names.map(() => '?').join(', ')})`,
      [characterId, choice.featId, choice.choiceKey, choice.pickNo, ...columns.values],
    );
  }
}

/** The owner column is already the feat, so the picked-feat payload is
 *  `picked_feat_id`. Every other payload keeps the feature choice's name. */
function featChoiceColumns(
  payload: ResolvedCharacter['featChoices'][number]['payload'],
): {
  names: string[];
  values: (number | string | null)[];
} {
  if ('featId' in payload) {
    return { names: ['picked_feat_id'], values: [payload.featId] };
  }
  return choiceColumns(payload);
}

async function writeTools(
  port: DatabasePort,
  characterId: number,
  resolved: ResolvedCharacter,
): Promise<void> {
  for (const tool of resolved.tools) {
    await port.run(
      'INSERT INTO character_tool (character_id, tool_id, is_proficient) VALUES (?, ?, ?)',
      [characterId, tool.toolId, bool(tool.proficient)],
    );
  }
}

async function writeLanguages(
  port: DatabasePort,
  characterId: number,
  resolved: ResolvedCharacter,
): Promise<void> {
  for (const language of resolved.languages) {
    await port.run(
      'INSERT INTO character_language (character_id, language_id) VALUES (?, ?)',
      [characterId, language.languageId],
    );
  }
}

async function writeClasses(
  port: DatabasePort,
  characterId: number,
  resolved: ResolvedCharacter,
): Promise<void> {
  for (const [position, entry] of resolved.classes.entries()) {
    await port.run(
      `INSERT INTO character_class (character_id, class_id, level, subclass_id, position)
       VALUES (?, ?, ?, ?, ?)`,
      [characterId, entry.classId, entry.level, entry.subclassId, position],
    );
  }
}

async function writeGrantPicks(
  port: DatabasePort,
  characterId: number,
  resolved: ResolvedCharacter,
): Promise<void> {
  for (const pick of resolved.grantPicks) {
    await port.run(
      `INSERT INTO character_grant_pick
         (character_id, class_id, class_level, grant_kind, pick_no, feat_id, item_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [characterId, pick.classId, pick.level, pick.kind, pick.pickNo, pick.featId, pick.itemId],
    );
  }
}

async function writeAsiBonuses(
  port: DatabasePort,
  characterId: number,
  resolved: ResolvedCharacter,
): Promise<void> {
  for (const bonus of resolved.asiBonuses) {
    await port.run(
      `INSERT INTO character_asi_bonus
         (character_id, class_id, class_level, pick_no, ability_id, bonus)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [characterId, bonus.classId, bonus.level, bonus.pickNo, bonus.abilityId, bonus.bonus],
    );
  }
}

async function writeOriginFeats(
  port: DatabasePort,
  characterId: number,
  resolved: ResolvedCharacter,
): Promise<void> {
  for (const feat of resolved.originFeats) {
    await port.run(
      'INSERT INTO character_origin_feat (character_id, feat_id, origin) VALUES (?, ?, ?)',
      [characterId, feat.featId, feat.origin],
    );
  }
}

async function writeEpicBoons(
  port: DatabasePort,
  characterId: number,
  resolved: ResolvedCharacter,
): Promise<void> {
  for (const boon of resolved.epicBoons) {
    await port.run(
      'INSERT INTO character_epic_boon (character_id, feat_id, threshold_xp) VALUES (?, ?, ?)',
      [characterId, boon.featId, boon.thresholdXp],
    );
  }
}

async function writeInvocations(
  port: DatabasePort,
  characterId: number,
  resolved: ResolvedCharacter,
): Promise<void> {
  for (const invocation of resolved.invocations) {
    await port.run(
      'INSERT INTO character_invocation (character_id, invocation_id) VALUES (?, ?)',
      [characterId, invocation.invocationId],
    );
  }
}

async function writeGrantedSpells(
  port: DatabasePort,
  characterId: number,
  resolved: ResolvedCharacter,
): Promise<void> {  for (const granted of resolved.grantedSpells) {
    await port.run(
      'INSERT INTO character_granted_spell (character_id, feature_id, spell_id) VALUES (?, ?, ?)',
      [characterId, granted.featureId, granted.spellId],
    );
  }
}

async function writeSpells(
  port: DatabasePort,
  characterId: number,
  resolved: ResolvedCharacter,
): Promise<void> {
  for (const spell of resolved.spells) {
    await port.run(
      `INSERT INTO character_spell (character_id, spell_id, class_id, is_prepared, in_spellbook)
       VALUES (?, ?, ?, ?, ?)`,
      [
        characterId,
        spell.spellId,
        spell.classId,
        bool(spell.prepared),
        bool(spell.inSpellbook),
      ],
    );
  }
}

async function writeCantrips(
  port: DatabasePort,
  characterId: number,
  resolved: ResolvedCharacter,
): Promise<void> {
  for (const cantrip of resolved.cantrips) {
    await port.run(
      'INSERT INTO character_cantrip (character_id, spell_id, class_id) VALUES (?, ?, ?)',
      [characterId, cantrip.spellId, cantrip.classId],
    );
  }
}

async function writeItems(
  port: DatabasePort,
  characterId: number,
  resolved: ResolvedCharacter,
): Promise<void> {
  for (const item of resolved.items) {
    await port.run(
      `INSERT INTO character_item
         (character_id, item_id, quantity, is_equipped, is_attuned, is_pact)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        characterId,
        item.itemId,
        item.quantity,
        bool(item.equipped),
        bool(item.attuned),
        bool(item.pact),
      ],
    );
  }
}

async function writeStartingOptions(
  port: DatabasePort,
  characterId: number,
  resolved: ResolvedCharacter,
): Promise<void> {
  for (const option of resolved.startingOptions) {
    await port.run(
      'INSERT INTO character_starting_option (character_id, option_id) VALUES (?, ?)',
      [characterId, option.optionId],
    );
  }
}

async function writePurchases(
  port: DatabasePort,
  characterId: number,
  resolved: ResolvedCharacter,
): Promise<void> {
  for (const purchase of resolved.purchases) {
    await port.run(
      `INSERT INTO character_purchase (character_id, item_id, quantity, cost_cp)
       VALUES (?, ?, ?, ?)`,
      [characterId, purchase.itemId, purchase.quantity, purchase.costCp],
    );
  }
}

async function writeConditions(
  port: DatabasePort,
  characterId: number,
  resolved: ResolvedCharacter,
): Promise<void> {
  for (const condition of resolved.conditions) {
    await port.run(
      `INSERT INTO character_condition
         (character_id, condition_id, remaining_rounds, severity)
       VALUES (?, ?, ?, ?)`,
      [characterId, condition.conditionId, condition.remainingRounds, condition.severity],
    );
  }
}

async function writeEffects(
  port: DatabasePort,
  characterId: number,
  resolved: ResolvedCharacter,
): Promise<void> {
  for (const effect of resolved.effects) {
    await port.run(
      `INSERT INTO character_effect_uses
         (character_id, effect_id, uses_spent, short_rest_generation, long_rest_generation)
       VALUES (?, ?, ?, ?, ?)`,
      [
        characterId,
        effect.effectId,
        effect.usesSpent,
        effect.shortRestGeneration,
        effect.longRestGeneration,
      ],
    );
  }
}

async function writeDamageModifiers(
  port: DatabasePort,
  characterId: number,
  resolved: ResolvedCharacter,
): Promise<void> {
  for (const modifier of resolved.damageModifiers) {
    await port.run(
      `INSERT INTO character_damage_modifier
         (character_id, damage_type_id, relation,
          species_id, variant_id, feature_id, item_id, conditions_note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        characterId,
        modifier.damageTypeId,
        modifier.relation,
        modifier.speciesId,
        modifier.variantId,
        modifier.featureId,
        modifier.itemId,
        modifier.conditionsNote,
      ],
    );
  }
}

async function writeSpellSlotSpends(
  port: DatabasePort,
  characterId: number,
  resolved: ResolvedCharacter,
): Promise<void> {
  for (const spend of resolved.spellSlotSpends) {
    await port.run(
      `INSERT INTO character_spell_slot_spends
         (character_id, pool, slot_level, spent, short_rest_generation, long_rest_generation)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        characterId,
        spend.pool,
        spend.slotLevel,
        spend.spent,
        spend.shortRestGeneration,
        spend.longRestGeneration,
      ],
    );
  }
}

// ---- Reading ----

interface CharacterRootRow {
  id: number;
  uuid: string;
  name: string;
  image_src: string | null;
  image_alt_text: string | null;
  species_id: number;
  variant_id: number | null;
  background_id: number;
  experience_points: number | null;
  hp_max: number;
  hp_current: number;
  hp_temp: number;
  hp_max_bonus: number;
  hit_dice_spent_d6: number;
  hit_dice_spent_d8: number;
  hit_dice_spent_d10: number;
  hit_dice_spent_d12: number;
  inspiration: number;
  short_rest_count: number;
  long_rest_count: number;
  alignment: string | null;
  appearance: string | null;
  backstory: string | null;
  personality_traits: string | null;
  ideals: string | null;
  bonds: string | null;
  flaws: string | null;
  gold_cp: number;
  coin_pp: number;
  coin_gp: number;
  coin_ep: number;
  coin_sp: number;
  coin_cp: number;
}

/** The spent hit dice by size, with no entry for a size that has none. */
function hitDiceSpentOf(root: CharacterRootRow): { hitDiceSpent?: HitDiceSpent } {
  const spent: HitDiceSpent = {};
  if (root.hit_dice_spent_d6 > 0) spent[6] = root.hit_dice_spent_d6;
  if (root.hit_dice_spent_d8 > 0) spent[8] = root.hit_dice_spent_d8;
  if (root.hit_dice_spent_d10 > 0) spent[10] = root.hit_dice_spent_d10;
  if (root.hit_dice_spent_d12 > 0) spent[12] = root.hit_dice_spent_d12;
  if (Object.keys(spent).length === 0) return {};
  return { hitDiceSpent: spent };
}

export async function loadCharacter(
  port: DatabasePort,
  uuid: string,
): Promise<Character | undefined> {
  const root = await port.get<CharacterRootRow>(
    `SELECT id, uuid, name, image_src, image_alt_text,
            species_id, variant_id, background_id, experience_points,
            hp_max, hp_current, hp_temp, hp_max_bonus,
            hit_dice_spent_d6, hit_dice_spent_d8, hit_dice_spent_d10, hit_dice_spent_d12, inspiration,
            short_rest_count, long_rest_count,
            alignment, appearance, backstory, personality_traits, ideals, bonds, flaws, gold_cp,
            coin_pp, coin_gp, coin_ep, coin_sp, coin_cp
       FROM player_character WHERE uuid = ?`,
    [uuid],
  );
  if (root === undefined) return undefined;

  const id = root.id;
  return {
    uuid: root.uuid,
    name: root.name,
    image: { src: root.image_src, altText: root.image_alt_text },
    species: await refOfMany(port, 'species', root.species_id),
    variant: await refOfId(port, 'species_variant', root.variant_id),
    background: await refOfMany(port, 'background', root.background_id),
    experiencePoints: root.experience_points,
    hp: {
      max: root.hp_max,
      current: root.hp_current,
      temp: root.hp_temp,
      ...(root.hp_max_bonus > 0 ? { maxBonus: root.hp_max_bonus } : {}),
      ...hitDiceSpentOf(root),
    },
    inspiration: root.inspiration === 1,
    rests: { short: root.short_rest_count, long: root.long_rest_count },
    identity: {
      alignment: root.alignment,
      appearance: root.appearance,
      backstory: root.backstory,
      personalityTraits: root.personality_traits,
      ideals: root.ideals,
      bonds: root.bonds,
      flaws: root.flaws,
    },
    rules: await readRules(port, id),
    abilities: await readAbilities(port, id),
    backgroundAsi: await readBackgroundAsi(port, id),
    skills: await readSkills(port, id),
    featureChoices: await readFeatureChoices(port, id),
    tools: await readTools(port, id),
    languages: await readLanguages(port, id),
    classes: await readClasses(port, id),
    grantPicks: await readGrantPicks(port, id),
    asiBonuses: await readAsiBonuses(port, id),
    originFeats: await readOriginFeats(port, id),
    epicBoons: await readEpicBoons(port, id),
    invocations: await readInvocations(port, id),
    grantedSpells: await readGrantedSpells(port, id),
    spells: await readSpells(port, id),
    cantrips: await readCantrips(port, id),
    items: await readItems(port, id),
    goldCp: root.gold_cp,
    ...readCoins(root),
    startingOptions: await readStartingOptions(port, id),
    purchases: await readPurchases(port, id),
    conditions: await readConditions(port, id),
    effects: await readEffects(port, id),
    damageModifiers: await readDamageModifiers(port, id),
    spellSlotSpends: await readSpellSlotSpends(port, id),
  };
}

async function readRules(port: DatabasePort, characterId: number): Promise<Character['rules']> {
  const row = await port.get<{
    hpType: Character['rules']['hpType'];
    hpRollL1: number | null;
    ignoreCoinWeight: number;
    obeyMulticlassRequirements: number;
    abilityMethod: Character['rules']['abilityMethod'];
    strictRules: number;
    allowCustomEquipment: number;
    armourClassOverride: number | null;
    speedOverride: number | null;
    shortcutFirst: SheetSection | null;
    shortcutSecond: SheetSection | null;
  }>(
    `SELECT hp_type AS hpType, hp_roll_l1 AS hpRollL1,
            ignore_coin_weight AS ignoreCoinWeight,
            obey_multiclass_requirements AS obeyMulticlassRequirements,
            ability_method AS abilityMethod, strict_rules AS strictRules,
            allow_custom_equipment AS allowCustomEquipment,
            armour_class_override AS armourClassOverride,
            speed_override AS speedOverride,
            shortcut_first AS shortcutFirst, shortcut_second AS shortcutSecond
       FROM character_rule_preference WHERE character_id = ?`,
    [characterId],
  );
  if (row === undefined) {
    return {
      hpType: 'fixed',
      hpRollL1: null,
      ignoreCoinWeight: true,
      obeyMulticlassRequirements: true,
      abilityMethod: 'manual',
      strictRules: false,
      allowCustomEquipment: false,
      armourClassOverride: null,
      speedOverride: null,
    };
  }
  return {
    hpType: row.hpType,
    hpRollL1: row.hpRollL1,
    ignoreCoinWeight: row.ignoreCoinWeight === 1,
    obeyMulticlassRequirements: row.obeyMulticlassRequirements === 1,
    abilityMethod: row.abilityMethod,
    strictRules: row.strictRules === 1,
    allowCustomEquipment: row.allowCustomEquipment === 1,
    armourClassOverride: row.armourClassOverride,
    speedOverride: row.speedOverride,
    ...shortcutPair(row.shortcutFirst, row.shortcutSecond),
    ...(await readRollPreferences(port, characterId)),
  };
}

async function readAbilities(
  port: DatabasePort,
  characterId: number,
): Promise<CharacterAbility[]> {
  const rows = await port.all<{
    ability: CharacterAbility['ability'];
    base: number;
    proficient: number;
  }>(
    `SELECT a.code AS ability, ca.base_score AS base, ca.is_proficient AS proficient
       FROM character_ability ca JOIN ability a ON a.id = ca.ability_id
      WHERE ca.character_id = ?
      ORDER BY a.id`,
    [characterId],
  );
  return rows.map((row) => ({
    ability: row.ability,
    base: row.base,
    proficient: row.proficient === 1,
  }));
}

async function readBackgroundAsi(
  port: DatabasePort,
  characterId: number,
): Promise<CharacterBackgroundAsi[]> {
  const rows = await port.all<{ ability: CharacterBackgroundAsi['ability']; bonus: number }>(
    `SELECT a.code AS ability, ba.bonus
       FROM character_background_asi ba JOIN ability a ON a.id = ba.ability_id
      WHERE ba.character_id = ?
      ORDER BY a.id`,
    [characterId],
  );
  return rows;
}

async function readSkills(port: DatabasePort, characterId: number): Promise<CharacterSkill[]> {
  const rows = await port.all<RefRow & { proficient: number; expertise: number }>(
    `SELECT s.slug, o.slug AS owner, cs.is_proficient AS proficient,
            cs.is_expertise AS expertise
       FROM character_skill cs
       JOIN skill s ON s.id = cs.skill_id
       LEFT JOIN source o ON o.id = s.source_id
      WHERE cs.character_id = ?
      ORDER BY o.slug, s.slug`,
    [characterId],
  );
  return rows.map((row) => ({
    skill: reference(row.owner, row.slug),
    proficient: row.proficient === 1,
    expertise: row.expertise === 1,
  }));
}

async function readFeatureChoices(
  port: DatabasePort,
  characterId: number,
): Promise<CharacterFeatureChoice[]> {
  const rows = await port.all<{
    feature_slug: string;
    feature_owner: string | null;
    choice_key: string;
    pick_no: number;
    skill_slug: string | null;
    skill_owner: string | null;
    tool_slug: string | null;
    tool_owner: string | null;
    language_slug: string | null;
    language_owner: string | null;
    feat_slug: string | null;
    feat_owner: string | null;
    spell_slug: string | null;
    spell_owner: string | null;
    ability_code: AbilityCode | null;
    option_feature_slug: string | null;
    option_feature_owner: string | null;
    invocation_slug: string | null;
    invocation_owner: string | null;
    value_text: string | null;
    ability_bonus: number | null;
    ability_max: number | null;
  }>(
    `SELECT f.slug AS feature_slug, fo.slug AS feature_owner,
            c.choice_key, c.pick_no,
            s.slug AS skill_slug, so.slug AS skill_owner,
            t.slug AS tool_slug, too.slug AS tool_owner,
            l.slug AS language_slug, lo.slug AS language_owner,
            ft.slug AS feat_slug, fto.slug AS feat_owner,
            sp.slug AS spell_slug, spo.slug AS spell_owner,
            ab.code AS ability_code,
            of.slug AS option_feature_slug, ofo.slug AS option_feature_owner,
            inv.slug AS invocation_slug, invo.slug AS invocation_owner,
            c.value_text, fc.ability_bonus, fc.ability_max
       FROM character_feature_choice c
       JOIN feature f ON f.id = c.feature_id
       LEFT JOIN source fo ON fo.id = f.source_id
       LEFT JOIN feature_choice fc
         ON fc.feature_id = c.feature_id AND fc.choice_key = c.choice_key
       LEFT JOIN skill s ON s.id = c.skill_id
       LEFT JOIN source so ON so.id = s.source_id
       LEFT JOIN tool t ON t.id = c.tool_id
       LEFT JOIN source too ON too.id = t.source_id
       LEFT JOIN language l ON l.id = c.language_id
       LEFT JOIN source lo ON lo.id = l.source_id
       LEFT JOIN feat ft ON ft.id = c.feat_id
       LEFT JOIN source fto ON fto.id = ft.source_id
       LEFT JOIN spell sp ON sp.id = c.spell_id
       LEFT JOIN source spo ON spo.id = sp.source_id
       LEFT JOIN ability ab ON ab.id = c.ability_id
       LEFT JOIN feature of ON of.id = c.option_feature_id
       LEFT JOIN source ofo ON ofo.id = of.source_id
       LEFT JOIN invocation inv ON inv.id = c.invocation_id
       LEFT JOIN source invo ON invo.id = inv.source_id
      WHERE c.character_id = ?
      ORDER BY fo.slug, f.slug, c.choice_key, c.pick_no`,
    [characterId],
  );
  const featRows = await port.all<{
    feature_slug: string;
    feature_owner: string | null;
    choice_key: string;
    pick_no: number;
    skill_slug: string | null;
    skill_owner: string | null;
    tool_slug: string | null;
    tool_owner: string | null;
    language_slug: string | null;
    language_owner: string | null;
    feat_slug: string | null;
    feat_owner: string | null;
    spell_slug: string | null;
    spell_owner: string | null;
    ability_code: AbilityCode | null;
    option_feature_slug: string | null;
    option_feature_owner: string | null;
    invocation_slug: string | null;
    invocation_owner: string | null;
    value_text: string | null;
    ability_bonus: number | null;
    ability_max: number | null;
  }>(
    `SELECT f.slug AS feature_slug, fo.slug AS feature_owner,
            c.choice_key, c.pick_no,
            s.slug AS skill_slug, so.slug AS skill_owner,
            t.slug AS tool_slug, too.slug AS tool_owner,
            l.slug AS language_slug, lo.slug AS language_owner,
            ft.slug AS feat_slug, fto.slug AS feat_owner,
            sp.slug AS spell_slug, spo.slug AS spell_owner,
            ab.code AS ability_code,
            of.slug AS option_feature_slug, ofo.slug AS option_feature_owner,
            inv.slug AS invocation_slug, invo.slug AS invocation_owner,
            c.value_text, fc.ability_bonus, fc.ability_max
       FROM character_feat_choice c
       JOIN feat f ON f.id = c.feat_id
       LEFT JOIN source fo ON fo.id = f.source_id
       LEFT JOIN feat_choice fc
         ON fc.feat_id = c.feat_id AND fc.choice_key = c.choice_key
       LEFT JOIN skill s ON s.id = c.skill_id
       LEFT JOIN source so ON so.id = s.source_id
       LEFT JOIN tool t ON t.id = c.tool_id
       LEFT JOIN source too ON too.id = t.source_id
       LEFT JOIN language l ON l.id = c.language_id
       LEFT JOIN source lo ON lo.id = l.source_id
       LEFT JOIN feat ft ON ft.id = c.picked_feat_id
       LEFT JOIN source fto ON fto.id = ft.source_id
       LEFT JOIN spell sp ON sp.id = c.spell_id
       LEFT JOIN source spo ON spo.id = sp.source_id
       LEFT JOIN ability ab ON ab.id = c.ability_id
       LEFT JOIN feature of ON of.id = c.option_feature_id
       LEFT JOIN source ofo ON ofo.id = of.source_id
       LEFT JOIN invocation inv ON inv.id = c.invocation_id
       LEFT JOIN source invo ON invo.id = inv.source_id
      WHERE c.character_id = ?
      ORDER BY fo.slug, f.slug, c.choice_key, c.pick_no`,
    [characterId],
  );
  return [...rows, ...featRows].map((row) => ({
    feature: reference(row.feature_owner, row.feature_slug),
    choiceKey: row.choice_key,
    pickNo: row.pick_no,
    payload: readChoicePayload(row),
    ...(row.ability_bonus === null ? {} : { bonus: row.ability_bonus }),
    ...(row.ability_max === null ? {} : { bonusMax: row.ability_max }),
  }));
}

function readChoicePayload(row: {
  skill_slug: string | null;
  skill_owner: string | null;
  tool_slug: string | null;
  tool_owner: string | null;
  language_slug: string | null;
  language_owner: string | null;
  feat_slug: string | null;
  feat_owner: string | null;
  spell_slug: string | null;
  spell_owner: string | null;
  ability_code: string | null;
  option_feature_slug: string | null;
  option_feature_owner: string | null;
  invocation_slug: string | null;
  invocation_owner: string | null;
  value_text: string | null;
}): CharacterFeatureChoice['payload'] {
  if (row.skill_slug !== null) {
    return { skill: reference(row.skill_owner, row.skill_slug) };
  }
  if (row.tool_slug !== null) return { tool: reference(row.tool_owner, row.tool_slug) };
  if (row.language_slug !== null) {
    return { language: reference(row.language_owner, row.language_slug) };
  }
  if (row.feat_slug !== null) return { feat: reference(row.feat_owner, row.feat_slug) };
  if (row.spell_slug !== null) return { spell: reference(row.spell_owner, row.spell_slug) };
  if (row.ability_code !== null) {
    return { ability: row.ability_code as AbilityCode };
  }
  if (row.option_feature_slug !== null) {
    return { feature: reference(row.option_feature_owner, row.option_feature_slug) };
  }
  if (row.invocation_slug !== null) {
    return { invocation: reference(row.invocation_owner, row.invocation_slug) };
  }
  return { valueText: row.value_text ?? '' };
}

async function readTools(port: DatabasePort, characterId: number): Promise<CharacterTool[]> {
  const rows = await port.all<RefRow & { proficient: number }>(
    `SELECT t.slug, o.slug AS owner, ct.is_proficient AS proficient
       FROM character_tool ct
       JOIN tool t ON t.id = ct.tool_id
       LEFT JOIN source o ON o.id = t.source_id
      WHERE ct.character_id = ?
      ORDER BY o.slug, t.slug`,
    [characterId],
  );
  return rows.map((row) => ({
    tool: reference(row.owner, row.slug),
    proficient: row.proficient === 1,
  }));
}

async function readLanguages(
  port: DatabasePort,
  characterId: number,
): Promise<CharacterLanguage[]> {
  const rows = await port.all<RefRow>(
    `SELECT l.slug, o.slug AS owner
       FROM character_language cl
       JOIN language l ON l.id = cl.language_id
       LEFT JOIN source o ON o.id = l.source_id
      WHERE cl.character_id = ?
      ORDER BY o.slug, l.slug`,
    [characterId],
  );
  return rows.map((row) => ({ language: reference(row.owner, row.slug) }));
}

async function readClasses(port: DatabasePort, characterId: number): Promise<CharacterClass[]> {
  const rows = await port.all<
    RefRow & {
      class_owner: string | null;
      level: number;
      subclass_slug: string | null;
      subclass_owner: string | null;
    }
  >(
    `SELECT cl.slug, co.slug AS class_owner, cc.level,
            sub.slug AS subclass_slug, subo.slug AS subclass_owner
       FROM character_class cc
       JOIN class cl ON cl.id = cc.class_id
       LEFT JOIN source co ON co.id = cl.source_id
       LEFT JOIN subclass sub ON sub.id = cc.subclass_id
       LEFT JOIN source subo ON subo.id = sub.source_id
      WHERE cc.character_id = ?
      ORDER BY cc.position, co.slug, cl.slug`,
    [characterId],
  );
  return rows.map((row) => ({
    class: reference(row.class_owner, row.slug),
    level: row.level,
    subclass:
      row.subclass_slug === null ? null : reference(row.subclass_owner, row.subclass_slug),
  }));
}

async function readGrantPicks(
  port: DatabasePort,
  characterId: number,
): Promise<CharacterGrantPick[]> {
  const rows = await port.all<
    RefRow & {
      class_owner: string | null;
      class_level: number;
      grant_kind: string;
      pick_no: number;
      feat_slug: string | null;
      feat_owner: string | null;
      item_slug: string | null;
      item_owner: string | null;
    }
  >(
    `SELECT cl.slug, co.slug AS class_owner, p.class_level, p.grant_kind, p.pick_no,
            f.slug AS feat_slug, fo.slug AS feat_owner,
            i.slug AS item_slug, io.slug AS item_owner
       FROM character_grant_pick p
       JOIN class cl ON cl.id = p.class_id
       LEFT JOIN source co ON co.id = cl.source_id
       LEFT JOIN feat f ON f.id = p.feat_id
       LEFT JOIN source fo ON fo.id = f.source_id
       LEFT JOIN item i ON i.id = p.item_id
       LEFT JOIN source io ON io.id = i.source_id
      WHERE p.character_id = ?
      ORDER BY co.slug, cl.slug, p.class_level, p.grant_kind, p.pick_no`,
    [characterId],
  );
  return rows.map((row) => ({
    class: reference(row.class_owner, row.slug),
    level: row.class_level,
    kind: row.grant_kind,
    pickNo: row.pick_no,
    feat: row.feat_slug === null ? null : reference(row.feat_owner, row.feat_slug),
    item: row.item_slug === null ? null : reference(row.item_owner, row.item_slug),
  }));
}

async function readAsiBonuses(
  port: DatabasePort,
  characterId: number,
): Promise<CharacterAsiBonus[]> {
  const rows = await port.all<
    RefRow & {
      class_owner: string | null;
      class_level: number;
      pick_no: number;
      ability: CharacterAsiBonus['ability'];
      bonus: number;
    }
  >(
    `SELECT cl.slug, co.slug AS class_owner, b.class_level, b.pick_no,
            a.code AS ability, b.bonus
       FROM character_asi_bonus b
       JOIN class cl ON cl.id = b.class_id
       LEFT JOIN source co ON co.id = cl.source_id
       JOIN ability a ON a.id = b.ability_id
      WHERE b.character_id = ?
      ORDER BY co.slug, cl.slug, b.class_level, b.pick_no, a.code`,
    [characterId],
  );
  return rows.map((row) => ({
    class: reference(row.class_owner, row.slug),
    level: row.class_level,
    pickNo: row.pick_no,
    ability: row.ability,
    bonus: row.bonus,
  }));
}

async function readOriginFeats(
  port: DatabasePort,
  characterId: number,
): Promise<CharacterOriginFeat[]> {
  const rows = await port.all<RefRow & { origin: CharacterOriginFeat['origin'] }>(
    `SELECT f.slug, o.slug AS owner, of.origin
       FROM character_origin_feat of
       JOIN feat f ON f.id = of.feat_id
       LEFT JOIN source o ON o.id = f.source_id
      WHERE of.character_id = ?
      ORDER BY o.slug, f.slug, of.origin`,
    [characterId],
  );
  return rows.map((row) => ({ feat: reference(row.owner, row.slug), origin: row.origin }));
}

async function readEpicBoons(
  port: DatabasePort,
  characterId: number,
): Promise<CharacterEpicBoon[]> {
  const rows = await port.all<RefRow & { threshold_xp: number | null }>(
    `SELECT f.slug, o.slug AS owner, e.threshold_xp
       FROM character_epic_boon e
       JOIN feat f ON f.id = e.feat_id
       LEFT JOIN source o ON o.id = f.source_id
      WHERE e.character_id = ?
      ORDER BY o.slug, f.slug`,
    [characterId],
  );
  return rows.map((row) => ({
    feat: reference(row.owner, row.slug),
    thresholdXp: row.threshold_xp,
  }));
}

async function readInvocations(
  port: DatabasePort,
  characterId: number,
): Promise<string[]> {
  const rows = await port.all<RefRow>(
    `SELECT i.slug, o.slug AS owner
       FROM character_invocation ci
       JOIN invocation i ON i.id = ci.invocation_id
       LEFT JOIN source o ON o.id = i.source_id
      WHERE ci.character_id = ?
      ORDER BY o.slug, i.slug`,
    [characterId],
  );
  return rows.map((row) => reference(row.owner, row.slug));
}

async function readGrantedSpells(
  port: DatabasePort,
  characterId: number,
): Promise<CharacterGrantedSpell[]> {  const rows = await port.all<{
    feature_slug: string;
    feature_owner: string | null;
    spell_slug: string;
    spell_owner: string | null;
  }>(
    `SELECT f.slug AS feature_slug, fo.slug AS feature_owner,
            s.slug AS spell_slug, so.slug AS spell_owner
       FROM character_granted_spell g
       JOIN feature f ON f.id = g.feature_id
       LEFT JOIN source fo ON fo.id = f.source_id
       JOIN spell s ON s.id = g.spell_id
       LEFT JOIN source so ON so.id = s.source_id
      WHERE g.character_id = ?
      ORDER BY fo.slug, f.slug, so.slug, s.slug`,
    [characterId],
  );
  return rows.map((row) => ({
    feature: reference(row.feature_owner, row.feature_slug),
    spell: reference(row.spell_owner, row.spell_slug),
  }));
}

async function readSpells(port: DatabasePort, characterId: number): Promise<CharacterSpell[]> {
  const rows = await port.all<{
    spell_slug: string;
    spell_owner: string | null;
    class_slug: string;
    class_owner: string | null;
    prepared: number;
    in_spellbook: number;
    granted: number;
  }>(
    `SELECT s.slug AS spell_slug, so.slug AS spell_owner,
            cl.slug AS class_slug, co.slug AS class_owner, cs.is_prepared AS prepared,
            cs.in_spellbook,
            EXISTS (
              SELECT 1 FROM character_feature_choice cfc
                JOIN feature_choice fc
                  ON fc.feature_id = cfc.feature_id
                 AND fc.choice_key = cfc.choice_key
                JOIN feature f ON f.id = cfc.feature_id
               WHERE cfc.character_id = cs.character_id
                 AND cfc.spell_id = cs.spell_id
                 AND fc.kind = 'spell'
                 AND COALESCE(
                   f.class_id,
                   (SELECT sc.class_id FROM subclass sc WHERE sc.id = f.subclass_id)
                 ) = cs.class_id
            ) AS granted
       FROM character_spell cs
       JOIN spell s ON s.id = cs.spell_id
       LEFT JOIN source so ON so.id = s.source_id
       JOIN class cl ON cl.id = cs.class_id
       LEFT JOIN source co ON co.id = cl.source_id
      WHERE cs.character_id = ?
      ORDER BY so.slug, s.slug, co.slug, cl.slug`,
    [characterId],
  );
  return rows.map((row) => ({
    spell: reference(row.spell_owner, row.spell_slug),
    class: reference(row.class_owner, row.class_slug),
    prepared: row.prepared === 1,
    inSpellbook: row.in_spellbook === 1,
    ...(row.granted === 1 ? { granted: true } : {}),
  }));
}

async function readCantrips(port: DatabasePort, characterId: number): Promise<CharacterCantrip[]> {
  const rows = await port.all<{
    spell_slug: string;
    spell_owner: string | null;
    class_slug: string;
    class_owner: string | null;
    granted: number;
  }>(
    `SELECT s.slug AS spell_slug, so.slug AS spell_owner,
            cl.slug AS class_slug, co.slug AS class_owner,
            EXISTS (
              SELECT 1 FROM character_feature_choice cfc
                JOIN feature_choice fc
                  ON fc.feature_id = cfc.feature_id
                 AND fc.choice_key = cfc.choice_key
                JOIN feature f ON f.id = cfc.feature_id
               WHERE cfc.character_id = cc.character_id
                 AND cfc.spell_id = cc.spell_id
                 AND fc.kind = 'spell'
                 AND COALESCE(
                   f.class_id,
                   (SELECT sc.class_id FROM subclass sc WHERE sc.id = f.subclass_id)
                 ) = cc.class_id
            ) AS granted
       FROM character_cantrip cc
       JOIN spell s ON s.id = cc.spell_id
       LEFT JOIN source so ON so.id = s.source_id
       JOIN class cl ON cl.id = cc.class_id
       LEFT JOIN source co ON co.id = cl.source_id
      WHERE cc.character_id = ?
      ORDER BY so.slug, s.slug, co.slug, cl.slug`,
    [characterId],
  );
  return rows.map((row) => ({
    spell: reference(row.spell_owner, row.spell_slug),
    class: reference(row.class_owner, row.class_slug),
    ...(row.granted === 1 ? { granted: true } : {}),
  }));
}

async function readItems(port: DatabasePort, characterId: number): Promise<CharacterItem[]> {
  const rows = await port.all<
    RefRow & { quantity: number; equipped: number; attuned: number; pact: number }
  >(
    `SELECT i.slug, o.slug AS owner, ci.quantity, ci.is_equipped AS equipped,
            ci.is_attuned AS attuned, ci.is_pact AS pact
       FROM character_item ci
       JOIN item i ON i.id = ci.item_id
       LEFT JOIN source o ON o.id = i.source_id
      WHERE ci.character_id = ?
      ORDER BY o.slug, i.slug`,
    [characterId],
  );
  return rows.map((row) => ({
    item: reference(row.owner, row.slug),
    quantity: row.quantity,
    equipped: row.equipped === 1,
    attuned: row.attuned === 1,
    ...(row.pact === 1 ? { pact: true } : {}),
  }));
}

async function readStartingOptions(
  port: DatabasePort,
  characterId: number,
): Promise<string[]> {
  const rows = await port.all<RefRow>(
    `SELECT o.slug, s.slug AS owner
       FROM character_starting_option c
       JOIN starting_equipment_option o ON o.id = c.option_id
       LEFT JOIN source s ON s.id = o.source_id
      WHERE c.character_id = ?
      ORDER BY s.slug, o.slug`,
    [characterId],
  );
  return rows.map((row) => reference(row.owner, row.slug));
}

async function readPurchases(
  port: DatabasePort,
  characterId: number,
): Promise<{ item: string; quantity: number; costCp: number }[]> {
  const rows = await port.all<RefRow & { quantity: number; cost_cp: number }>(
    `SELECT i.slug, o.slug AS owner, p.quantity, p.cost_cp
       FROM character_purchase p
       JOIN item i ON i.id = p.item_id
       LEFT JOIN source o ON o.id = i.source_id
      WHERE p.character_id = ?
      ORDER BY o.slug, i.slug`,
    [characterId],
  );
  return rows.map((row) => ({
    item: reference(row.owner, row.slug),
    quantity: row.quantity,
    costCp: row.cost_cp,
  }));
}

async function readConditions(
  port: DatabasePort,
  characterId: number,
): Promise<CharacterCondition[]> {
  const rows = await port.all<
    RefRow & { remaining_rounds: number | null; severity: number }
  >(
    `SELECT c.slug, o.slug AS owner, x.remaining_rounds, x.severity
       FROM character_condition x
       JOIN condition c ON c.id = x.condition_id
       LEFT JOIN source o ON o.id = c.source_id
      WHERE x.character_id = ?
      ORDER BY o.slug, c.slug`,
    [characterId],
  );
  return rows.map((row) => ({
    condition: reference(row.owner, row.slug),
    remainingRounds: row.remaining_rounds,
    severity: row.severity,
  }));
}

async function readEffects(port: DatabasePort, characterId: number): Promise<CharacterEffectUses[]> {
  const rows = await port.all<
    RefRow & {
      uses_spent: number;
      short_rest_generation: number;
      long_rest_generation: number;
    }
  >(
    `SELECT e.slug, o.slug AS owner, u.uses_spent, u.short_rest_generation, u.long_rest_generation
       FROM character_effect_uses u
       JOIN effect e ON e.id = u.effect_id
       LEFT JOIN source o ON o.id = e.source_id
      WHERE u.character_id = ?
      ORDER BY o.slug, e.slug`,
    [characterId],
  );
  return rows.map((row) => ({
    effect: reference(row.owner, row.slug),
    usesSpent: row.uses_spent,
    shortRestGeneration: row.short_rest_generation,
    longRestGeneration: row.long_rest_generation,
  }));
}

async function readDamageModifiers(
  port: DatabasePort,
  characterId: number,
): Promise<CharacterDamageModifier[]> {
  const rows = await port.all<{
    damage_type: string;
    relation: CharacterDamageModifier['relation'];
    species_slug: string | null;
    species_owner: string | null;
    variant_slug: string | null;
    variant_owner: string | null;
    feature_slug: string | null;
    feature_owner: string | null;
    item_slug: string | null;
    item_owner: string | null;
    conditions_note: string | null;
  }>(
    `SELECT dt.slug AS damage_type, dm.relation,
            sp.slug AS species_slug, spo.slug AS species_owner,
            v.slug AS variant_slug, vo.slug AS variant_owner,
            f.slug AS feature_slug, fo.slug AS feature_owner,
            i.slug AS item_slug, io.slug AS item_owner,
            dm.conditions_note
       FROM character_damage_modifier dm
       JOIN damage_type dt ON dt.id = dm.damage_type_id
       LEFT JOIN species sp ON sp.id = dm.species_id
       LEFT JOIN source spo ON spo.id = sp.source_id
       LEFT JOIN species_variant v ON v.id = dm.variant_id
       LEFT JOIN source vo ON vo.id = v.source_id
       LEFT JOIN feature f ON f.id = dm.feature_id
       LEFT JOIN source fo ON fo.id = f.source_id
       LEFT JOIN item i ON i.id = dm.item_id
       LEFT JOIN source io ON io.id = i.source_id
      WHERE dm.character_id = ?
      ORDER BY dt.slug, dm.relation, dm.conditions_note`,
    [characterId],
  );
  return rows.map((row) => ({
    damageType: row.damage_type,
    relation: row.relation,
    species:
      row.species_slug === null ? null : reference(row.species_owner, row.species_slug),
    variant:
      row.variant_slug === null ? null : reference(row.variant_owner, row.variant_slug),
    feature:
      row.feature_slug === null ? null : reference(row.feature_owner, row.feature_slug),
    item: row.item_slug === null ? null : reference(row.item_owner, row.item_slug),
    conditionsNote: row.conditions_note,
  }));
}

async function readSpellSlotSpends(
  port: DatabasePort,
  characterId: number,
): Promise<CharacterSpellSlotSpend[]> {
  const rows = await port.all<{
    pool: 'spellcasting' | 'pact';
    slot_level: number;
    spent: number;
    short_rest_generation: number;
    long_rest_generation: number;
  }>(
    `SELECT pool, slot_level, spent, short_rest_generation, long_rest_generation
       FROM character_spell_slot_spends
      WHERE character_id = ?
      ORDER BY pool, slot_level`,
    [characterId],
  );
  return rows.map((row) => ({
    pool: row.pool,
    slotLevel: row.slot_level,
    spent: row.spent,
    shortRestGeneration: row.short_rest_generation,
    longRestGeneration: row.long_rest_generation,
  }));
}

/** Nothing for a character whose coins were never counted. */
function readCoins(root: Record<`coin_${CoinKind}`, number>): { coins?: Coins } {
  if (COIN_KINDS.every((kind) => root[`coin_${kind}`] === 0)) return {};
  const coins = Object.fromEntries(COIN_KINDS.map((kind) => [kind, root[`coin_${kind}`]]));
  return { coins: coins as Coins };
}
