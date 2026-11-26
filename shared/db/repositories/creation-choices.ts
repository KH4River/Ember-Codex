import type {
  BackgroundChoice,
  BackgroundDetail,
  ClassChoice,
  ContentChoice,
  CreationContent,
  OriginChoices,
  ProficiencyChoice,
  ProficiencyPlan,
  SpeciesChoice,
  SpeciesVariantChoice,
  SubclassChoice,
} from '../../models/Character';
import type { DatabasePort } from '../DatabasePort';

/** The choices a creation step offers. They are read from imported content, so
 *  the selector never hardcodes a class list and never invents a reference. */

interface OwnedRow {
  id: number;
  slug: string;
  name: string;
  owner: string | null;
}

function reference(owner: string | null, slug: string): string {
  if (owner === null) return slug;
  return `${owner}/${slug}`;
}

function contentChoice(row: OwnedRow): ContentChoice {
  return { ref: reference(row.owner, row.slug), name: row.name };
}

export async function listOrigins(port: DatabasePort): Promise<OriginChoices> {
  const speciesRows = await port.all<OwnedRow>(
    `SELECT s.id, s.slug, s.name, o.slug AS owner
       FROM species s LEFT JOIN source o ON o.id = s.source_id
      ORDER BY o.slug, s.slug`,
  );
  const variantRows = await port.all<OwnedRow & { species_id: number }>(
    `SELECT v.id, v.slug, v.name, v.species_id, o.slug AS owner
       FROM species_variant v LEFT JOIN source o ON o.id = v.source_id
      ORDER BY o.slug, v.slug`,
  );
  const backgroundRows = await port.all<OwnedRow>(
    `SELECT b.id, b.slug, b.name, o.slug AS owner
       FROM background b LEFT JOIN source o ON o.id = b.source_id
      ORDER BY o.slug, b.slug`,
  );

  const species: SpeciesChoice[] = speciesRows.map((row) => {
    const variants: SpeciesVariantChoice[] = [];
    for (const variant of variantRows) {
      if (variant.species_id !== row.id) continue;
      variants.push({
        ref: reference(variant.owner, variant.slug),
        name: variant.name,
      });
    }
    return { ref: reference(row.owner, row.slug), name: row.name, variants };
  });

  const backgrounds: BackgroundChoice[] = backgroundRows.map((row) => ({
    ref: reference(row.owner, row.slug),
    name: row.name,
  }));

  return { species, backgrounds };
}

interface GrantRow extends OwnedRow {
  owner_id: number;
}

interface ChoiceRow extends GrantRow {
  choose: number;
}

function choiceOf(rows: readonly ChoiceRow[], classId: number): ProficiencyChoice | null {
  const matching = rows.filter((row) => row.owner_id === classId);
  const first = matching[0];
  if (first === undefined) return null;
  return {
    choose: first.choose,
    from: matching.map(contentChoice),
  };
}

export async function listClasses(port: DatabasePort): Promise<ClassChoice[]> {
  const classRows = await port.all<OwnedRow & { hit_die: number }>(
    `SELECT c.id, c.slug, c.name, c.hit_die, o.slug AS owner
       FROM class c LEFT JOIN source o ON o.id = c.source_id
      ORDER BY o.slug, c.slug`,
  );
  const subclassRows = await port.all<
    OwnedRow & { class_id: number; unlock_level: number }
  >(
    `SELECT s.id, s.slug, s.name, s.class_id, s.unlock_level, o.slug AS owner
       FROM subclass s LEFT JOIN source o ON o.id = s.source_id
      ORDER BY o.slug, s.slug`,
  );
  const savingThrowRows = await port.all<
    { class_id: number; code: ClassChoice['savingThrows'][number] }
  >(
    `SELECT cs.class_id, a.code
       FROM class_saving_throw cs JOIN ability a ON a.id = cs.ability_id
      ORDER BY a.id`,
  );
  const classSkills = await port.all<GrantRow>(
    `SELECT cs.class_id AS owner_id, s.slug, s.name, o.slug AS owner
       FROM class_skill cs
       JOIN skill s ON s.id = cs.skill_id
       LEFT JOIN source o ON o.id = s.source_id
      ORDER BY o.slug, s.slug`,
  );
  const classTools = await port.all<GrantRow>(
    `SELECT ct.class_id AS owner_id, t.slug, t.name, o.slug AS owner
       FROM class_tool ct
       JOIN tool t ON t.id = ct.tool_id
       LEFT JOIN source o ON o.id = t.source_id
      ORDER BY o.slug, t.slug`,
  );
  const skillChoices = await port.all<ChoiceRow>(
    `SELECT csc.class_id AS owner_id, r.choose, s.slug, s.name, o.slug AS owner
       FROM class_skill_choice csc
       JOIN class_skill_choice_rule r ON r.class_id = csc.class_id
       JOIN skill s ON s.id = csc.skill_id
       LEFT JOIN source o ON o.id = s.source_id
      ORDER BY o.slug, s.slug`,
  );
  const toolChoices = await port.all<ChoiceRow>(
    `SELECT ctc.class_id AS owner_id, r.choose, t.slug, t.name, o.slug AS owner
       FROM class_tool_choice ctc
       JOIN class_tool_choice_rule r ON r.class_id = ctc.class_id
       JOIN tool t ON t.id = ctc.tool_id
       LEFT JOIN source o ON o.id = t.source_id
      ORDER BY o.slug, t.slug`,
  );
  const subclassSkills = await port.all<GrantRow>(
    `SELECT ss.subclass_id AS owner_id, s.slug, s.name, o.slug AS owner
       FROM subclass_skill ss
       JOIN skill s ON s.id = ss.skill_id
       LEFT JOIN source o ON o.id = s.source_id
      ORDER BY o.slug, s.slug`,
  );
  const subclassTools = await port.all<GrantRow>(
    `SELECT st.subclass_id AS owner_id, t.slug, t.name, o.slug AS owner
       FROM subclass_tool st
       JOIN tool t ON t.id = st.tool_id
       LEFT JOIN source o ON o.id = t.source_id
      ORDER BY o.slug, t.slug`,
  );

  return classRows.map((row) => {
    const subclasses: SubclassChoice[] = [];
    for (const subclass of subclassRows) {
      if (subclass.class_id !== row.id) continue;
      subclasses.push({
        ref: reference(subclass.owner, subclass.slug),
        name: subclass.name,
        unlockLevel: subclass.unlock_level,
        skills: subclassSkills
          .filter((entry) => entry.owner_id === subclass.id)
          .map(contentChoice),
        tools: subclassTools
          .filter((entry) => entry.owner_id === subclass.id)
          .map(contentChoice),
      });
    }
    const savingThrows: ClassChoice['savingThrows'] = [];
    for (const savingThrow of savingThrowRows) {
      if (savingThrow.class_id === row.id) savingThrows.push(savingThrow.code);
    }
    return {
      ref: reference(row.owner, row.slug),
      name: row.name,
      hitDie: row.hit_die,
      savingThrows,
      skills: classSkills.filter((entry) => entry.owner_id === row.id).map(contentChoice),
      tools: classTools.filter((entry) => entry.owner_id === row.id).map(contentChoice),
      skillChoice: choiceOf(skillChoices, row.id),
      toolChoice: choiceOf(toolChoices, row.id),
      subclasses,
    };
  });
}

async function choices(
  port: DatabasePort,
  table: 'skill' | 'tool' | 'item' | 'condition',
): Promise<ContentChoice[]> {
  const rows = await port.all<OwnedRow>(
    `SELECT t.slug, t.name, o.slug AS owner
       FROM "${table}" t LEFT JOIN source o ON o.id = t.source_id
      ORDER BY o.slug, t.slug`,
  );
  return rows.map(contentChoice);
}

async function backgroundDetails(port: DatabasePort): Promise<BackgroundDetail[]> {
  const backgroundRows = await port.all<OwnedRow>(
    `SELECT b.id, b.slug, b.name, o.slug AS owner
       FROM background b LEFT JOIN source o ON o.id = b.source_id
      ORDER BY o.slug, b.slug`,
  );
  const abilityRows = await port.all<{
    background_id: number;
    code: BackgroundDetail['abilities'][number];
  }>(
    `SELECT ba.background_id, a.code
       FROM background_ability ba JOIN ability a ON a.id = ba.ability_id
      ORDER BY a.id`,
  );
  const featRows = await port.all<OwnedRow & { background_id: number }>(
    `SELECT f.slug, f.name, bof.background_id, o.slug AS owner
       FROM background_origin_feat bof
       JOIN feat f ON f.id = bof.feat_id
       LEFT JOIN source o ON o.id = f.source_id
      ORDER BY o.slug, f.slug`,
  );
  const skillRows = await port.all<OwnedRow & { background_id: number }>(
    `SELECT s.slug, s.name, bs.background_id, o.slug AS owner
       FROM background_skill bs
       JOIN skill s ON s.id = bs.skill_id
       LEFT JOIN source o ON o.id = s.source_id
      ORDER BY o.slug, s.slug`,
  );
  const toolRows = await port.all<OwnedRow & { background_id: number }>(
    `SELECT t.slug, t.name, bt.background_id, o.slug AS owner
       FROM background_tool bt
       JOIN tool t ON t.id = bt.tool_id
       LEFT JOIN source o ON o.id = t.source_id
      ORDER BY o.slug, t.slug`,
  );

  return backgroundRows.map((row) => {
    const abilities: BackgroundDetail['abilities'] = [];
    for (const ability of abilityRows) {
      if (ability.background_id === row.id) abilities.push(ability.code);
    }
    const originFeats: ContentChoice[] = [];
    for (const feat of featRows) {
      if (feat.background_id !== row.id) continue;
      originFeats.push(contentChoice(feat));
    }
    return {
      ref: reference(row.owner, row.slug),
      abilities,
      originFeats,
      skills: skillRows
        .filter((entry) => entry.background_id === row.id)
        .map(contentChoice),
      tools: toolRows.filter((entry) => entry.background_id === row.id).map(contentChoice),
    };
  });
}

export async function listCreationContent(port: DatabasePort): Promise<CreationContent> {
  return {
    skills: await choices(port, 'skill'),
    tools: await choices(port, 'tool'),
    items: await choices(port, 'item'),
    conditions: await choices(port, 'condition'),
    backgrounds: await backgroundDetails(port),
  };
}

/** The same plan the creation page draws, scoped to this character's chosen
 *  content. Used by the importer before BEGIN. */
export async function proficiencyPlanFor(
  port: DatabasePort,
  backgroundId: number,
  classes: readonly { classId: number; subclassId: number | null }[],
): Promise<ProficiencyPlan> {
  const backgroundSkills = await port.all<OwnedRow>(
    `SELECT s.slug, s.name, o.slug AS owner
       FROM background_skill bs
       JOIN skill s ON s.id = bs.skill_id
       LEFT JOIN source o ON o.id = s.source_id
      WHERE bs.background_id = ?
      ORDER BY o.slug, s.slug`,
    [backgroundId],
  );
  const backgroundTools = await port.all<OwnedRow>(
    `SELECT t.slug, t.name, o.slug AS owner
       FROM background_tool bt
       JOIN tool t ON t.id = bt.tool_id
       LEFT JOIN source o ON o.id = t.source_id
      WHERE bt.background_id = ?
      ORDER BY o.slug, t.slug`,
    [backgroundId],
  );

  const classIds = classes.map((entry) => entry.classId);
  const subclassIds = classes
    .map((entry) => entry.subclassId)
    .filter((id): id is number => id !== null);

  const classSkills = await byIds(port, classIds, 'class_skill', 'class_id', 'skill', 'skill_id');
  const classTools = await byIds(port, classIds, 'class_tool', 'class_id', 'tool', 'tool_id');
  const subclassSkills = await byIds(
    port,
    subclassIds,
    'subclass_skill',
    'subclass_id',
    'skill',
    'skill_id',
  );
  const subclassTools = await byIds(
    port,
    subclassIds,
    'subclass_tool',
    'subclass_id',
    'tool',
    'tool_id',
  );
  const classSkillChoices = await choicesByIds(port, classIds, 'skill');
  const classToolChoices = await choicesByIds(port, classIds, 'tool');

  return {
    grantedSkills: dedupeChoices([
      ...backgroundSkills.map(contentChoice),
      ...classSkills.map(contentChoice),
      ...subclassSkills.map(contentChoice),
    ]),
    skillChoice: combineChoice(classSkillChoices),
    grantedTools: dedupeChoices([
      ...backgroundTools.map(contentChoice),
      ...classTools.map(contentChoice),
      ...subclassTools.map(contentChoice),
    ]),
    toolChoice: combineChoice(classToolChoices),
  };
}

function dedupeChoices(choices: readonly ContentChoice[]): ContentChoice[] {
  const seen = new Set<string>();
  return choices.filter((choice) => {
    if (seen.has(choice.ref)) return false;
    seen.add(choice.ref);
    return true;
  });
}

function placeholders(count: number): string {
  return new Array(count).fill('?').join(', ');
}

async function byIds(
  port: DatabasePort,
  ids: readonly number[],
  table: string,
  ownerColumn: string,
  refTable: 'skill' | 'tool',
  refColumn: string,
): Promise<OwnedRow[]> {
  if (ids.length === 0) return [];
  return port.all<OwnedRow>(
    `SELECT t.slug, t.name, o.slug AS owner
       FROM "${table}" j
       JOIN "${refTable}" t ON t.id = j.${refColumn}
       LEFT JOIN source o ON o.id = t.source_id
      WHERE j.${ownerColumn} IN (${placeholders(ids.length)})
      ORDER BY o.slug, t.slug`,
    ids,
  );
}

interface ClassChoiceRows {
  classId: number;
  choose: number;
  ref: string;
  name: string;
}

async function choicesByIds(
  port: DatabasePort,
  ids: readonly number[],
  kind: 'skill' | 'tool',
): Promise<ClassChoiceRows[]> {
  if (ids.length === 0) return [];
  const pool = kind === 'skill' ? 'class_skill_choice' : 'class_tool_choice';
  const rule = kind === 'skill' ? 'class_skill_choice_rule' : 'class_tool_choice_rule';
  const column = kind === 'skill' ? 'skill_id' : 'tool_id';
  const rows = await port.all<{
    class_id: number;
    choose: number;
    slug: string;
    name: string;
    owner: string | null;
  }>(
    `SELECT c.class_id, r.choose, t.slug, t.name, o.slug AS owner
       FROM "${pool}" c
       JOIN "${rule}" r ON r.class_id = c.class_id
       JOIN "${kind}" t ON t.id = c.${column}
       LEFT JOIN source o ON o.id = t.source_id
      WHERE c.class_id IN (${placeholders(ids.length)})
      ORDER BY o.slug, t.slug`,
    ids,
  );
  return rows.map((row) => ({
    classId: row.class_id,
    choose: row.choose,
    ref: reference(row.owner, row.slug),
    name: row.name,
  }));
}

function combineChoice(rows: readonly ClassChoiceRows[]): ProficiencyChoice | null {
  if (rows.length === 0) return null;
  const chooseByClass = new Map<number, number>();
  for (const row of rows) {
    if (!chooseByClass.has(row.classId)) chooseByClass.set(row.classId, row.choose);
  }
  return {
    choose: [...chooseByClass.values()].reduce((sum, choose) => sum + choose, 0),
    from: rows.map((row) => ({ ref: row.ref, name: row.name })),
  };
}
