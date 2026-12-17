export type Place =
  | { name: 'hub' | 'characters' | 'library' | 'items' | 'settings' | 'measure' }
  | { name: 'sheet'; uuid: string };

export function open(visited: Place[], place: Place): Place[] {
  if (place.name === 'hub') {
    return [place];
  }
  if (samePlace(visited[visited.length - 1], place)) {
    return visited;
  }
  return [...visited, place];
}

export function back(visited: Place[]): Place[] {
  if (visited.length === 1) {
    return visited;
  }
  return visited.slice(0, -1);
}

function samePlace(left: Place | undefined, right: Place): boolean {
  if (left?.name === 'sheet' && right.name === 'sheet') {
    return left.uuid === right.uuid;
  }
  return left?.name === right.name;
}
