import type { RestMoment } from '../../../shared/characters/choiceChange';
import type { DestinationId } from '../../../shared/navigation/destinations';

export type Place =
  | {
      name:
        | 'hub'
        | 'characters'
        | 'library'
        | 'content'
        | 'dice'
        | 'settings'
        | 'credits'
        | 'backup'
        | 'create';
    }
  | { name: 'sheet' | 'levelUp' | 'edit' | 'characterSettings'; uuid: string }
  | { name: 'restChange'; uuid: string; rest?: RestMoment };

/** The screen each place of the shared menu opens here. */
export const PLACE_OF = {
  home: 'hub',
  characters: 'characters',
  newCharacter: 'create',
  library: 'library',
  content: 'content',
  dice: 'dice',
  backup: 'backup',
  settings: 'settings',
} as const satisfies Record<DestinationId, Place['name']>;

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

/** Goes to a place in the current one's stead, so back does not return here. */
export function replace(visited: Place[], place: Place): Place[] {
  return open(back(visited), place);
}

function samePlace(left: Place | undefined, right: Place): boolean {
  if (left !== undefined && 'uuid' in left && 'uuid' in right) {
    return left.name === right.name && left.uuid === right.uuid;
  }
  return left?.name === right.name;
}
