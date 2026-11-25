import type {
  BackgroundChoice,
  ClassChoice,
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
    return {
      ref: reference(row.owner, row.slug),
      name: row.name,
      hitDie: row.hit_die,
      subclasses,
    };
  });
}
