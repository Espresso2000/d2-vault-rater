import "./env.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { enabledSources, importRatings, mergeRatings, RATING_SOURCES } from "../src/sources/ratings.js";
import { noPicks, type RatingSource, type SourceWeapon } from "../src/sources/ratingSource.js";
import { parseFavorites, parseGuide, parseTiers, rateGuide } from "../src/sources/spaceMonkey.js";
import { applyPageSettings, SettingsSchema, type Tier } from "../src/rating/settings.js";
import { manifest } from "./fixtures/build.js";

const m = manifest();
const row = (name: string, tier: Tier, x: Partial<SourceWeapon> = {}): SourceWeapon => ({ name, tab: "SMGs", season: "", element: "", frame: "", source: "", recommended: noPicks(), notes: "", rank: null, tier, hashes: [], ...x });
const src = (id: string, weapons: SourceWeapon[]) => ({ id, label: id.toUpperCase(), weapons });

test("one rating from many sources: the average, a tie goes up, and one source alone counts in full", () => {
  const { weapons } = mergeRatings([
    src("a", [row("Both", "S"), row("Apart", "S"), row("Only A", "A")]),
    src("b", [row("both", "A"), row("Apart", "D"), row("Only B", "C")]),
    src("c", [row("Apart", "D")]),
  ]);
  const by = Object.fromEntries(weapons.map((w) => [w.name, w]));
  assert.deepEqual([by.Both.tier, by.Both.points], ["S", 92.5]);
  assert.deepEqual([by.Apart.tier, by.Apart.points], ["C", 53.3], "any number of sources can count");
  assert.deepEqual([by["Only A"].tier, by["Only B"].tier], ["A", "C"]);
  assert.deepEqual(by.Apart.by.map((o) => [o.label, o.tier]), [["A", "S"], ["B", "D"], ["C", "D"]]);
});

test("merged weapons keep every source's perks once, and rank within their type", () => {
  const { weapons } = mergeRatings([
    src("a", [row("X", "S", { rank: 1, recommended: { ...noPicks(), perk1: ["Rampage", "Outlaw"] } }), row("Y", "S", { rank: 2 })]),
    src("b", [row("X", "S", { recommended: { ...noPicks(), perk1: ["outlaw", "Frenzy"] } }), row("Z", "S")]),
  ]);
  const by = Object.fromEntries(weapons.map((w) => [w.name, w]));
  assert.deepEqual(by.X.recommended.perk1, ["Rampage", "Outlaw", "Frenzy"]);
  assert.deepEqual(by.X.by.map((o) => [o.id, o.picks]), [["a", ["Rampage", "Outlaw"]], ["b", ["outlaw", "Frenzy"]]], "each source's own picks are kept");
  assert.deepEqual([by.X.points, by.X.rank], [105, 1]);
  assert.deepEqual([by.Y.rank, by.Z.rank], [2, 2], "equal points share a place");
});

test("sources switch on and off, and all of them off means all on", () => {
  const ids = RATING_SOURCES.map((s) => s.id);
  assert.deepEqual(enabledSources(SettingsSchema.parse({})).map((s) => s.id), ids);
  const st = applyPageSettings(SettingsSchema.parse({}), { sources: { [ids[0]]: false, junk: "yes" } });
  assert.deepEqual(st.sources, { [ids[0]]: false });
  if (ids.length > 1) assert.ok(!enabledSources(st).some((s) => s.id === ids[0]));
  assert.deepEqual(enabledSources(SettingsSchema.parse({ sources: Object.fromEntries(ids.map((i) => [i, false])) })).map((s) => s.id), ids);
});

test("a source that breaks keeps its last import and doesn't stop the others", async () => {
  let broken = false;
  const fake = (id: string, fail: () => boolean): RatingSource => ({
    id, label: id, url: "", version: 1,
    fetch: async () => { if (fail()) throw new Error("offline"); return { weapons: [row("Typo Name", "A", { itemHash: 1001 })], warnings: [] }; },
  });
  const list = [fake("t-one", () => broken), fake("t-two", () => false), fake("t-never", () => true)];
  const st = SettingsSchema.parse({});
  const first = await importRatings(m, st, undefined, list);
  assert.deepEqual(first.map((r) => r.id), ["t-one", "t-two"], "a source with no data anywhere is left out");
  assert.deepEqual([first[0].data.weapons[0].name, first[0].data.weapons[0].hashes], ["Unforgiven", [1001]], "the linked item wins over a misspelt name");
  broken = true;
  const again = await importRatings(m, st, undefined, list);
  assert.equal(again[0].data.weapons.length, 1);
  assert.match(again[0].data.warnings[0], /offline.*kept the last import/);
  await assert.rejects(importRatings(m, st, undefined, [fake("t-none", () => true)]));
});

test("Space Monkey's guide: newest review wins, PvP rolls are skipped, and tiers come from the table", () => {
  const link = (name: string, hash: number, rest: string) => `[**${name}**](https://www.light.gg/db/items/${hash}/x/)** ${rest}**`;
  const guide = parseGuide([
    "# Final Update: Monument of Triumph (S29)", "## Moon Weapons",
    link("New \\& Good", 11, "- Hand Cannon - Solar, Adaptive Frame"), "PvE Recommended Perks:", "* Column 2: Alloy Mag, Ricochet Rounds", "* Perk 1: Firefly / Outlaw", "PvP Recommended Perks:", "* Perk 1: Rangefinder", "Great movement tool.",
    link("No Tier Yet", 12, "- Auto Rifle - Void, Precision Frame"), "Fine.",
    "# Older (S20)", "## Old Weapons",
    link("New \\& Good", 13, "- Hand Cannon - Solar, Adaptive Frame"), "Was bad.",
    link("Only Old", 14, "- Bow - Arc, Precision Frame"), "Was good.",
  ].join("\n\n"));
  assert.equal(guide.length, 4);
  const { weapons, warnings } = rateGuide(guide, parseTiers('Weapon,Type,Tier,Season,Section,Reason\nNew & Good,Hand Cannon,A,29,Moon,"Strong, easy"\n'));
  assert.equal(weapons.length, 1, "reviews without a tier aren't rated");
  const [w] = weapons;
  assert.deepEqual([w.name, w.itemHash, w.tier, w.season, w.source, w.summary, w.notes], ["New & Good", 11, "A", "29", "Monument of Triumph · Moon", "Strong, easy", "Great movement tool."]);
  assert.deepEqual([w.recommended.magazine, w.recommended.perk1, w.tags], [["Alloy Magazine", "Ricochet Rounds"], ["Firefly", "Outlaw"], ["movement"]]);
  assert.match(warnings[0], /^1 new reviews.*No Tier Yet$/);
});

test("Space Monkey's favorites are S tier, reviewed or not", () => {
  const md = [
    "# **SpaceMonkey’s Weapon Guide**", "[My Favorites](#my-favorites)", "# **My Favorites** {#my-favorites}", "## Kinetic Slot  {#kinetic-slot}",
    "SNIPER RIFLE  \n**Good One** w/Vorpal \\+ Bait & Switch **\\> \\*Praedyth’s Pick** w/Triple Tap **\\=** **The Third** w/Eager Edge", "BOW  \n**n/a**", "**\\*Exotic 7G-0X**",
    "# **Final Update (S29) Weapons**", "[**The Third**](https://www.light.gg/db/items/3/x/) - Sword - *Stasis, Vortex*", "Utility only.",
    "[**Not Listed**](https://www.light.gg/db/items/4/x/) - Sword - *Arc, Wave*", "Bad.",
  ].join("\n\n");
  const names = parseFavorites(md);
  for (const n of ["Good One", "Praedyth's Pick", "The Third", "Exotic 7G-0X"]) assert.ok(names.includes(n), n);
  assert.ok(!names.includes("Not Listed"));
  const { weapons, warnings } = rateGuide(parseGuide(md), parseTiers("Weapon,Type,Tier,Season,Section,Reason\nThe Third,Sword,C,29,X,Utility only\nNot Listed,Sword,D,29,X,Bad\n"), ["The Third", "Exotic 7G-0X"]);
  assert.deepEqual(weapons.map((w) => [w.name, w.tier, w.summary]), [
    ["The Third", "S", "One of Space Monkey's favorites. Utility only"], ["Not Listed", "D", "Bad"], ["Exotic 7G-0X", "S", "One of Space Monkey's favorites."],
  ]);
  assert.deepEqual(warnings, []);
});
