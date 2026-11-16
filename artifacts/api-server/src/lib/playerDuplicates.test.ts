import test from "node:test";
import assert from "node:assert/strict";
import { groupDuplicatePlayers } from "./playerDuplicates";

const player = (id: number, position: string) => ({
  id, name: "Sam Example", sport: "NBA", position,
});

test("same-name players in different positions are not grouped as duplicates", () => {
  const groups = groupDuplicatePlayers([
    player(1, "G"), player(2, "F"), player(3, "C"),
  ]);
  assert.equal(groups.length, 0);
});

test("only same-position copies are grouped together", () => {
  const groups = groupDuplicatePlayers([
    player(1, "G"), player(2, "G"), player(3, "F"),
  ]);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0]!.players.map(p => p.id), [1, 2]);
});

test("position formatting differences do not hide same-position duplicates", () => {
  const groups = groupDuplicatePlayers([
    player(1, "G-F"), player(2, "g/f"),
  ]);
  assert.equal(groups.length, 1);
});
