import type { CharacterSummary } from '../../../shared/models/Character';

export function classText({ classes }: CharacterSummary): string {
  if (classes.length === 1) {
    return classes[0].name;
  }
  return classes.map(({ name, level }) => `${name} ${level}`).join(' / ');
}

function folded(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function matching(characters: CharacterSummary[], query: string): CharacterSummary[] {
  const wanted = folded(query.trim());
  return characters.filter((character) =>
    [character.name, classText(character), character.species].some((value) =>
      folded(value).includes(wanted)
    )
  );
}
