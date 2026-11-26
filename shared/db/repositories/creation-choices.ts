import type {
  BackgroundChoice,
  BackgroundDetail,
  ClassChoice,
  ContentChoice,
  CreationContent,
  OriginChoices,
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
  const savingThrowRows = await port.all<{ class_id: number; code: ClassChoice['savingThrows'][number] }>(
    `SELECT cs.class_id, a.code
       FROM class_saving_throw cs JOIN ability a ON a.id = cs.ability_id
      ORDER BY a.id`,
  );

  return classRows.map((row) => {
    const subclasses: SubclassChoice[] = [];
    for (const subclass of subclassRows) {
      if (subclass.class_id !== row.id) continue;
      subclasses.push({
        ref: reference(subclass.owner, subclass.slug),
        name: subclass.name,
        unlockLevel: subclass.unlock_level,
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
      subclasses,
    };
  });
}

async function choices(port: DatabasePort, table: 'skill' | 'tool' | 'item' | 'condition'): Promise<ContentChoice[]> {
  const rows = await port.all<OwnedRow>(
    `SELECT t.slug, t.name, o.slug AS owner
       FROM "${table}" t LEFT JOIN source o ON o.id = t.source_id
      ORDER BY o.slug, t.slug`,
  );
  return rows.map((row) => ({ ref: reference(row.owner, row.slug), name: row.name }));
}

async function backgroundDetails(port: DatabasePort): Promise<BackgroundDetail[]> {
  const backgroundRows = await port.all<OwnedRow>(
    `SELECT b.id, b.slug, b.name, o.slug AS owner
       FROM background b LEFT JOIN source o ON o.id = b.source_id
      ORDER BY o.slug, b.slug`,
  );
  const abilityRows = await port.all<{ background_id: number; code: BackgroundDetail['abilities'][number] }>(
    `SELECT ba.background_id, a.code
       FROM background_ability ba JOIN ability a ON a.id = ba.ability_id
      ORDER BY a.id`,
  );
  const featRows = await port.all<
    OwnedRow & { background_id: number }
  >(
    `SELECT f.slug, f.name, bof.background_id, o.slug AS owner
       FROM background_origin_feat bof
       JOIN feat f ON f.id = bof.feat_id
       LEFT JOIN source o ON o.id = f.source_id
      ORDER BY o.slug, f.slug`,
  );

  return backgroundRows.map((row) => {
    const abilities: BackgroundDetail['abilities'] = [];
    for (const ability of abilityRows) {
      if (ability.background_id === row.id) abilities.push(ability.code);
    }
    const originFeats: ContentChoice[] = [];
    for (const feat of featRows) {
      if (feat.background_id !== row.id) continue;
      originFeats.push({ ref: reference(feat.owner, feat.slug), name: feat.name });
    }
    return { ref: reference(row.owner, row.slug), abilities, originFeats };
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
