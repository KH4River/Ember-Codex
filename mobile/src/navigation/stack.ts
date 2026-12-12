export type ScreenName = 'hub' | 'characters' | 'measure';

export function open(visited: ScreenName[], screen: ScreenName): ScreenName[] {
  if (screen === 'hub') {
    return ['hub'];
  }
  if (visited[visited.length - 1] === screen) {
    return visited;
  }
  return [...visited, screen];
}

export function back(visited: ScreenName[]): ScreenName[] {
  if (visited.length === 1) {
    return visited;
  }
  return visited.slice(0, -1);
}
