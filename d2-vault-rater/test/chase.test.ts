import "./env.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildCatalogue } from "../src/rating/catalogue.js";
import { noPicks } from "../src/sources/ratingSource.js";
import { manifest } from "./fixtures/build.js";

// The ranking lives inside report-template/site.html between CHASE-BEGIN and CHASE-END markers.
const code = readFileSync("report-template/site.html", "utf8").split("// CHASE-BEGIN")[1].split("// CHASE-END")[0];
const chaseRank = new Function(code + ";return chaseRank;")() as (all: any[], hidden: Set<string>) => void;
const c = (n: string, pts: number, o: object = {}): any => ({ n, pts, rank: 1, t: "Combat Bow", e: "Arc", r: "Legendary", own: null, ...o });

test("Chase Weapons: a weapon is worth chasing when it beats your best in its category", () => {
  const own = { sc: 80 };
  const all = [c("Worse", 60), c("Mine", 80, { own }), c("Better", 100), c("Best", 105), c("Void one", 90, { e: "Void" }), c("Exotic", 100, { r: "Exotic" })];
  chaseRank(all, new Set(["Best"]));
  const by = Object.fromEntries(all.map((x) => [x.n, x]));
  assert.deepEqual(all.filter((x) => x.up && !x.hid).map((x) => x.n), ["Better", "Void one", "Exotic"]);
  assert.deepEqual([by.Best.place, by.Better.place, by.Mine.place, by.Worse.place], [1, 2, 3, 4]);
  assert.equal(by.Exotic.cat, "Exotic Combat Bow");
  assert.equal(by.Better.mine.n, "Mine");
  // Owning nothing in the category counts for more than a small step up.
  assert.ok(by["Void one"].first > by.Better.first);
});

test("the catalogue describes a weapon you don't own, with only the perks it can roll", () => {
  const m = manifest(), def = m.items[1001];
  def.sockets!.socketEntries![0] = { singleInitialItemHash: 10 };
  def.sockets!.socketEntries![3] = { reusablePlugItems: [{ plugItemHash: 40 }, { plugItemHash: 42 }] };
  const w = { name: "Unforgiven", hashes: [999999, 1001], type: "SMG", element: "Void", frame: "", source: "", tier: "S" as const, points: 100, rank: 1, by: [], tags: [], recommended: { ...noPicks(), perk1: ["Outlaw", "Rampage"], masterwork: ["Range"] } };
  const [x, ...rest] = buildCatalogue(m, { weapons: [w, { ...w, name: "Gone", hashes: [5] }] } as any, () => ({ bungie: "A raid", sheet: null, activity: null }));
  assert.equal(rest.length, 0);
  assert.deepEqual([x.hash, x.type, x.frame, x.slot, x.ammo, x.source.bungie], [1001, "Submachine Gun", "Aggressive Frame", "Energy", "Primary", "A raid"]);
  assert.deepEqual(x.picks.perk1!.map((p) => p.name), ["Outlaw"]);
  assert.equal(x.picks.perk2, undefined);
});
