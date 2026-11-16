import { rosterNameKey, rosterPositionKey } from "./rosterSync";

type PlayerLike = { name: string; sport: string; position: string };

export function groupDuplicatePlayers<T extends PlayerLike>(players: T[]) {
  const groups = new Map<string, T[]>();
  for (const player of players) {
    const key = `${player.sport}:${rosterNameKey(player.name)}:${rosterPositionKey(player.position)}`;
    const group = groups.get(key) ?? [];
    group.push(player);
    groups.set(key, group);
  }
  return [...groups.values()]
    .filter(group => group.length > 1)
    .map(group => ({ name: group[0]!.name, players: group }));
}
