import type { DatabasePort } from '../DatabasePort';
import type {
  ActionCost,
  ActionDetail,
  ActionStep,
  ActiveEffect,
  CharacterResource,
  CombatState,
  ConcentrationState,
  ResourceDetail,
  SheetCombatSave,
  SheetData,
  SheetResource,
} from '../../models/Sheet';
import type { PackAbilityAction, PackResourceRecovery, PackResourceTerm } from '../../models/Sheet';
import type { CharacterRollLogEntry, CharacterCondition, CharacterEffectUses, CharacterSpellSlotSpend } from '../../models/Character';
import type { AbilityCode, PackDuration, Ref } from '../../models/ContentPack';
import { loadCharacter, findCharacterId } from './characters';

/** The sheet reads content and state through this file. No component sees a
 *  database id. */

function reference(owner: string | null, slug: string): string {
  return owner === null ? slug : `${owner}/${slug}`;
}

export async function loadSheet(
  port: DatabasePort,
  uuid: string,
): Promise<SheetData | undefined> {
  const character = await loadCharacter(port, uuid);
  if (character === undefined) return undefined;
  const id = await findCharacterId(port, uuid);
  if (id === undefined) return undefined;

  return {
    character,
    resources: await readResources(port, id),
    actions: await readActions(port),
    activeEffects: await readActiveEffects(port, id),
    concentration: await readConcentration(port, id),
    combat: await readCombat(port, id),
    conditions: character.conditions,
    uses: character.effects,
    spellSlots: character.spellSlotSpends,
    rollLog: await readRollLog(port, id),
  };
}

async function readResources(port: DatabasePort, characterId: number): Promise<SheetResource[]> {
  const details = await readResourceDetails(port);
  const rows = await port.all<{
    resource_id: number;
    spent: number;
    max_override: number | null;
    short_rest_generation: number;
    long_rest_generation: number;
  }>(
    `SELECT resource_id, spent, max_override, short_rest_generation, long_rest_generation
       FROM character_resource WHERE character_id = ?`,
    [characterId],
  );
  const byId = new Map(rows.map((row) => [row.resource_id, row]));
  return details.map((detail) => {
    const row = byId.get(detail.id);
    return {
      ...detail.resource,
      spent: row?.spent ?? 0,
      maxOverride: row?.max_override ?? null,
      shortRestGeneration: row?.short_rest_generation ?? 0,
      longRestGeneration: row?.long_rest_generation ?? 0,
    };
  });
}

interface ResourceDetailRow {
  id: number;
  slug: string;
  name: string;
  owner: string | null;
  class_slug: string | null;
  class_owner: string | null;
  feature_slug: string | null;
  feature_owner: string | null;
}

async function readResourceDetails(
  port: DatabasePort,
): Promise<{ id: number; resource: ResourceDetail }[]> {
  const rows = await port.all<ResourceDetailRow>(
    `SELECT r.id, r.slug, r.name, o.slug AS owner,
            c.slug AS class_slug, co.slug AS class_owner,
            f.slug AS feature_slug, fo.slug AS feature_owner
       FROM resource r
       LEFT JOIN source o ON o.id = r.source_id
       LEFT JOIN class c ON c.id = r.class_id
       LEFT JOIN source co ON co.id = c.source_id
       LEFT JOIN feature f ON f.id = r.feature_id
       LEFT JOIN source fo ON fo.id = f.source_id
      ORDER BY r.display_order, r.slug`,
  );
  const terms = await port.all<{
    resource_id: number;
    kind: PackResourceTerm['kind'];
    amount: number | null;
    multiplier: number;
    ability: AbilityCode | null;
    class_slug: string | null;
    class_owner: string | null;
    note: string | null;
  }>(
    `SELECT t.resource_id, t.kind, t.amount, t.multiplier, a.code AS ability,
            c.slug AS class_slug, co.slug AS class_owner, t.note
       FROM resource_max_term t
       LEFT JOIN ability a ON a.id = t.ability_id
       LEFT JOIN class c ON c.id = t.class_id
       LEFT JOIN source co ON co.id = c.source_id
      ORDER BY t.resource_id, t.term_no`,
  );
  const recovery = await port.all<{
    resource_id: number;
    event: PackResourceRecovery['event'];
    amount: number | null;
  }>('SELECT resource_id, event, amount FROM resource_recovery ORDER BY resource_id, event');

  return rows.map((row) => {
    const resourceTerms: PackResourceTerm[] = terms
      .filter((term) => term.resource_id === row.id)
      .map((term) => ({
        kind: term.kind,
        amount: term.amount ?? undefined,
        multiplier: term.multiplier,
        ability: term.ability ?? undefined,
        class:
          term.class_slug === null
            ? undefined
            : reference(term.class_owner, term.class_slug),
        note: term.note ?? undefined,
      }));
    return {
      id: row.id,
      resource: {
        ref: reference(row.owner, row.slug),
        name: row.name,
        classRef:
          row.class_slug === null ? null : reference(row.class_owner, row.class_slug),
        featureRef:
          row.feature_slug === null
            ? null
            : reference(row.feature_owner, row.feature_slug),
        terms: resourceTerms,
        recovery: recovery
          .filter((entry) => entry.resource_id === row.id)
          .map((entry) => ({
            event: entry.event,
            amount: entry.amount ?? undefined,
          })),
        manual: resourceTerms.some((term) => term.kind === 'manual'),
      },
    };
  });
}

async function readActions(port: DatabasePort): Promise<ActionDetail[]> {
  const rows = await port.all<{
    id: number;
    slug: string;
    name: string;
    owner: string | null;
    activation: PackAbilityAction['activation'];
    note: string | null;
    feature_slug: string | null;
    feature_owner: string | null;
    spell_slug: string | null;
    spell_owner: string | null;
    item_slug: string | null;
    item_owner: string | null;
  }>(
    `SELECT a.id, a.slug, a.name, o.slug AS owner, a.activation, a.note,
            f.slug AS feature_slug, fo.slug AS feature_owner,
            s.slug AS spell_slug, so.slug AS spell_owner,
            i.slug AS item_slug, io.slug AS item_owner
       FROM ability_action a
       LEFT JOIN source o ON o.id = a.source_id
       LEFT JOIN feature f ON f.id = a.feature_id
       LEFT JOIN source fo ON fo.id = f.source_id
       LEFT JOIN spell s ON s.id = a.spell_id
       LEFT JOIN source so ON so.id = s.source_id
       LEFT JOIN item i ON i.id = a.item_id
       LEFT JOIN source io ON io.id = i.source_id
      ORDER BY a.slug`,
  );
  const costs = await port.all<{
    action_id: number;
    kind: ActionCost['kind'];
    resource_slug: string | null;
    resource_owner: string | null;
    slot_level: number | null;
    amount: number;
    resource_name: string | null;
  }>(
    `SELECT c.action_id, c.kind, r.slug AS resource_slug, ro.slug AS resource_owner,
            c.slot_level, c.amount, r.name AS resource_name
       FROM ability_action_cost c
       LEFT JOIN resource r ON r.id = c.resource_id
       LEFT JOIN source ro ON ro.id = r.source_id
      ORDER BY c.action_id, c.cost_no`,
  );
  const steps = await port.all<{
    id: number;
    action_id: number;
    step_no: number;
    kind: ActionStep['kind'];
    ability: AbilityCode | null;
    proficient: number;
    bonus: number;
    label: string | null;
    dc: number | null;
    duration_kind: PackDuration['kind'] | null;
    duration_amount: number | null;
    duration_expires_on: 'turn_start' | 'turn_end' | null;
    duration_concentration: number | null;
    condition_slug: string | null;
    condition_owner: string | null;
    concentration: number;
    resource_slug: string | null;
    resource_owner: string | null;
    amount: number | null;
    note: string | null;
    text: string | null;
  }>(
    `SELECT st.id, st.action_id, st.step_no, st.kind, ab.code AS ability,
            st.proficient, st.bonus, st.label, st.dc,
            d.kind AS duration_kind, d.amount AS duration_amount,
            d.expires_on AS duration_expires_on,
            d.concentration AS duration_concentration,
            c.slug AS condition_slug, co.slug AS condition_owner,
            st.concentration, r.slug AS resource_slug, ro.slug AS resource_owner,
            st.amount, st.note, st.text
       FROM ability_action_step st
       LEFT JOIN ability ab ON ab.id = st.ability_id
       LEFT JOIN duration d ON d.id = st.duration_id
       LEFT JOIN condition c ON c.id = st.condition_id
       LEFT JOIN source co ON co.id = c.source_id
       LEFT JOIN resource r ON r.id = st.resource_id
       LEFT JOIN source ro ON ro.id = r.source_id
      ORDER BY st.action_id, st.step_no`,
  );
  const damage = await port.all<{
    step_id: number;
    dice: string;
    damage_type: string;
  }>(
    `SELECT dd.step_id, dd.dice, dt.slug AS damage_type
       FROM ability_action_step_damage dd
       JOIN damage_type dt ON dt.id = dd.damage_type_id
      ORDER BY dd.step_id, dd.damage_no`,
  );

  return rows.map((row) => {
    const ownerKind = actionOwner(row);
    return {
      ref: reference(row.owner, row.slug),
      key: row.slug,
      name: row.name,
      activation: row.activation,
      note: row.note,
      ownerKind: ownerKind.kind,
      owner: ownerKind.owner,
      costs: costs
        .filter((cost) => cost.action_id === row.id)
        .map((cost) => ({
          kind: cost.kind,
          label: costLabel(cost.kind, cost.resource_name, cost.slot_level, cost.amount),
          resource:
            cost.resource_slug === null
              ? null
              : reference(cost.resource_owner, cost.resource_slug),
          level: cost.slot_level,
          amount: cost.amount,
        })),
      steps: steps
        .filter((step) => step.action_id === row.id)
        .map((step) => ({
          kind: step.kind,
          label: step.label ?? step.text ?? '',
          ability: step.ability,
          proficient: step.proficient === 1,
          bonus: step.bonus,
          dc: step.dc,
          damage: damage
            .filter((entry) => entry.step_id === step.id)
            .map((entry) => ({ dice: entry.dice, type: entry.damage_type })),
          dice: step.kind === 'damage' || step.kind === 'heal' ? step.text : null,
          note: step.note,
          duration:
            step.duration_kind === null
              ? null
              : {
                  kind: step.duration_kind,
                  amount: step.duration_amount ?? undefined,
                  expiresOn: step.duration_expires_on ?? 'turn_end',
                  concentration: step.duration_concentration === 1,
                },
          condition:
            step.condition_slug === null
              ? null
              : reference(step.condition_owner, step.condition_slug),
          concentration: step.concentration === 1,
          resource:
            step.resource_slug === null
              ? null
              : reference(step.resource_owner, step.resource_slug),
          amount: step.amount,
        })),
    };
  });
}

function actionOwner(row: {
  feature_slug: string | null;
  feature_owner: string | null;
  spell_slug: string | null;
  spell_owner: string | null;
  item_slug: string | null;
  item_owner: string | null;
}): { kind: ActionDetail['ownerKind']; owner: Ref } {
  if (row.feature_slug !== null && row.feature_owner !== undefined) {
    return { kind: 'feature', owner: reference(row.feature_owner, row.feature_slug) };
  }
  if (row.spell_slug !== null) {
    return { kind: 'spell', owner: reference(row.spell_owner, row.spell_slug) };
  }
  return { kind: 'item', owner: reference(row.item_owner, row.item_slug ?? '') };
}

function costLabel(
  kind: ActionCost['kind'],
  resourceName: string | null,
  slotLevel: number | null,
  amount: number,
): string {
  if (kind === 'resource') return `${amount} ${resourceName ?? 'resource'}`;
  if (kind === 'spell_slot') return `Spell slot ${slotLevel ?? '?'}`;
  return `${amount} use`;
}

async function readActiveEffects(
  port: DatabasePort,
  characterId: number,
): Promise<ActiveEffect[]> {
  const rows = await port.all<ActiveEffectRow>(
    `SELECT e.id,
            sp.slug AS spell_slug, so.slug AS spell_owner,
            f.slug AS feature_slug, fo.slug AS feature_owner,
            i.slug AS item_slug, io.slug AS item_owner,
            e.name, e.duration_kind, e.duration_amount, e.remaining,
            e.expires_on, e.concentration, e.note, e.started_round
       FROM character_active_effect e
       LEFT JOIN spell sp ON sp.id = e.spell_id
       LEFT JOIN source so ON so.id = sp.source_id
       LEFT JOIN feature f ON f.id = e.feature_id
       LEFT JOIN source fo ON fo.id = f.source_id
       LEFT JOIN item i ON i.id = e.item_id
       LEFT JOIN source io ON io.id = i.source_id
      WHERE e.character_id = ?
      ORDER BY e.id`,
    [characterId],
  );
  return rows.map(effectFromRow);
}

interface ActiveEffectRow {
  id: number;
  spell_slug: string | null;
  spell_owner: string | null;
  feature_slug: string | null;
  feature_owner: string | null;
  item_slug: string | null;
  item_owner: string | null;
  name: string;
  duration_kind: PackDuration['kind'];
  duration_amount: number | null;
  remaining: number | null;
  expires_on: 'turn_start' | 'turn_end';
  concentration: number;
  note: string | null;
  started_round: number;
}

function effectFromRow(row: ActiveEffectRow): ActiveEffect {
  return {
    id: row.id,
    spell:
      row.spell_slug === null ? null : reference(row.spell_owner, row.spell_slug),
    feature:
      row.feature_slug === null ? null : reference(row.feature_owner, row.feature_slug),
    item: row.item_slug === null ? null : reference(row.item_owner, row.item_slug),
    name: row.name,
    durationKind: row.duration_kind,
    durationAmount: row.duration_amount,
    remaining: row.remaining,
    expiresOn: row.expires_on,
    concentration: row.concentration === 1,
    note: row.note,
    startedRound: row.started_round,
  };
}

async function readConcentration(
  port: DatabasePort,
  characterId: number,
): Promise<ConcentrationState | null> {
  const row = await port.get<{
    spell_slug: string | null;
    spell_owner: string | null;
    feature_slug: string | null;
    feature_owner: string | null;
    item_slug: string | null;
    item_owner: string | null;
    name: string;
    started_round: number;
    duration_kind: PackDuration['kind'];
    remaining: number | null;
    note: string | null;
  }>(
    `SELECT sp.slug AS spell_slug, so.slug AS spell_owner,
            f.slug AS feature_slug, fo.slug AS feature_owner,
            i.slug AS item_slug, io.slug AS item_owner,
            c.name, c.started_round, c.duration_kind, c.remaining, c.note
       FROM character_concentration c
       LEFT JOIN spell sp ON sp.id = c.spell_id
       LEFT JOIN source so ON so.id = sp.source_id
       LEFT JOIN feature f ON f.id = c.feature_id
       LEFT JOIN source fo ON fo.id = f.source_id
       LEFT JOIN item i ON i.id = c.item_id
       LEFT JOIN source io ON io.id = i.source_id
      WHERE c.character_id = ?`,
    [characterId],
  );
  if (row === undefined) return null;
  return {
    spell: row.spell_slug === null ? null : reference(row.spell_owner, row.spell_slug),
    feature:
      row.feature_slug === null ? null : reference(row.feature_owner, row.feature_slug),
    item: row.item_slug === null ? null : reference(row.item_owner, row.item_slug),
    name: row.name,
    startedRound: row.started_round,
    durationKind: row.duration_kind,
    remaining: row.remaining,
    note: row.note,
  };
}

async function readCombat(port: DatabasePort, characterId: number): Promise<CombatState> {
  const row = await port.get<{
    round: number;
    turn: number;
    active: number;
    death_save_successes: number;
    death_save_failures: number;
  }>(
    `SELECT round, turn, active, death_save_successes, death_save_failures
       FROM character_combat_state WHERE character_id = ?`,
    [characterId],
  );
  if (row === undefined) {
    return {
      round: 0,
      turn: 0,
      active: false,
      deathSaveSuccesses: 0,
      deathSaveFailures: 0,
    };
  }
  return {
    round: row.round,
    turn: row.turn,
    active: row.active === 1,
    deathSaveSuccesses: row.death_save_successes,
    deathSaveFailures: row.death_save_failures,
  };
}

async function readRollLog(
  port: DatabasePort,
  characterId: number,
): Promise<CharacterRollLogEntry[]> {
  return port.all<CharacterRollLogEntry>(
    `SELECT id, created_at AS createdAt, label, kind, formula, total, detail,
            seed, source_name AS sourceName
       FROM character_roll_log WHERE character_id = ?
      ORDER BY id`,
    [characterId],
  );
}

/** Writes the mutable sheet state in one transaction. The combat clock and log
 *  are session state: they are stored, not exported. */
export async function saveCombatState(
  port: DatabasePort,
  uuid: string,
  state: SheetCombatSave,
): Promise<void> {
  const characterId = await findCharacterId(port, uuid);
  if (characterId === undefined) throw new Error(`no character with uuid "${uuid}" is stored`);

  await port.exec('BEGIN');
  try {
    await port.run(
      `UPDATE player_character
          SET hp_max = ?, hp_current = ?, hp_temp = ?, inspiration = ?,
              short_rest_count = ?, long_rest_count = ?,
              updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
        WHERE id = ?`,
      [
        state.hp.max,
        state.hp.current,
        state.hp.temp,
        state.inspiration ? 1 : 0,
        state.rests.short,
        state.rests.long,
        characterId,
      ],
    );

    await port.run('DELETE FROM character_resource WHERE character_id = ?', [characterId]);
    for (const resource of state.resources) {
      const resourceId = await resolveRef(port, 'resource', resource.resource);
      if (resourceId === undefined) continue;
      await port.run(
        `INSERT INTO character_resource
           (character_id, resource_id, spent, max_override, short_rest_generation, long_rest_generation)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          characterId,
          resourceId,
          resource.spent,
          resource.maxOverride,
          resource.shortRestGeneration,
          resource.longRestGeneration,
        ],
      );
    }

    await port.run('DELETE FROM character_active_effect WHERE character_id = ?', [characterId]);
    for (const effect of state.activeEffects) {
      await port.run(
        `INSERT INTO character_active_effect
           (character_id, spell_id, feature_id, item_id, name, duration_kind,
            duration_amount, remaining, expires_on, concentration, note, started_round)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          characterId,
          await optionalRef(port, 'spell', effect.spell),
          await optionalRef(port, 'feature', effect.feature),
          await optionalRef(port, 'item', effect.item),
          effect.name,
          effect.durationKind,
          effect.durationAmount,
          effect.remaining,
          effect.expiresOn,
          effect.concentration ? 1 : 0,
          effect.note,
          effect.startedRound,
        ],
      );
    }

    await port.run('DELETE FROM character_concentration WHERE character_id = ?', [characterId]);
    if (state.concentration !== null) {
      const c = state.concentration;
      await port.run(
        `INSERT INTO character_concentration
           (character_id, spell_id, feature_id, item_id, name, started_round,
            duration_kind, remaining, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          characterId,
          await optionalRef(port, 'spell', c.spell),
          await optionalRef(port, 'feature', c.feature),
          await optionalRef(port, 'item', c.item),
          c.name,
          c.startedRound,
          c.durationKind,
          c.remaining,
          c.note,
        ],
      );
    }

    await port.run(
      `INSERT INTO character_combat_state
         (character_id, round, turn, active, death_save_successes, death_save_failures, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
       ON CONFLICT (character_id) DO UPDATE SET
         round = excluded.round,
         turn = excluded.turn,
         active = excluded.active,
         death_save_successes = excluded.death_save_successes,
         death_save_failures = excluded.death_save_failures,
         updated_at = excluded.updated_at`,
      [
        characterId,
        state.combat.round,
        state.combat.turn,
        state.combat.active ? 1 : 0,
        state.combat.deathSaveSuccesses,
        state.combat.deathSaveFailures,
      ],
    );

    await writeConditions(port, characterId, state.conditions);
    await writeUses(port, characterId, state.uses);
    await writeSpellSlots(port, characterId, state.spellSlots);
    await writeRollLog(port, characterId, state.rollLog);

    await port.exec('COMMIT');
  } catch (error) {
    await port.exec('ROLLBACK');
    throw error;
  }
}

async function resolveRef(port: DatabasePort, table: string, ref: Ref): Promise<number | undefined> {
  const slash = ref.indexOf('/');
  if (slash === -1) {
    const row = await port.get<{ id: number }>(
      `SELECT id FROM "${table}" WHERE source_id IS NULL AND slug = ?`,
      [ref],
    );
    return row?.id;
  }
  const source = ref.slice(0, slash);
  const key = ref.slice(slash + 1);
  const row = await port.get<{ id: number }>(
    `SELECT t.id FROM "${table}" t JOIN source s ON s.id = t.source_id
      WHERE s.slug = ? AND t.slug = ?`,
    [source, key],
  );
  return row?.id;
}

async function optionalRef(
  port: DatabasePort,
  table: string,
  ref: Ref | null,
): Promise<number | null> {
  if (ref === null) return null;
  return (await resolveRef(port, table, ref)) ?? null;
}

async function writeConditions(
  port: DatabasePort,
  characterId: number,
  conditions: readonly CharacterCondition[],
): Promise<void> {
  await port.run('DELETE FROM character_condition WHERE character_id = ?', [characterId]);
  for (const condition of conditions) {
    const conditionId = await resolveRef(port, 'condition', condition.condition);
    if (conditionId === undefined) continue;
    await port.run(
      `INSERT INTO character_condition (character_id, condition_id, remaining_rounds, severity)
       VALUES (?, ?, ?, ?)`,
      [characterId, conditionId, condition.remainingRounds, condition.severity],
    );
  }
}

async function writeUses(
  port: DatabasePort,
  characterId: number,
  uses: readonly CharacterEffectUses[],
): Promise<void> {
  await port.run('DELETE FROM character_effect_uses WHERE character_id = ?', [characterId]);
  for (const use of uses) {
    const effectId = await resolveRef(port, 'effect', use.effect);
    if (effectId === undefined) continue;
    await port.run(
      `INSERT INTO character_effect_uses
         (character_id, effect_id, uses_spent, short_rest_generation, long_rest_generation)
       VALUES (?, ?, ?, ?, ?)`,
      [
        characterId,
        effectId,
        use.usesSpent,
        use.shortRestGeneration,
        use.longRestGeneration,
      ],
    );
  }
}

async function writeSpellSlots(
  port: DatabasePort,
  characterId: number,
  slots: readonly CharacterSpellSlotSpend[],
): Promise<void> {
  await port.run('DELETE FROM character_spell_slot_spends WHERE character_id = ?', [characterId]);
  for (const slot of slots) {
    await port.run(
      `INSERT INTO character_spell_slot_spends
         (character_id, pool, slot_level, spent, short_rest_generation, long_rest_generation)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        characterId,
        slot.pool,
        slot.slotLevel,
        slot.spent,
        slot.shortRestGeneration,
        slot.longRestGeneration,
      ],
    );
  }
}

async function writeRollLog(
  port: DatabasePort,
  characterId: number,
  entries: readonly CharacterRollLogEntry[],
): Promise<void> {
  for (const entry of entries) {
    await port.run(
      `INSERT OR REPLACE INTO character_roll_log
         (id, character_id, label, kind, formula, total, detail, seed, source_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        entry.id === 0 ? null : entry.id,
        characterId,
        entry.label,
        entry.kind,
        entry.formula,
        entry.total,
        entry.detail,
        entry.seed,
        entry.sourceName,
      ],
    );
  }
}
